// @vitest-environment jsdom
import type { LoadedModel, Object3D, Sequence as EngineSequence } from 'trillion3d'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import type { BorrowedViewport } from '@/engine/viewport'
import { at, createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { newMaterial } from '@/model/materialAsset'
import {
  emptyChannels,
  emptySequence,
  MATERIAL_COLOR,
  type Sequence,
  type SequenceKey,
  type TrackKind,
} from '@/model/sequence'
import { addCut, bindActors, carryActors, ensureTrack, setKeys } from '@/model/sequenceEdits'
import { focusingCamera } from '@/runtime/cameraFocus'
import { forgetMaterials, wearMaterialFile } from '@/runtime/materialFiles'
import { holderOf } from '@/runtime/mounts'
import { leaveForGood } from '@/runtime/objectGone'
import { createStandIns } from '@/runtime/standIns'
import { composedFrameAt, composeSequence } from '@/runtime/sequenceCompose'
import type { BindingFrame } from '@/runtime/sequenceEval'
import type { ModelSource } from '@/runtime/sequenceSpec'
import { createSequenceVoices } from '@/runtime/sequenceVoice'
import { useLogStore } from '@/stores/editor'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, testEngine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { secondsToUs } from '@shared/domain/time'
import { createSequencePreview } from './sequencePreview'

/**
 * The film camera as a preview finds it: in, or on its way (`loaded` false: none made nor read), and
 * what a build waits for it through (`arrival`); the editor's own fetch where none is set.
 */
const cine = vi.hoisted((): { loaded: boolean; arrival: Promise<void> | null } => ({
  loaded: true,
  arrival: null,
}))
vi.mock('@/engine/loadEngine', async importOriginal => {
  const actual = await importOriginal<typeof import('@/engine/loadEngine')>()
  return {
    ...actual,
    cineLoaded: () => cine.loaded && actual.cineLoaded(),
    filmCamera: () => {
      if (!cine.loaded) throw new Error('The film camera is not loaded')
      return actual.filmCamera()
    },
  }
})
vi.mock('@/engine/openProjectModules', async importOriginal => {
  const actual = await importOriginal<typeof import('@/engine/openProjectModules')>()
  return {
    ...actual,
    filmCameraAsked: (engine: Engine) => cine.arrival ?? actual.filmCameraAsked(engine),
  }
})

vi.mock('@/runtime/sequenceVoice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/sequenceVoice')>()),
  createSequenceVoices: vi.fn(() => ({ voice: vi.fn(), keepOnly: vi.fn(), stopAll: vi.fn() })),
}))

/** The frames the preview reads of a sequence itself, rather than through the engine. */
vi.mock('@/runtime/sequenceCompose', async importOriginal => {
  const original = await importOriginal<typeof import('@/runtime/sequenceCompose')>()
  return { ...original, composedFrameAt: vi.fn(original.composedFrameAt) }
})

/** What each model of the view plays a Skeletal Animation track on, as its animator lends it. */
const animated = vi.hoisted(() => new Map<string, ModelSource>())
vi.mock('@/features/animation/viewportAnimation', () => ({
  sequenceViewportModel: (_viewport: unknown, actorId: string) => animated.get(actorId) ?? null,
}))

/** A spawnable the test does not follow. */
const UNSEEN = { detach: () => undefined, remove: () => undefined, presence: { spawned: true } }

/** A spawnable whose leaving the view and going away are noted in `order`, under `name`. */
const noted = (order: string[], name: string) => ({
  detach: () => void order.push(`${name} out of view`),
  remove: () => void order.push(`${name} taken away`),
  presence: { spawned: true },
})

/** The clock and the ears of a world at rest, which the sounds of a sequence keep the pace of. */
const still = {
  clock: { paused: false, timeDilation: 1, onChange: () => () => undefined },
  listener: { volume: 1, paused: false, timeScale: 1 },
}

describe('a sequence previewed in the viewport', () => {
  beforeEach(() => {
    useLogStore.setState({ entries: [] })
    cine.loaded = true
    cine.arrival = null
  })

  // Every other viewport preview tells it there: a person and an agent (`log.read`) both read it.
  it('tells a sound it cannot play in the Output Log', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    createSequencePreview(viewport as unknown as BorrowedViewport).show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))
    const warn = vi.mocked(createSequenceVoices).mock.calls[0]?.[2]

    warn?.('Audio/Rain.ogg could not be played')

    expect(useLogStore.getState().entries[0]).toMatchObject({
      level: 'warn',
      text: 'Audio/Rain.ogg could not be played',
    })
  })

  it('stops playback and says why once, when the sequence cannot be made', async () => {
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => {
            throw new Error('refused')
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    const onFailed = vi.fn()
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const frame = {
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: true,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    }
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))

    expect(onFailed).toHaveBeenCalledOnce()
    expect(useLogStore.getState().entries.filter(one => one.text.includes('refused'))).toHaveLength(
      1,
    )
  })

  it('writes a sequence just made once at its head, even where it already stands', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    preview.show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))

    // The engine's sequence writes nothing when it is made: only a seek does.
    expect(sequence.seek).toHaveBeenCalledWith(0)
  })

  // The file holds no loop since its Sequence Player does: the transport's own toggle says it.
  it('goes round its range while the transport loops, and plays once when it stops', async () => {
    const sequence = {
      playing: false,
      time: 0,
      loopCount: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const frame = {
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: true,
      playing: true,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    }
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))
    expect(sequence.loopCount).toBe(-1)

    preview.show({ ...frame, loop: false })
    expect(sequence.loopCount).toBe(0)
  })

  // A spawnable built again was destroyed while the sequence that held it still stood: letting
  // that sequence go gave back what it found to a node that was gone, and the preview failed.
  it('lets its sequence go before a spawnable that sequence holds is taken away', async () => {
    const order: string[] = []
    let made = 0
    const sequenceOf = () => {
      const name = `sequence ${++made}`
      return {
        playing: false,
        time: 0,
        play: vi.fn(),
        pause: vi.fn(),
        seek: vi.fn(),
        dispose: () => void order.push(`${name} let go`),
        onFinished: () => () => undefined,
      }
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequenceOf() },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: (actor: Actor) => noted(order, actor.name),
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    const frame = (spawn: Actor) => ({
      composed: { ...composed, spawns: [spawn] },
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    const ghost = createActor('mesh', { name: 'Ghost' })
    preview.show(frame(ghost))
    await new Promise<void>(done => setTimeout(done, 50))

    preview.show(frame({ ...ghost, visible: false }))
    await new Promise<void>(done => setTimeout(done, 50))
    expect(order).toEqual(['Ghost out of view', 'sequence 1 let go', 'Ghost taken away'])
  })

  /**
   * A preview whose engine makes each sequence when the test says (`make`), its spawnables a ghost
   * whose template the test edits (`edit`), built by `spawn` (by default noted only); what is let go
   * and taken away, in its order.
   */
  function editedGhost(spawn?: BorrowedViewport['spawnPreview']) {
    const order: string[] = []
    const asked: (() => void)[] = []
    let made = 0
    let built = 0
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: () =>
            new Promise(resolve =>
              asked.push(() => {
                const name = `sequence ${++made}`
                resolve({
                  playing: false,
                  time: 0,
                  play: vi.fn(),
                  pause: vi.fn(),
                  seek: vi.fn(),
                  dispose: () => void order.push(`${name} let go`),
                  onFinished: () => () => undefined,
                })
              }),
            ),
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: spawn ?? ((actor: Actor) => noted(order, `${actor.name} ${++built}`)),
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    let ghost = createActor('mesh', { name: 'Ghost' })
    const show = () =>
      preview.show({
        composed: { ...composed, spawns: [ghost] },
        time: 0,
        level: emptyLevel('Test'),
        lockCuts: false,
        loop: false,
        playing: false,
        fromEngine: false,
        onFailed: vi.fn(),
        onHead: vi.fn(),
        onEnd: vi.fn(),
      })
    const pass = () => new Promise<void>(done => setTimeout(done, 50))
    return {
      order,
      preview,
      setHandlesAside: viewport.setHandlesAside,
      show,
      pass,
      edit: () => void (ghost = { ...ghost, visible: !ghost.visible }),
      /** The oldest sequence asked of the engine made, once the frame asks. */
      make: async () => {
        await pass()
        asked.shift()?.()
        await pass()
      },
    }
  }

  // A Spawned track taken off where the head stood with its spawnable out of the view: the sequence
  // made again wrote nothing of it, and it stayed out.
  it('puts every spawnable back in the view as the sequence is made again', async () => {
    const presence = { spawned: true }
    const { show, make } = editedGhost(() => ({ detach: vi.fn(), remove: vi.fn(), presence }))
    show()
    await make()
    presence.spawned = false
    show()
    await make()
    expect(presence.spawned).toBe(true)
  })

  // A build still under way held the ghost's old node, which was destroyed as its template changed:
  // let go once it landed, that build gave back what it found to a node gone.
  it('takes an edited spawnable away only once a build that bound it is let go', async () => {
    const { order, show, pass, edit, make } = editedGhost()
    show()
    await pass()

    edit()
    show()
    await pass()
    expect(order).toEqual(['Ghost 1 out of view'])
    await make()
    expect(order).toEqual(['Ghost 1 out of view', 'sequence 1 let go', 'Ghost 1 taken away'])
  })

  // Every bound actor and camera went back to its file pose until the new sequence stood: a blink
  // at each edit of a spawnable's template.
  it('plays the old sequence until the new one stands, then takes the old spawnable away', async () => {
    const { order, show, pass, edit, make } = editedGhost()
    show()
    await make()

    edit()
    show()
    await pass()
    expect(order).toEqual(['Ghost 1 out of view'])
    await make()
    expect(order).toEqual(['Ghost 1 out of view', 'sequence 1 let go', 'Ghost 1 taken away'])
  })

  // A spawnable built again stood in the view beside the one it replaced, which the old sequence
  // still bound: two copies until the new sequence stood.
  it('shows an edited spawnable once while the old sequence plays on', async () => {
    const scene = new testEngine.Scene()
    const root = testEngine.object.group()
    scene.add(root)
    const standIns = createStandIns({
      engine: testEngine,
      scene: { load: () => new Promise<LoadedModel>(() => undefined) },
      parent: root,
      assets: NO_ASSETS,
      options: { editor: true, world: framedWorld().world },
    })
    const { show, pass, edit, make } = editedGhost(actor => standIns.add(actor))
    show()
    await make()
    const old = root.children[0]

    edit()
    show()
    await pass()
    expect(root.children).toHaveLength(1)
    expect(root.children[0]).not.toBe(old)
    expect(old?._alive).toBe(true)
    await make()
    expect(old?._alive).toBe(false)
  })

  // The sequence's own rail built again as its points were edited: its camera stayed hung on the
  // old rail, out of the view, or under a node destroyed with it.
  it('builds what hangs on a spawnable again with it, hung on the new one', async () => {
    const scene = new testEngine.Scene()
    const root = testEngine.object.group()
    scene.add(root)
    const standIns = createStandIns({
      engine: testEngine,
      scene: { load: () => new Promise<LoadedModel>(() => undefined) },
      parent: root,
      assets: NO_ASSETS,
      options: { editor: true, world: framedWorld().world },
    })
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => ({
            playing: false,
            time: 0,
            play: vi.fn(),
            pause: vi.fn(),
            seek: vi.fn(),
            dispose: vi.fn(),
            onFinished: () => () => undefined,
          }),
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: (id: string) => standIns.objectOf(id),
      spawnPreview: (actor: Actor) => standIns.add(actor),
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const composed = composeSequence(emptySequence('custom', null), () => null)
    let rail = createActor('cameraRail')
    const lens = { ...createActor('camera', { name: 'Lens' }), parentId: rail.id }
    const show = () =>
      preview.show({
        // The camera listed before its rail: built after it all the same.
        composed: { ...composed, spawns: [lens, rail] },
        time: 0,
        level: emptyLevel('Test'),
        lockCuts: false,
        loop: false,
        playing: false,
        fromEngine: false,
        onFailed: vi.fn(),
        onHead: vi.fn(),
        onEnd: vi.fn(),
      })
    const pass = () => new Promise<void>(done => setTimeout(done, 50))
    const hungOnRail = () => {
      const railNode = standIns.objectOf(rail.id)
      return railNode !== null && standIns.objectOf(lens.id)?.parent === holderOf(railNode)
    }
    show()
    await pass()
    expect(hungOnRail()).toBe(true)
    const old = standIns.objectOf(lens.id)

    rail = { ...rail, visible: false }
    show()
    await pass()
    expect(hungOnRail()).toBe(true)
    expect(standIns.objectOf(lens.id)).not.toBe(old)
    expect(old?._alive).toBe(false)
  })

  // The view's markers could not be read: the build threw before it began, said nowhere, and was
  // left under way for good — the same sequence never made again.
  it('stops playback and says why when a build fails as it begins', async () => {
    const order: string[] = []
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => ({}) },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: (actor: Actor) => noted(order, actor.name),
      markers: () => {
        throw new Error('markers refused')
      },
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    const onFailed = vi.fn()
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    preview.show({
      composed: { ...composed, spawns: [createActor('mesh', { name: 'Ghost' })] },
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: true,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))

    expect(onFailed).toHaveBeenCalledOnce()
    expect(useLogStore.getState().entries.filter(one => one.text.includes('markers'))).toHaveLength(
      1,
    )
    preview.end()
    expect(order).toEqual(['Ghost taken away'])
  })

  // A spawnable its sequence held refused to go as that sequence was let go: the end stopped there,
  // the sequence left standing disposed, the other spawnables and the camera on air kept.
  it('ends whole though a spawnable its sequence held refuses to go, and says so', async () => {
    const ghosts: string[] = []
    let built = 0
    const { preview, show, pass, edit, make, setHandlesAside } = editedGhost(actor => {
      const name = `${actor.name} ${++built}`
      return {
        detach: () => void ghosts.push(`${name} out of view`),
        presence: { spawned: true },
        remove: () => {
          if (name === 'Ghost 1') throw new Error('Ghost 1 refused')
          ghosts.push(`${name} taken away`)
        },
      }
    })
    show()
    await make()
    edit()
    show()
    await pass()

    expect(() => preview.end()).not.toThrow()
    expect(ghosts).toEqual(['Ghost 1 out of view', 'Ghost 2 out of view'])
    expect(setHandlesAside).toHaveBeenLastCalledWith(false)
    expect(
      useLogStore.getState().entries.filter(one => one.text.includes('Ghost 1 refused')),
    ).toHaveLength(1)
  })

  // The old sequence's spawnable refused to go as the new one landed: the new one was never handed
  // over, nor ever let go, and the old one, disposed, stood on to be let go again.
  it('hands the new sequence over though the old one refuses to let go', async () => {
    let built = 0
    const { order, preview, show, pass, edit, make } = editedGhost(actor => {
      const name = `${actor.name} ${++built}`
      return {
        detach: () => undefined,
        presence: { spawned: true },
        remove: () => {
          if (name === 'Ghost 1') throw new Error('Ghost 1 refused')
        },
      }
    })
    show()
    await make()
    edit()
    show()
    await pass()
    await make()

    preview.end()
    expect(order).toEqual(['sequence 1 let go', 'sequence 2 let go'])
  })

  // One stale spawnable that refused to go stopped the others there: one stayed in the view, the
  // new one was never built, and the frame's promise failed with no one to hear it.
  it('takes every stale spawnable away and builds the new ones though one refuses', async () => {
    const order: string[] = []
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => {
            throw new Error('sequence refused')
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: (actor: Actor) => {
        order.push(`${actor.name} built`)
        return {
          detach: () => void order.push(`${actor.name} out of view`),
          presence: { spawned: true },
          remove: () => {
            if (actor.name === 'Ghost') throw new Error('Ghost refused')
            order.push(`${actor.name} taken away`)
          },
        }
      },
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    const frame = (spawns: Actor[]) => ({
      composed: { ...composed, spawns },
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    const pass = () => new Promise<void>(done => setTimeout(done, 50))
    preview.show(
      frame([createActor('mesh', { name: 'Ghost' }), createActor('mesh', { name: 'Crate' })]),
    )
    await pass()

    preview.show(frame([createActor('mesh', { name: 'Lamp' })]))
    await pass()

    expect(order).toEqual(['Ghost built', 'Crate built', 'Crate taken away', 'Lamp built'])
    expect(
      useLogStore.getState().entries.filter(one => one.text.includes('Ghost refused')),
    ).toHaveLength(1)
  })

  it('takes every spawnable away at its end, once a build it left is let go', async () => {
    const { order, preview, show, pass, make } = editedGhost()
    show()
    await pass()

    preview.end()
    expect(order).toEqual(['Ghost 1 out of view'])
    await make()
    expect(order).toEqual(['Ghost 1 out of view', 'sequence 1 let go', 'Ghost 1 taken away'])
  })

  /** A key of a linear curve. */
  const key = (seconds: number, value: number): SequenceKey => ({
    time: secondsToUs(seconds),
    value,
    interpolation: 'linear',
    tangentMode: 'auto',
    arrive: 0,
    leave: 0,
  })

  // The level's sync destroys a model leaving for good at once (`leaveForGood`), while the sequence
  // standing still plays a clip on its mixer and moves its actor: letting that sequence go gives
  // back what it found to what is gone, and a refusal there would leave it standing, said failed.
  it.each(['deleted', 'compiled again'])(
    'lets its sequence go without a failure once a model it animates is %s',
    async how => {
      const scene = new testEngine.Scene()
      const hero = createActor('model', { name: 'Hero' })
      const nodes = new Map<string, Object3D>()
      const wave = testEngine.animation.clip('Wave', 4, [
        testEngine.animation.numberTrack('arm.position.x', [0, 4], [0, 40]),
      ])
      const clipNamed = vi.fn(async () => wave)
      /** The hero's node hung, its model landed in it and animated, as the view builds it. */
      const land = () => {
        const node = testEngine.object.group()
        scene.add(node)
        const { model } = compiledModel()
        const arm = testEngine.object.group()
        arm.name = 'arm'
        model.add(arm)
        node.add(model)
        const mixer = testEngine.animation.createMixer(model)
        nodes.set(hero.id, node)
        animated.set(hero.id, {
          tracks: () => ({ mixer, clip: clipNamed }),
          onBound: () => () => undefined,
        })
        return { node, model }
      }
      const disposed: MockInstance<EngineSequence['dispose']>[] = []
      const viewport = {
        engine: {
          camera: testEngine.camera,
          animation: {
            sequence: async (...made: Parameters<typeof testEngine.animation.sequence>) => {
              const sequence = await testEngine.animation.sequence(...made)
              disposed.push(vi.spyOn(sequence, 'dispose'))
              return sequence
            },
          },
        },
        world: {
          scene,
          camera: {},
          beforeFrame: () => () => undefined,
          invalidate: vi.fn(),
          ...still,
        },
        objectOf: (id: string) => nodes.get(id) ?? null,
        standInOf: () => null,
        spawnPreview: () => UNSEEN,
        markers: () => [],
        setHandlesAside: vi.fn(),
        focusThrough: vi.fn(),
        lendFocus: vi.fn(),
        sight: { camera: {} },
      }
      // `as`: the members of a viewport a preview uses.
      const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
      const channels = emptyChannels({ property: 'transform' })
      channels[0] = { keys: [key(0, 0), key(4, 2)] }
      const sequence: Sequence = {
        ...emptySequence('custom', 'level'),
        bindings: [
          {
            id: 'hero',
            actorId: hero.id,
            name: hero.name,
            tracks: [{ id: 'move', property: 'transform', channels }],
            animation: {
              id: 'clips',
              lanes: [
                {
                  id: 'lane',
                  sections: [
                    {
                      id: 'wave',
                      clip: 'Wave',
                      start: 0,
                      duration: secondsToUs(4),
                      offset: 0,
                      playRate: 1,
                      loop: false,
                      fadeIn: 0,
                      fadeOut: 0,
                    },
                  ],
                },
              ],
            },
          },
        ],
      }
      const onFailed = vi.fn()
      const frame = {
        composed: composeSequence(sequence, () => null),
        time: secondsToUs(1),
        level: { ...emptyLevel('Test'), actors: [hero] },
        lockCuts: false,
        loop: false,
        playing: true,
        fromEngine: false,
        onFailed,
        onHead: vi.fn(),
        onEnd: vi.fn(),
      }
      const first = land()
      preview.show(frame)
      // Built off the clock: a loaded run takes longer than any fixed wait.
      await vi.waitFor(() => expect(disposed).toHaveLength(1))
      expect(clipNamed).toHaveBeenCalledWith('Wave')

      leaveForGood(first.node, undefined, [])
      expect(first.model._alive).toBe(false)
      if (how === 'deleted') {
        nodes.delete(hero.id)
        animated.delete(hero.id)
      } else land()
      preview.show(frame)
      await vi.waitFor(() => expect(disposed).toHaveLength(2))

      expect(useLogStore.getState().entries).toEqual([])
      expect(onFailed).not.toHaveBeenCalled()
      expect(disposed[0]).toHaveBeenCalledOnce()
      expect(disposed[1]).not.toHaveBeenCalled()
      preview.end()
      expect(disposed[1]).toHaveBeenCalledOnce()
      animated.clear()
    },
  )

  // A sequence's stage holds what the sequence carries, none of a scene's actors: a binding whose
  // actor the world lacks plays nothing, and the rest plays all the same, nothing refused. An actor
  // it carries plays on its stand-in, though the scene holds one of its id (a file written so by
  // hand).
  it('plays what the world holds, a binding whose actor it lacks playing nothing', async () => {
    const specs: { tracks: { target?: unknown }[] }[] = []
    const objects = new Map<string, Object3D>()
    const sceneObjects = new Map<string, Object3D>()
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async (_root: unknown, spec: { tracks: { target?: unknown }[] }) => {
            specs.push(spec)
            return {
              playing: false,
              time: 0,
              play: vi.fn(),
              seek: vi.fn(),
              pause: vi.fn(),
              dispose: vi.fn(),
              onFinished: () => () => undefined,
            }
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => sceneObjects.get(id) ?? null,
      standInOf: (id: string) => objects.get(id) ?? null,
      spawnPreview: (actor: Actor) => {
        objects.set(actor.id, testEngine.object.group())
        const leave = () => void objects.delete(actor.id)
        return { detach: leave, remove: leave, presence: { spawned: true } }
      },
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    const ghost = createActor('mesh', { name: 'Ghost' })
    const absent = createActor('mesh', { name: 'Absent' })
    const twin = { ...createActor('light', { name: 'Twin' }), id: ghost.id }
    sceneObjects.set(twin.id, testEngine.object.group())
    let serial = 0
    const ids = () => `id${++serial}`
    const carried = carryActors(emptySequence('custom', null), [ghost], ids)
    const bound = bindActors(carried, [absent], ids)
    const sequence = bound.bindings.reduce(
      (keyed, binding) => setKeys(keyed, binding.tracks[0]?.id ?? '', 0, [1, 2, 3]),
      bound,
    )
    const onFailed = vi.fn()
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)

    preview.show({
      composed: composeSequence(sequence, () => null),
      time: 0,
      level: { ...emptyLevel('Stage'), actors: [twin] },
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await vi.waitFor(() => expect(specs).toHaveLength(1))

    expect(onFailed).not.toHaveBeenCalled()
    const targets = new Set(specs[0]?.tracks.map(track => track.target))
    expect(targets.has(objects.get(ghost.id))).toBe(true)
    expect(targets.size).toBe(1)
    preview.end()
  })

  // The view locked to the cuts blends a shot's ease as the game does, at the head the transport
  // stands on: scrubbed, it shows the blend there.
  it('blends a shot in from the view’s own eye over its ease, at the head it stands on', async () => {
    const cam = createActor('camera', { name: 'Cam' })
    const node = testEngine.object.group()
    node.position.set(10, 0, 0)
    const eye = testEngine.camera.perspective()
    let drawn: () => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: () => void) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => (id === cam.id ? node : null),
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = addCut(
      { ...emptySequence('custom', 'level'), end: secondsToUs(8) },
      { id: 'cut', cameraId: cam.id, start: 0, easeIn: secondsToUs(2), blend: 'linear' },
    )
    const composed = composeSequence(sequence, () => null)
    const at = (seconds: number) => ({
      composed,
      time: secondsToUs(seconds),
      level: { ...emptyLevel('Test'), actors: [cam] },
      lockCuts: true,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })

    preview.show(at(0.5))
    await vi.waitFor(() => expect(viewport.sight.camera).not.toBe(eye))
    drawn()
    expect(viewport.sight.camera.position.x).toBeCloseTo(2.5)
    expect(viewport.setHandlesAside).toHaveBeenLastCalledWith(true)
    // Past its ease: the shot itself, from the view's next frame.
    preview.show(at(3))
    drawn()
    expect(viewport.sight.camera.position.x).toBeCloseTo(10)
    preview.end()
    expect(viewport.sight.camera).toBe(eye)
  })

  // A sequence's tab reopened at start builds its preview before the film camera's code came: its
  // cut's lens threw, and the preview stayed failed until the sequence changed.
  it('waits for the film camera before making its cuts, then looks through the lens', async () => {
    const made = createActor('camera', { name: 'Cam' })
    if (made.kind !== 'camera') throw new Error('a camera actor')
    const cam: Actor = { ...made, cine: { focusMethod: 'manual', focusDistance: 3 } }
    let arrive: () => void = () => undefined
    cine.loaded = false
    cine.arrival = new Promise<void>(resolve => (arrive = resolve))
    const node = testEngine.object.group()
    const eye = testEngine.camera.perspective()
    let drawn: () => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: () => void) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => (id === cam.id ? node : null),
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = addCut(
      { ...emptySequence('custom', 'level'), end: secondsToUs(4) },
      { id: 'cut', cameraId: cam.id, start: 0 },
    )
    const onFailed = vi.fn()
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam] },
      lockCuts: true,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))
    expect(onFailed).not.toHaveBeenCalled()
    expect(viewport.sight.camera).toBe(eye)

    cine.loaded = true
    arrive()
    await vi.waitFor(() => expect(viewport.sight.camera).not.toBe(eye))
    drawn()
    expect(focusingCamera(viewport.sight.camera)?.focusDistance).toBe(3)
    expect(onFailed).not.toHaveBeenCalled()
    preview.end()
  })

  // The world's one depth of field: the cut on air drives it, the level's back at the end.
  it('hands the view the film camera on air, whose focus drives the level’s and its plane, until its end', async () => {
    const made = createActor('camera', { name: 'Cam' })
    if (made.kind !== 'camera') throw new Error('a camera actor')
    const cam: Actor = { ...made, cine: { focusMethod: 'manual', focusDistance: 3 } }
    const node = testEngine.object.group()
    const eye = testEngine.camera.perspective()
    let drawn: () => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: () => void) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => (id === cam.id ? node : null),
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = addCut(
      { ...emptySequence('custom', 'level'), end: secondsToUs(4) },
      { id: 'cut', cameraId: cam.id, start: 0 },
    )
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam] },
      lockCuts: true,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await vi.waitFor(() => expect(viewport.sight.camera).not.toBe(eye))
    drawn()

    const shot = viewport.sight.camera
    // A head that stands: the focus taken at once.
    expect(viewport.focusThrough).toHaveBeenLastCalledWith(shot, Number.POSITIVE_INFINITY)
    expect(focusingCamera(shot)?.focusDistance).toBe(3)
    // The camera's focus plane stands where its cut focuses, its own once the preview ends.
    const lenses = viewport.lendFocus.mock.lastCall?.[0]
    expect(lenses?.(cam.id)).toBe(shot)
    preview.end()
    expect(viewport.focusThrough).toHaveBeenLastCalledWith(null, 0)
    expect(viewport.lendFocus).toHaveBeenLastCalledWith(null)
  })

  // A camera aimed at the Player binding: in the Sequence editor, at the actor that stands in for the avatar.
  it('looks at and follows the Player binding’s stand-in through the cuts', async () => {
    const cam = createActor('camera', { name: 'Cam' })
    const hero = createActor('mesh', { name: 'Hero' })
    const nodes = new Map([
      [cam.id, testEngine.object.group()],
      [hero.id, testEngine.object.group()],
    ])
    nodes.get(cam.id)?.position.set(10, 0, 0)
    nodes.get(hero.id)?.position.set(0, 0, -4)
    const eye = testEngine.camera.perspective()
    let drawn: (frame: { delta: number }) => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: typeof drawn) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => nodes.get(id) ?? null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      heldByHandles: () => false,
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = addCut(
      {
        ...emptySequence('custom', 'level'),
        end: secondsToUs(8),
        bindings: [
          {
            id: 'camera',
            actorId: cam.id,
            name: cam.name,
            tracks: [],
            lookAt: { bindingId: 'hero', offset: [0, 1, 0] },
            follow: { bindingId: 'hero', offset: [4, 1, 4] },
          },
          { id: 'hero', actorId: hero.id, name: hero.name, tracks: [], player: true },
        ],
      },
      { id: 'cut', cameraId: cam.id, start: 0 },
    )
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam, hero] },
      lockCuts: true,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await vi.waitFor(() => expect(viewport.sight.camera).not.toBe(eye))
    drawn({ delta: 0 })
    const { camera } = viewport.sight
    // 4 m aside of the stand-in, 4 m behind and 1 m up, looking level at its chest.
    expect(camera.position.toArray()).toEqual([4, 1, 0])
    const ahead = testEngine.math.vector3().set(0, 0, -1).applyQuaternion(camera.quaternion)
    expect(ahead.x).toBeCloseTo(-Math.SQRT1_2)
    expect(ahead.y).toBeCloseTo(0)
    expect(ahead.z).toBeCloseTo(-Math.SQRT1_2)
    // The stand-in moved by hand: the shot goes with it.
    nodes.get(hero.id)?.position.set(2, 0, -4)
    drawn({ delta: 0 })
    expect(camera.position.toArray()).toEqual([6, 1, 0])
    preview.end()
  })

  // Seen in the Sequence editor's view not locked on the cuts: the camera's body stood where its keys put
  // it, not where it aims. The camera actor itself takes its cut camera's place and turn.
  it('stands the body of a camera that aims where its cut camera stands, and back at its end', async () => {
    const rest: [number, number, number] = [10, 0, 0]
    const cam = { ...createActor('camera', { name: 'Cam' }), transform: at(rest) }
    const hero = { ...createActor('mesh', { name: 'Hero' }), transform: at([0, 0, -4]) }
    const nodes = new Map([
      [cam.id, testEngine.object.group()],
      [hero.id, testEngine.object.group()],
    ])
    const root = testEngine.object.group()
    for (const node of nodes.values()) root.add(node)
    nodes.get(cam.id)?.position.set(...rest)
    nodes.get(hero.id)?.position.set(0, 0, -4)
    const eye = testEngine.camera.perspective()
    let drawn: (frame: { delta: number }) => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: typeof drawn) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => nodes.get(id) ?? null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      heldByHandles: () => false,
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = {
      ...emptySequence('custom', 'level'),
      end: secondsToUs(8),
      bindings: [
        {
          id: 'camera',
          actorId: cam.id,
          name: cam.name,
          tracks: [],
          lookAt: { bindingId: 'hero', offset: [0, 1, 0] },
          follow: { bindingId: 'hero', offset: [4, 1, 4] },
        },
        { id: 'hero', actorId: hero.id, name: hero.name, tracks: [] },
      ],
    } satisfies Sequence
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam, hero] },
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    const body = nodes.get(cam.id)
    await vi.waitFor(() => {
      drawn({ delta: 0 })
      expect(body?.position.toArray()).toEqual([4, 1, 0])
    })
    // Drawn again at a head that stands: where it aims, not that far again from there.
    drawn({ delta: 0 })
    expect(body?.position.toArray()).toEqual([4, 1, 0])
    const ahead = testEngine.math
      .vector3()
      .set(0, 0, -1)
      .applyQuaternion(body?.quaternion ?? eye.quaternion)
    expect(ahead.x).toBeCloseTo(-Math.SQRT1_2)
    expect(ahead.z).toBeCloseTo(-Math.SQRT1_2)
    // The view keeps its own eye: not locked on the cuts.
    expect(viewport.sight.camera).toBe(eye)

    preview.end()
    expect(body?.position.toArray()).toEqual(rest)
    expect(body?.quaternion.w).toBeCloseTo(1)
  })

  // Seen in a review: while the head ran, each frame read the whole sequence — every binding, every
  // track — to set the body of a camera that aims back where its keys put it.
  it('reads only the places of the cameras that aim to set their bodies back each frame', async () => {
    const cam = { ...createActor('camera', { name: 'Cam' }), transform: at([10, 0, 0]) }
    const hero = { ...createActor('mesh', { name: 'Hero' }), transform: at([0, 0, -4]) }
    const nodes = new Map([
      [cam.id, testEngine.object.group()],
      [hero.id, testEngine.object.group()],
    ])
    const root = testEngine.object.group()
    for (const node of nodes.values()) root.add(node)
    const eye = testEngine.camera.perspective()
    let drawn: (frame: { delta: number }) => void = () => undefined
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: typeof drawn) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => nodes.get(id) ?? null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      heldByHandles: () => false,
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    let serial = 0
    const ids = () => `id${++serial}`
    const keyed: [Actor, TrackKind, number[]][] = [
      [cam, { property: 'transform' }, [1, 2, 3]],
      [cam, { property: 'visible' }, [1]],
      [hero, { property: 'transform' }, [0, 0, -4]],
    ]
    const sequence = keyed.reduce<Sequence>(
      (held, [actor, kind, values]) => {
        const made = ensureTrack(held, actor, kind, ids)
        return setKeys(made.sequence, made.trackId, 0, values)
      },
      {
        ...emptySequence('custom', 'level'),
        end: secondsToUs(8),
        bindings: [
          {
            id: 'camera',
            actorId: cam.id,
            name: cam.name,
            tracks: [],
            follow: { bindingId: 'hero', offset: [4, 1, 4] },
          },
          { id: 'hero', actorId: hero.id, name: hero.name, tracks: [] },
        ],
      },
    )
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam, hero] },
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    const read = vi.mocked(composedFrameAt)
    await vi.waitFor(() => {
      read.mockClear()
      drawn({ delta: 0 })
      expect(read).toHaveBeenCalled()
    })

    for (const { value } of read.mock.results)
      expect(
        value.bindings.map((one: BindingFrame) => [one.actorId, Object.keys(one.values)]),
      ).toEqual([[cam.id, ['transform']]])
    preview.end()
  })

  // Seen in the Sequence editor: a camera it carries, which aims, dragged with the head stopped, snapped
  // back under the handles each frame, and the release read where it aims — nothing moved or keyed.
  it('leaves the body of a camera that aims where the handles drag it, and aims it again after', async () => {
    const cam = { ...createActor('camera', { name: 'Cam' }), transform: at([10, 0, 0]) }
    const hero = { ...createActor('mesh', { name: 'Hero' }), transform: at([0, 0, -4]) }
    const nodes = new Map([
      [cam.id, testEngine.object.group()],
      [hero.id, testEngine.object.group()],
    ])
    const root = testEngine.object.group()
    for (const node of nodes.values()) root.add(node)
    nodes.get(hero.id)?.position.set(0, 0, -4)
    const body = nodes.get(cam.id)
    const eye = testEngine.camera.perspective()
    let drawn: (frame: { delta: number }) => void = () => undefined
    let held: Object3D | null = null
    const viewport = {
      engine: testEngine,
      world: {
        scene: new testEngine.Scene(),
        camera: eye,
        beforeFrame: (hook: typeof drawn) => {
          drawn = hook
          return () => undefined
        },
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => nodes.get(id) ?? null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      heldByHandles: (object: Object3D) => object === held,
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: eye },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    const sequence = {
      ...emptySequence('custom', 'level'),
      end: secondsToUs(8),
      bindings: [
        {
          id: 'camera',
          actorId: cam.id,
          name: cam.name,
          tracks: [],
          follow: { bindingId: 'hero', offset: [4, 1, 4] },
        },
        { id: 'hero', actorId: hero.id, name: hero.name, tracks: [] },
      ],
    } satisfies Sequence
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: secondsToUs(1),
      level: { ...emptyLevel('Test'), actors: [cam, hero] },
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await vi.waitFor(() => {
      drawn({ delta: 0 })
      expect(body?.position.toArray()).toEqual([4, 1, 0])
    })

    // The handles take it and move it: the frames drawn meanwhile leave it there.
    held = body ?? null
    body?.position.set(7, 2, 3)
    drawn({ delta: 0 })
    drawn({ delta: 0 })
    expect(body?.position.toArray()).toEqual([7, 2, 3])
    held = null
    drawn({ delta: 0 })
    expect(body?.position.toArray()).toEqual([4, 1, 0])
    preview.end()
  })

  // Seen in the Sequence editor: a colour keyed on one crate's material showed on every crate wearing the
  // same material file.
  it('dresses a mesh its material track writes in a copy of its file, kept through a rebuild, until its end', async () => {
    const ROCK = 'Materials/Rock.mtlx'
    const assets = { url: async (path: string) => path, read: async () => newMaterial() }
    const drawn = framedWorld()
    const scene = new testEngine.Scene()
    const [one, other] = [0, 1].map(() => {
      const mesh = testEngine.object.mesh(
        testEngine.geometry.box(1, 1, 1),
        testEngine.material.meshBasic({}),
      )
      scene.add(mesh)
      wearMaterialFile(testEngine, mesh, ROCK, false, assets, undefined, drawn.world)
      return mesh
    })
    if (!one || !other) throw new Error('Two meshes')
    const own = one.material
    await vi.waitFor(() => expect(other.material).not.toBe(own))
    await vi.waitFor(() => expect(one.material).toBe(other.material))
    const shared = other.material
    const crate = createActor('mesh', { name: 'Crate' })
    const twin = createActor('mesh', { name: 'Twin' })
    const objects = new Map<string, Object3D>([
      [crate.id, one],
      [twin.id, other],
    ])
    let made = 0
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => {
            made += 1
            return {
              playing: false,
              time: 0,
              play: vi.fn(),
              seek: vi.fn(),
              pause: vi.fn(),
              dispose: vi.fn(),
              onFinished: () => () => undefined,
            }
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: (id: string) => objects.get(id) ?? null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      sight: { camera: {} },
    }
    const track = ensureTrack(emptySequence('custom', 'level'), crate, MATERIAL_COLOR, () => 'tint')
    const sequence = setKeys(track.sequence, track.trackId, 0, [1, 0, 0])
    const frame = () => ({
      composed: composeSequence(sequence, () => null),
      time: 0,
      level: { ...emptyLevel('Crates'), actors: [crate, twin] },
      lockCuts: false,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)

    preview.show(frame())
    await vi.waitFor(() => expect(made).toBe(1))
    const copy = one.material
    if (Array.isArray(copy)) throw new Error('One material')
    expect(copy).not.toBe(shared)
    expect(other.material).toBe(shared)
    // Composed again: made again, the copy taken over, never made twice.
    preview.show(frame())
    await vi.waitFor(() => expect(made).toBe(2))
    await new Promise<void>(done => setTimeout(done, 0))
    expect(one.material).toBe(copy)
    const freed = vi.spyOn(copy, 'dispose')

    preview.end()

    expect(one.material).toBe(shared)
    expect(freed).not.toHaveBeenCalled()
    drawn.frame()
    expect(freed).toHaveBeenCalledOnce()
    forgetMaterials()
  })

  // One preview per view of a sequence's tab, on the scene's world, which outlives that view.
  it('stops hearing the frames of the world once its view is gone', () => {
    const unhook = vi.fn()
    const viewport = {
      engine: { camera: { perspective: () => ({}) } },
      world: { scene: {}, camera: {}, beforeFrame: () => unhook, invalidate: vi.fn(), ...still },
      objectOf: () => null,
      standInOf: () => null,
      spawnPreview: () => UNSEEN,
      markers: () => [],
      setHandlesAside: vi.fn(),
      focusThrough: vi.fn(),
      lendFocus: vi.fn(),
      sight: { camera: {} },
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    expect(unhook).not.toHaveBeenCalled()

    preview.dispose()

    expect(unhook).toHaveBeenCalledOnce()
  })
})
