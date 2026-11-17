import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Asset } from '@shared/domain/asset'
import {
  beginEditGesture,
  currentEditGesture,
  endEditGesture,
  heldEditGesture,
} from '@/core/gesture'
import type { Viewport } from '@/engine/viewport'
import { useCompileStore, type CompileJob } from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { basename } from '@/vfs/types'
import { PLACE_MIME } from '@/features/place/placeItems'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { emptySequence } from '@/model/sequence'
import {
  dropAsset,
  droppedPlacement,
  dropPlacement,
  sequenceSceneDrops,
  stageDrops,
} from './dropAsset'

const mocks = vi.hoisted(() => ({
  runAction: vi.fn(),
  act: vi.fn(),
  writeLog: vi.fn(),
  manifestIn: vi.fn(),
  waitForJob: vi.fn(),
}))

vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runAction: mocks.runAction,
  act: mocks.act,
}))
vi.mock('@/stores/editor', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/editor')>()),
  writeLog: mocks.writeLog,
}))
vi.mock('@/model/compiledModel', async importOriginal => ({
  ...(await importOriginal<typeof import('@/model/compiledModel')>()),
  compiledManifestIn: mocks.manifestIn,
}))
vi.mock('@/stores/project', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/project')>()),
  projectFs: () => ({}),
}))
vi.mock('@/features/compile/jobs', () => ({ waitForJob: mocks.waitForJob }))
vi.mock('@/features/compile/modelSource', () => ({
  modelFolderOf: (source: string) => source.replace(/\.[^.]+$/, ''),
}))
// The scene's objects carry their actor's id: here, every hit falls on the box.
vi.mock('@/runtime/build', () => ({ actorIdOf: () => 'box' }))

// `as`: the drop asks the view what lies under the pointer, and nothing else.
const viewport = {
  sceneryAt: async () => ({ point: { x: 1, y: 2, z: 3 }, object: {} }),
} as unknown as Viewport
const MANIFEST = 'Models/robot/native/full/manifest.json'

const asset = (id: string, type: Asset['type']): Promise<Asset> =>
  Promise.resolve({ id, type, name: basename(id) })

/** The level the drops fall in, a box in it. */
const openScene = () =>
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [{ ...createActor('mesh'), id: 'box' }],
  })

const placedModel = () =>
  expect(mocks.act).toHaveBeenCalledWith(
    'level.addActor',
    expect.objectContaining({ kind: 'model', position: [1, 2, 3], patch: { source: MANIFEST } }),
  )

/** A compile job of the store, as far as a drop reads it. */
const job = (id: string, state: CompileJob['state']): CompileJob =>
  compileJob(id, state, {
    source: 'Models/robot.glb',
    target: 'Models/robot',
  })

/**
 * The compile store holding `jobs`, `compile.model` starting one more, and a wait that ends the
 * job in `ends`. `waiting` runs while a job is waited for — the person's gestures meanwhile.
 */
function compiles(
  jobs: CompileJob[],
  ends: CompileJob['state'] = 'done',
  waiting: () => void = () => undefined,
) {
  useCompileStore.setState({ jobs })
  mocks.waitForJob.mockImplementation(async (id: string) => {
    waiting()
    const settled = { ...job(id, ends), manifest: ends === 'done' ? MANIFEST : null }
    useCompileStore.setState(state => ({
      jobs: state.jobs.map(one => (one.id === id ? settled : one)),
    }))
    return settled
  })
  mocks.runAction.mockImplementation(async (name: string) => {
    if (name !== 'compile.model') return { ok: false, error: `unexpected ${name}` }
    useCompileStore.setState(state => ({ jobs: [job('c2', 'compiling'), ...state.jobs] }))
    return { ok: true, data: { id: 'c2' } }
  })
}

/** The person deleting the box the drop fell on, while it waits. */
const removeBox = () => {
  const { level } = useLevelStore.getState()
  if (level) useLevelStore.setState({ level: { ...level, actors: [] } })
}

const said = (key: string, name = 'robot.glb', source = 'level') =>
  expect(mocks.writeLog).toHaveBeenCalledWith('warning', source, i18n.t(key, { name }))

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockReset())
  useCompileStore.setState({ jobs: [] })
  openInStore(memoryFileSystem())
  openScene()
})

afterEach(() => {
  endEditGesture()
})

describe('an asset dropped on the view', () => {
  it('lands as its file does, on what the pointer let go over', async () => {
    await dropAsset(viewport, asset('Materials/stone.png', 'texture'), 10, 20)

    expect(mocks.act).toHaveBeenCalledWith('level.updateActor', {
      id: 'box',
      patch: { material: { map: 'Materials/stone.png' } },
    })
  })

  it('asks where it fell at the drop, while a library asset is still coming down', async () => {
    const sceneryAt = vi.spyOn(viewport, 'sceneryAt')
    let land: (asset: Asset) => void = () => undefined
    const pending = new Promise<Asset>(resolve => (land = resolve))

    const dropped = dropAsset(viewport, pending, 10, 20)
    await Promise.resolve()

    expect(sceneryAt).toHaveBeenCalledWith(10, 20)
    land({ id: 'Audio/wind.mp3', type: 'audio', name: 'wind.mp3' })
    await dropped
    expect(mocks.act).toHaveBeenCalledWith('level.addActor', {
      kind: 'ambientSound',
      position: [1, 2, 3],
      patch: { sound: 'Audio/wind.mp3' },
    })
  })

  it('places a Level Sequence as the Sequence Player that plays it, where it fell', async () => {
    await dropAsset(viewport, asset('Sequences/Intro.seq.json', 'levelSequence'), 10, 20)

    expect(mocks.act).toHaveBeenCalledWith('level.addActor', {
      kind: 'sequencePlayer',
      position: [1, 2, 3],
      patch: { sequence: 'Sequences/Intro.seq.json' },
    })
  })

  it('places a compiled model at once, compiling nothing', async () => {
    await dropAsset(viewport, asset(MANIFEST, 'model'), 10, 20)

    expect(mocks.runAction).not.toHaveBeenCalled()
    placedModel()
  })

  it('places a model once the compile its download started is done', async () => {
    compiles([job('c1', 'compiling')])

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.waitForJob).toHaveBeenCalledWith('c1')
    expect(mocks.runAction).not.toHaveBeenCalledWith('compile.model', expect.anything(), 'ui')
    placedModel()
  })

  it('places a model the project already compiled, compiling nothing', async () => {
    compiles([])
    mocks.manifestIn.mockResolvedValue({ path: MANIFEST })

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.runAction).not.toHaveBeenCalledWith('compile.model', expect.anything(), 'ui')
    placedModel()
  })

  it('never places what only another project compiled at the same path', async () => {
    const elsewhere = { id: 'other', storage: 'opfs' } satisfies CompileJob['project']
    compiles([{ ...job('c1', 'done'), manifest: 'Elsewhere/manifest.json', project: elsewhere }])
    mocks.manifestIn.mockResolvedValue(null)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.runAction).toHaveBeenCalledWith(
      'compile.model',
      { path: 'Models/robot.glb' },
      'ui',
    )
    placedModel()
  })

  it('compiles a model of the project never compiled, then places it', async () => {
    compiles([])
    mocks.manifestIn.mockResolvedValue(null)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.runAction).toHaveBeenCalledWith(
      'compile.model',
      { path: 'Models/robot.glb' },
      'ui',
    )
    expect(mocks.waitForJob).toHaveBeenCalledWith('c2')
    placedModel()
  })
})

describe('a compile that failed or was stopped', () => {
  it.each<CompileJob['state']>(['failed', 'cancelled'])(
    'holds nothing back once %s: what an earlier compile left places',
    async state => {
      compiles([job('c1', state)])
      mocks.manifestIn.mockResolvedValue({ path: MANIFEST })

      await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

      expect(mocks.runAction).not.toHaveBeenCalledWith('compile.model', expect.anything(), 'ui')
      placedModel()
    },
  )

  it('compiles again when nothing was compiled before', async () => {
    compiles([job('c1', 'failed')])
    mocks.manifestIn.mockResolvedValue(null)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.runAction).toHaveBeenCalledWith(
      'compile.model',
      { path: 'Models/robot.glb' },
      'ui',
    )
    placedModel()
  })

  it('places nothing when it fails again, and says so: the file stays for another try', async () => {
    compiles([], 'failed')
    mocks.manifestIn.mockResolvedValue(null)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropNotCompiled', 'robot.glb', 'viewport')
  })

  // The compile stopped by a project or a level opened meanwhile: the model would have compiled.
  it('says it missed, not that it would not compile, when its level went meanwhile', async () => {
    compiles([job('c1', 'compiling')], 'failed', openScene)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed')
    expect(mocks.writeLog).not.toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('content.log.dropNotCompiled', { name: 'robot.glb' }),
    )
  })
})

describe('a drop that waited', () => {
  it('places nothing in a level opened meanwhile, and says so', async () => {
    compiles([job('c1', 'compiling')], 'done', openScene)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed')
  })

  it('paints nothing once the actor it fell on is gone, and says so', async () => {
    let land: (asset: Asset) => void = () => undefined
    const pending = new Promise<Asset>(resolve => (land = resolve))

    const dropped = dropAsset(viewport, pending, 10, 20)
    await Promise.resolve()
    removeBox()
    land({ id: 'Materials/stone.png', type: 'texture', name: 'stone.png' })
    await dropped

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed', 'stone.png')
  })

  it('places a model where it fell though the actor under it is gone: it needs the point alone', async () => {
    compiles([job('c1', 'compiling')], 'done', removeBox)

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    placedModel()
  })

  it('lands as its own undo step, never in the gesture a hand holds meanwhile', async () => {
    const held = { gesture: 0, landedIn: 0 }
    compiles([job('c1', 'compiling')], 'done', () => {
      beginEditGesture()
      held.gesture = heldEditGesture() ?? 0
    })
    // What `act` would take: the gesture of the edit under way, else the one a hand holds.
    mocks.act.mockImplementation(() => {
      held.landedIn = currentEditGesture() ?? heldEditGesture() ?? 0
    })

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    placedModel()
    expect(held.landedIn).not.toBe(0)
    expect(held.landedIn).not.toBe(held.gesture)
  })

  it('follows the compile the action answered it started, not the newest of its source', async () => {
    compiles([])
    mocks.manifestIn.mockResolvedValue(null)
    // Another compile of the same source, started meanwhile by another hand, stands first.
    mocks.runAction.mockImplementation(async () => {
      useCompileStore.setState({ jobs: [job('c3', 'compiling'), job('c2', 'compiling')] })
      return { ok: true, data: { id: 'c2' } }
    })

    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.waitForJob).toHaveBeenCalledWith('c2')
    expect(mocks.waitForJob).not.toHaveBeenCalledWith('c3')
  })

  it('says it missed when the view went before it said where the drop fell', async () => {
    // `as`: a view whose pick fails, as one torn down under the drop does.
    const gone = {
      sceneryAt: async () => {
        throw new Error('The world is disposed')
      },
    } as unknown as Viewport

    await expect(
      dropAsset(gone, asset('Materials/stone.png', 'texture'), 10, 20),
    ).resolves.toBeUndefined()

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed', 'stone.png')
  })

  it('starts no compile for a drop that missed at the pick, and says it missed', async () => {
    compiles([])
    mocks.manifestIn.mockResolvedValue(null)
    // `as`: a view whose pick fails, as one torn down under the drop does.
    const gone = {
      sceneryAt: async () => {
        throw new Error('The world is disposed')
      },
    } as unknown as Viewport

    await dropAsset(gone, asset('Models/robot.glb', 'model'), 10, 20)

    expect(mocks.runAction).not.toHaveBeenCalled()
    expect(mocks.manifestIn).not.toHaveBeenCalled()
    said('content.log.dropMissed')
  })

  it('starts no compile once its scene went while the file came down', async () => {
    compiles([])
    mocks.manifestIn.mockResolvedValue(null)
    let land: (asset: Asset) => void = () => undefined
    const pending = new Promise<Asset>(resolve => (land = resolve))

    const dropped = dropAsset(viewport, pending, 10, 20)
    await Promise.resolve()
    openScene()
    land({ id: 'Models/robot.glb', type: 'model', name: 'robot.glb' })
    await dropped

    expect(mocks.runAction).not.toHaveBeenCalled()
    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed')
  })

  it('does nothing when nothing came: the pull said why', async () => {
    await dropAsset(viewport, Promise.resolve(null), 10, 20)

    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).not.toHaveBeenCalled()
  })
})

/** An actor of Place Actors, a camera unless told, as its drag carries it. */
const placement = (kind = 'camera') => {
  const transfer = dragTransfer()
  transfer.setData(PLACE_MIME, JSON.stringify({ kind }))
  const dropped = droppedPlacement(transfer)
  if (!dropped) throw new Error('No placement read')
  return dropped
}

describe('a Place Actors item dropped on the view', () => {
  it('lands where it fell', async () => {
    await dropPlacement(viewport, placement(), 10, 20)

    expect(mocks.act).toHaveBeenCalledWith('level.addActor', {
      kind: 'camera',
      position: [1, 2, 3],
    })
  })

  it('says it missed when the view could not say where it fell', async () => {
    // `as`: a view whose pick fails, as one torn down under the drop does.
    const gone = {
      sceneryAt: async () => {
        throw new Error('The world is disposed')
      },
    } as unknown as Viewport

    await dropPlacement(gone, placement(), 10, 20)

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed', i18n.t('details.kinds.camera'))
  })
})

describe('a drop on a sequence’s stage', () => {
  const SEQUENCE = 'Sequences/Film.seq.json'
  const tab = { open: true }
  const stage = () => stageDrops(SEQUENCE, () => tab.open)
  const spawned = (input: Record<string, unknown>) => [
    'levelSequence.spawn',
    { ...input, path: SEQUENCE },
  ]

  beforeEach(() => {
    tab.open = true
  })

  // What a drop on the scene's view adds to the scene, the stage makes the sequence's own: no scene
  // is needed, the sequence carries it.
  it('makes what makes an actor an actor the sequence brings itself, where it fell', async () => {
    closeLevel()

    await dropPlacement(viewport, placement(), 10, 20, stage())
    await dropAsset(viewport, asset('Audio/wind.mp3', 'audio'), 10, 20, stage())
    await dropAsset(viewport, asset(MANIFEST, 'model'), 10, 20, stage())

    expect(mocks.act.mock.calls).toEqual([
      spawned({ kind: 'camera', position: [1, 2, 3] }),
      spawned({ kind: 'ambientSound', position: [1, 2, 3], patch: { sound: 'Audio/wind.mp3' } }),
      spawned({ kind: 'model', name: 'robot', position: [1, 2, 3], patch: { source: MANIFEST } }),
    ])
  })

  it('refuses what makes no actor as the scene’s view refuses it, dressing nothing under it', async () => {
    await dropAsset(viewport, asset('Materials/stone.png', 'texture'), 10, 20, stage())

    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('viewport.dropRefused', { name: 'Materials/stone.png' }),
    )
  })

  // What only a scene holds would be refused there: said as any drop with nothing to do there.
  it('refuses what only a scene holds, making nothing', async () => {
    await dropPlacement(viewport, placement('playerStart'), 10, 20, stage())

    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('viewport.dropRefused', { name: i18n.t('details.kinds.playerStart') }),
    )
  })

  // A Level Sequence makes a Sequence Player, which plays it in the scene holding it: a scene's alone.
  it('refuses a Level Sequence, whose player only a scene holds, making nothing', async () => {
    await dropAsset(viewport, asset('Sequences/Intro.seq.json', 'levelSequence'), 10, 20, stage())

    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('viewport.dropRefused', { name: 'Sequences/Intro.seq.json' }),
    )
  })

  // As on every other view: a scene dropped opens.
  it('opens a scene dropped on it', async () => {
    await dropAsset(viewport, asset('Scenes/Other.scene.json', 'level'), 10, 20, stage())

    expect(mocks.act.mock.calls).toEqual([['level.open', { path: 'Scenes/Other.scene.json' }]])
    expect(mocks.writeLog).not.toHaveBeenCalled()
  })

  it('compiles a model before it lands, and misses once its tab closed meanwhile', async () => {
    compiles([job('c1', 'compiling')])
    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20, stage())
    expect(mocks.act).toHaveBeenCalledWith(
      'levelSequence.spawn',
      expect.objectContaining({ kind: 'model', patch: { source: MANIFEST }, path: SEQUENCE }),
    )
    mocks.act.mockReset()

    compiles([job('c1', 'compiling')], 'done', () => (tab.open = false))
    await dropAsset(viewport, asset('Models/robot.glb', 'model'), 10, 20, stage())

    expect(mocks.act).not.toHaveBeenCalled()
    said('content.log.dropMissed')
  })
})

describe('a drop on an actor a sequence carries', () => {
  const SEQUENCE = 'Sequences/Film.seq.json'
  const OTHER = 'Sequences/Other.seq.json'
  // Every hit falls on « box »: here, the sequence's own stand-in.
  const ghost = { ...createActor('mesh'), id: 'box' }
  const dressed = (patch: Record<string, unknown>) => [
    'levelSequence.updateSpawn',
    { path: SEQUENCE, actorId: 'box', patch },
  ]
  const stone = () => asset('Materials/stone.png', 'texture')
  const rust = () => asset('Materials/Rust.mat.json', 'material')

  beforeEach(() => {
    sequenceDocuments.hold(SEQUENCE, {
      ...emptySequence('custom', null),
      bindings: [{ id: 'b', actorId: ghost.id, name: 'Ghost', tracks: [], spawn: ghost }],
    })
    sequenceDocuments.hold(OTHER, emptySequence('custom', null))
  })

  afterEach(() => {
    sequenceDocuments.forget(SEQUENCE)
    sequenceDocuments.forget(OTHER)
  })

  // As a mesh of the scene is dressed: a picture paints it, a material file is worn.
  it('dresses its template on the sequence’s stage', async () => {
    const stage = stageDrops(SEQUENCE, () => true)
    await dropAsset(viewport, stone(), 10, 20, stage)
    await dropAsset(viewport, rust(), 10, 20, stage)

    expect(mocks.act.mock.calls).toEqual([
      dressed({ material: { map: 'Materials/stone.png' } }),
      dressed({ materialFile: 'Materials/Rust.mat.json' }),
    ])
  })

  // A lamp wears no material, and a script is a scene's component: refused, nothing changed.
  it('refuses what its template does not take', async () => {
    const lamp = { ...createActor('light', { light: 'point' }), id: 'box' }
    sequenceDocuments.hold(SEQUENCE, {
      ...emptySequence('custom', null),
      bindings: [{ id: 'b', actorId: lamp.id, name: 'Lamp', tracks: [], spawn: lamp }],
    })
    const stage = stageDrops(SEQUENCE, () => true)
    await dropAsset(viewport, stone(), 10, 20, stage)
    await dropAsset(viewport, asset('Scripts/spin.ts', 'script'), 10, 20, stage)

    expect(mocks.act).not.toHaveBeenCalled()
  })

  // The scene's world in its tab draws its stand-ins: what falls on one dresses it, what falls
  // on the scene's actors dresses them as ever.
  it('dresses its template in the scene’s world its tab shows, the scene’s own as ever', async () => {
    await dropAsset(viewport, stone(), 10, 20, sequenceSceneDrops(SEQUENCE))
    await dropAsset(viewport, rust(), 10, 20, sequenceSceneDrops(OTHER))

    expect(mocks.act.mock.calls).toEqual([
      dressed({ material: { map: 'Materials/stone.png' } }),
      ['material.assign', { actorId: 'box', path: 'Materials/Rust.mat.json' }],
    ])
  })
})
