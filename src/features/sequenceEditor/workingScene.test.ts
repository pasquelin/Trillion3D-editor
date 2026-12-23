// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { setViewportStatus } from '@/engine/viewportRegistry'
import { FILE_READ_ACTIONS } from '@/features/content/fileReadActions'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { VIEWPORT_ACTIONS } from '@/features/viewport/actions'
import { BOOKMARK_ACTIONS } from '@/features/viewport/bookmarkActions'
import { useEditedTab } from '@/features/viewport/frontDocument'
import { VIEW_ACTIONS } from '@/features/viewport/viewActions'
import { documentId, setDocumentsApi, useFrontDocument } from '@/features/shell/documents'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import type { Actor } from '@/model/level'
import { trackKey, type Sequence } from '@/model/sequence'
import { isScenePath } from '@/model/project'
import { i18n } from '@/i18n/i18n'
import {
  closeLevel,
  closeLevelDocuments,
  editLevelDocument,
  holdLevelCommands,
  levelDocumentState,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  redoLevel,
  SCENE_DOCUMENT,
  selectActors,
  showLevelDocument,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { projectFs, useProjectStore, watchedFileSystem } from '@/stores/project'
import {
  patchSequenceEditorView,
  sequenceEditorViewOf,
  useSequenceEditor,
} from '@/stores/sequenceEditor'
import { aimed } from '@/templates/build'
import { keyRef } from '@/engines/timeline/sequenceBandRows'
import { SECOND, snapToFrame, usToSeconds } from '@shared/domain/time'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from './actions'
import { pickSpawnAt } from './pickedSpawn'
import { sequenceDocuments } from './sequenceDocuments'
import { scenePathOfId, STAGE_IN_FRONT, stageRefusal, useSceneRefusal } from './workingScene'

const OTHER = 'Scenes/Other.scene.json'
const BROKEN = 'Scenes/Broken.scene.json'
const MODEL = 'Models/Hero.glb'
const crate = createActor('mesh', { name: 'Crate' })
const lens = createActor('camera', { name: 'Lens' })
const main: Level = { ...emptyLevel('Main'), actors: [crate, lens] }
const other: Level = emptyLevel('Other')

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const errorOf = async (name: string, input: unknown) => {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

/** A sequence made by its action, unopened, its path and what it holds. */
async function made(input: Record<string, unknown> = {}): Promise<string> {
  // `as`: `levelSequence.create` answers the path it wrote.
  const answer = (await ok('levelSequence.create', {
    template: 'custom',
    open: false,
    ...input,
  })) as { path: string }
  return answer.path
}

const held = (path: string): Sequence => sequenceDocuments.held(path).value

/** A camera's lens angle, an engine field a track keys. */
const FOV = { target: 'camera', field: 'fov' }

/** The view the actions reach, looking from `position` at `target`. */
function viewLookingFrom(position: [number, number, number], target: [number, number, number]) {
  // `as`: the members of a view an action reads: where its eye stands, and what it shows of an
  // actor (nothing here: the answers then read the documents alone).
  const view = {
    cameraPose: () => ({ position, target }),
    onRenderSize: () => () => undefined,
    objectOf: () => null,
    standInOf: () => null,
  } as unknown as Viewport
  setViewportStatus('ready', view)
}

beforeAll(() =>
  registerActions([
    ...SEQUENCE_ACTIONS,
    ...FILE_READ_ACTIONS,
    ...EDITOR_ACTIONS,
    ...LEVEL_ACTIONS,
    ...VIEWPORT_ACTIONS,
    ...VIEW_ACTIONS,
    ...BOOKMARK_ACTIONS,
  ]),
)

beforeEach(() => {
  for (const path of Object.keys(sequenceDocuments.useEntries.getState().entries))
    sequenceDocuments.forget(path)
  // A sequence made again at the same path is looked at afresh: nothing picked on its band.
  useSequenceEditor.setState({ views: {} })
  useProjectStore.setState({
    fs: memoryFileSystem({ [SCENE]: JSON.stringify(main), [OTHER]: JSON.stringify(other) }),
  })
  closeLevelDocuments()
  openLevel(SCENE, main)
  selectActors([])
})

afterEach(() => {
  setViewportStatus('closed')
  setDocumentsApi(null)
  useFrontDocument.setState({ id: null })
  useEditedTab.setState({ id: null })
})

describe('the scene a sequence works with', () => {
  it('is the open one unless told: none, or another scene file, read without opening it', async () => {
    expect(held(await made()).levelId).toBe(main.id)
    expect(held(await made({ scene: null })).levelId).toBeNull()
    expect(held(await made({ scene: OTHER })).levelId).toBe(other.id)
    expect(useLevelStore.getState().path).toBe(SCENE)
    expect(await errorOf('levelSequence.create', { scene: 'Scenes/Gone.scene.json' })).toMatch(
      /No scene at Scenes\/Gone/,
    )
  })

  // Working with no scene, a keyed template brings what it films with: none of the open scene's.
  it('builds a keyed template of no scene from what it brings itself', async () => {
    const path = await made({ template: 'orbitFull', scene: null })
    const { bindings, cuts } = held(path)
    const camera = bindings.find(binding => binding.actorId === cuts[0]?.cameraId)

    expect(camera?.spawn?.kind).toBe('camera')
    expect(bindings.every(binding => binding.spawn !== undefined)).toBe(true)
  })

  // The scene's selection is hidden on a stage: it chose the subject unseen.
  it('casts no actor selected in the scene while a sequence’s stage is in front', async () => {
    const barrel = createActor('mesh', { name: 'Barrel' })
    openLevel(SCENE, { ...main, actors: [crate, barrel, lens] })
    selectActors([barrel.id])
    useFrontDocument.setState({ id: documentId('levelSequence', await made({ scene: null })) })

    const moved = held(await made({ template: 'doorSwing' })).bindings.map(one => one.actorId)

    expect(moved).toContain(crate.id)
    expect(moved).not.toContain(barrel.id)
  })

  it('is set and taken off by levelSequence.link, one undoable step', async () => {
    const path = await made()

    await ok('levelSequence.link', { path, scene: OTHER })
    expect(held(path).levelId).toBe(other.id)
    await ok('levelSequence.link', { path, scene: null })
    expect(held(path).levelId).toBeNull()
    await ok('levelSequence.undo', { path })
    expect(held(path).levelId).toBe(other.id)
    expect(await errorOf('levelSequence.link', { path, scene: 'Scenes/Gone.scene.json' })).toMatch(
      /No scene/,
    )
  })

  // The world its tab shows is the world it acts on: on its own stage, what it carries alone.
  it.each([
    ['no scene', null],
    ['another scene', OTHER],
  ])(
    'refuses the open scene’s actors for a sequence of %s, keying what it carries',
    async (_, scene) => {
      const path = await made({ scene })
      const linked = held(path).levelId
      selectActors([crate.id])

      for (const asked of [{ actorIds: [crate.id] }, {}])
        expect(await errorOf('levelSequence.bind', { path, ...asked })).toMatch(
          /open the sequence.s working scene \(level\.open\), or link the sequence to the open scene/,
        )
      expect(
        await errorOf('levelSequence.addKey', { path, actorIds: [crate.id], time: 0 }),
      ).toMatch(/No actor .* carried by this sequence/)
      // `as`: `levelSequence.spawn` answers the actor it made.
      const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
        actorId: string
      }
      await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 0, values: [1, 2, 3] })

      expect(held(path).levelId).toBe(linked)
      expect(held(path).bindings.map(binding => binding.actorId)).toEqual([actorId])
    },
  )

  // Convert to Possessable puts the actor back in the scene, whatever document is edited.
  it('converts a carried actor back into the scene its tab shows, never into a model edited', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made and its binding.
    const { actorId, bindingId } = (await ok('levelSequence.spawn', { path, kind: 'light' })) as {
      actorId: string
      bindingId: string
    }
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Hero'))
    showLevelDocument(modelDocumentKey(MODEL))

    await ok('levelSequence.spawnable', { path, bindingIds: [bindingId], spawn: false })

    const ids = (key: string) => levelDocumentState(key)?.level?.actors.map(actor => actor.id)
    const [binding] = held(path).bindings
    expect(ids(SCENE_DOCUMENT)).toContain(binding?.actorId)
    expect(binding?.actorId).not.toBe(actorId)
    expect(ids(modelDocumentKey(MODEL))).toEqual([])
    expect(binding?.spawn).toBeUndefined()

    // Its tab on its own stage, the scene is not where it acts: refused, saying how to show it.
    await ok('levelSequence.link', { path, scene: null })
    expect(
      await errorOf('levelSequence.spawnable', { path, bindingIds: [bindingId], spawn: true }),
    ).toMatch(/link the sequence to the open scene/)
  })

  // What names the actor in the scene follows it there and back: a mirror still leaves it out.
  it('keeps an actor a mirror hides hidden once it comes back from the sequence', async () => {
    const mirror = createActor('planarReflection')
    if (mirror.kind !== 'planarReflection') throw new Error('not a mirror')
    mirror.hiddenActors = [lens.id, 'wall']
    const path = await made()
    editLevelDocument(SCENE_DOCUMENT, 'test', level => addActors(level, [mirror]), false)
    await ok('levelSequence.bind', { path, actorIds: [lens.id] })
    const bindingIds = [held(path).bindings[0]?.id]
    const hidden = () =>
      levelDocumentState(SCENE_DOCUMENT)?.level?.actors.flatMap(one =>
        one.kind === 'planarReflection' ? (one.hiddenActors ?? []) : [],
      )

    await ok('levelSequence.spawnable', { path, bindingIds, spawn: true })
    await ok('levelSequence.spawnable', { path, bindingIds, spawn: false })
    expect(held(path).bindings[0]?.actorId).not.toBe(lens.id)
    expect(hidden()).toEqual([held(path).bindings[0]?.actorId, 'wall'])
  })

  // Converted, the actor takes a fresh id, its binding and its cuts following: one ⌘Z may take back
  // the scene's step or the sequence's alone, and no stand-in then shares an id with the scene's.
  it('converts under fresh ids, each of the two steps undone and redone alone', async () => {
    const path = await made()
    await ok('levelSequence.bind', { path, actorIds: [lens.id] })
    await ok('levelSequence.addCut', { path, cameraId: lens.id, start: 0 })
    const bindingId = held(path).bindings[0]?.id
    const sceneIds = () => levelDocumentState(SCENE_DOCUMENT)?.level?.actors.map(one => one.id)
    const bound = () => {
      const [binding] = held(path).bindings
      return { id: binding?.actorId, spawn: binding?.spawn?.id, cut: held(path).cuts[0]?.cameraId }
    }
    // No stand-in shares an id with an actor of the scene, whichever step stands.
    const apart = () => {
      const { spawn } = bound()
      if (spawn) expect(sceneIds()).not.toContain(spawn)
    }

    await ok('levelSequence.spawnable', { path, bindingIds: [bindingId], spawn: true })
    const carriedId = bound().id
    expect(carriedId).not.toBe(lens.id)
    expect(bound()).toEqual({ id: carriedId, spawn: carriedId, cut: carriedId })
    expect(sceneIds()).not.toContain(lens.id)

    expect(undoLevel()).toBe(true)
    expect(sceneIds()).toContain(lens.id)
    apart()
    expect(sequenceDocuments.undo(path)).toBe(true)
    expect(bound()).toEqual({ id: lens.id, spawn: undefined, cut: lens.id })
    expect(sequenceDocuments.redo(path)).toBe(true)
    apart()
    expect(redoLevel()).toBe(true)
    expect(bound()).toEqual({ id: carriedId, spawn: carriedId, cut: carriedId })

    await ok('levelSequence.spawnable', { path, bindingIds: [bindingId], spawn: false })
    const possessedId = bound().id
    expect(possessedId).not.toBe(carriedId)
    expect(bound()).toEqual({ id: possessedId, spawn: undefined, cut: possessedId })
    expect(sceneIds()).toContain(possessedId)

    expect(sequenceDocuments.undo(path)).toBe(true)
    expect(bound()).toEqual({ id: carriedId, spawn: carriedId, cut: carriedId })
    apart()
    expect(undoLevel()).toBe(true)
    expect(sceneIds()).not.toContain(possessedId)
    expect(redoLevel()).toBe(true)
    apart()
    expect(sequenceDocuments.redo(path)).toBe(true)
    expect(bound()).toEqual({ id: possessedId, spawn: undefined, cut: possessedId })
  })

  // Its id alone was read: a file cut short or wrong elsewhere was linked all the same.
  it('refuses to link a file that is no valid scene, saying why', async () => {
    const path = await made()
    await projectFs().write(BROKEN, JSON.stringify({ ...other, id: 'lvl-broken', name: 42 }))

    expect(await errorOf('levelSequence.link', { path, scene: BROKEN })).toContain(
      'is not a valid scene',
    )
    expect(held(path).levelId).toBe(main.id)
  })

  // Unresolved: an actor of no scene open reads null, and its binding plays nothing.
  it('says which bindings the open scene holds, and what the tab shows', async () => {
    const path = await made()
    await ok('levelSequence.bind', { path, actorIds: [crate.id] })
    expect(await ok('levelSequence.get', { path })).toMatchObject({
      workingScene: { id: main.id, open: true, path: SCENE, name: 'Main' },
      tabShows: 'scene',
      bindings: [{ actorId: crate.id, actor: 'Crate' }],
    })
    await ok('level.save', {})

    openLevel(OTHER, other)

    expect(await ok('levelSequence.get', { path })).toMatchObject({
      workingScene: { id: main.id, open: false, path: SCENE },
      tabShows: 'stage',
      bindings: [{ actorId: crate.id, actor: null }],
    })
  })

  it('plays a sequence of another scene inside it, its bindings resolved where it plays', async () => {
    const outer = await made()
    const inner = await made({ scene: OTHER })

    // `as`: `levelSequence.addSub` answers the sub-sequence it laid.
    const laid = (await ok('levelSequence.addSub', { path: outer, sequence: inner, time: 0 })) as {
      subId: string
    }

    expect(held(outer).subs.map(sub => sub.id)).toEqual([laid.subId])
  })

  // Each scene file was parsed whole for its id, every actor of it built.
  it('reads a scene file’s id off its head, the rest of it never parsed', async () => {
    const actors = Array.from({ length: 50 }, (_, at) => createActor('mesh', { name: `Box ${at}` }))
    await projectFs().write(OTHER, JSON.stringify({ ...other, actors }))
    const parse = vi.spyOn(JSON, 'parse')

    expect(await scenePathOfId(projectFs(), other.id)).toBe(OTHER)
    expect(parse.mock.calls.map(([text]) => text.length).filter(length => length > 100)).toEqual([])
    parse.mockRestore()
  })

  it('finds a scene not open by its id among the project’s scenes, none when gone', async () => {
    await ok('level.save', {})
    expect(await scenePathOfId(projectFs(), other.id)).toBe(OTHER)
    expect(await scenePathOfId(projectFs(), main.id)).toBe(SCENE)
    expect(await scenePathOfId(projectFs(), 'lvl-gone')).toBeNull()
  })

  // Both the tab and its Details look for it at every change of a scene file, and agents too.
  it('looks scenes up in one search, made again only once a scene file changes', async () => {
    closeLevel()
    const fs = watchedFileSystem(
      memoryFileSystem({ [SCENE]: JSON.stringify(main), [OTHER]: JSON.stringify(other) }),
    )
    const read = vi.spyOn(fs, 'read')
    const sceneReads = () => read.mock.calls.filter(([at]) => isScenePath(at)).length

    expect(await scenePathOfId(fs, other.id)).toBe(OTHER)
    const searched = sceneReads()
    expect(await scenePathOfId(fs, main.id)).toBe(SCENE)
    await fs.write('Notes.txt', 'unrelated')
    expect(await scenePathOfId(fs, other.id)).toBe(OTHER)
    expect(sceneReads()).toBe(searched)

    // A scene written is read again alone: the others keep the id they were read with.
    await fs.write(OTHER, JSON.stringify({ ...other, id: 'lvl-renewed' }))
    expect(await scenePathOfId(fs, 'lvl-renewed')).toBe(OTHER)
    expect(await scenePathOfId(fs, other.id)).toBeNull()
    expect(await scenePathOfId(fs, main.id)).toBe(SCENE)
    expect(sceneReads()).toBe(searched + 1)

    // A scene removed goes alone: the others are not searched again.
    await fs.remove(OTHER)
    expect(await scenePathOfId(fs, 'lvl-renewed')).toBeNull()
    expect(await scenePathOfId(fs, main.id)).toBe(SCENE)
    expect(sceneReads()).toBe(searched + 1)
    // A folder removed takes the scenes it held.
    await fs.remove('Scenes')
    expect(await scenePathOfId(fs, main.id)).toBeNull()
  })
})

describe('cameras and actors made from the Sequence editor', () => {
  // A new camera lands at the viewport's eye, as a spawnable.
  it('cuts to a camera of the sequence’s own when none is given or selected', async () => {
    const path = await made()
    viewLookingFrom([4, 3, 8], [0, 1, 0])

    // `as`: `levelSequence.addCut` answers the camera it put on air, and whether it made it.
    const cut = (await ok('levelSequence.addCut', { path, start: 0 })) as {
      cameraId: string
      spawned: boolean
    }

    expect(cut.spawned).toBe(true)
    const binding = held(path).bindings.find(one => one.actorId === cut.cameraId)
    expect(binding?.spawn).toMatchObject({
      kind: 'camera',
      transform: { position: [4, 3, 8], rotation: aimed([4, 3, 8], [0, 1, 0]) },
    })
    expect(held(path).cuts.map(one => one.cameraId)).toEqual([cut.cameraId])
    expect(useLevelStore.getState().level?.actors).toEqual(main.actors)
  })

  it('cuts to the camera selected in the scene, making none', async () => {
    const path = await made()
    selectActors([crate.id, lens.id])

    // `as`: `levelSequence.addCut` answers the camera it put on air, and whether it made it.
    const cut = (await ok('levelSequence.addCut', { path, start: 0 })) as {
      cameraId: string
      spawned: boolean
    }

    expect(cut).toMatchObject({ cameraId: lens.id, spawned: false })
    expect(held(path).bindings).toEqual([])
  })

  // Its tab on its own stage, the scene's selection is not what it acts on.
  it('cuts to a camera of its own while its tab shows its stage, the scene’s selected one aside', async () => {
    const path = await made({ scene: null })
    selectActors([lens.id])

    // `as`: `levelSequence.addCut` answers the camera it put on air, and whether it made it.
    const cut = (await ok('levelSequence.addCut', { path, start: 0 })) as {
      cameraId: string
      spawned: boolean
    }

    expect(cut.spawned).toBe(true)
    expect(cut.cameraId).not.toBe(lens.id)
  })

  it('adds an actor the sequence carries, named apart, the scene left as it is', async () => {
    const path = await made()
    viewLookingFrom([0, 2, 6], [1, 0, 0])

    // `as`: `levelSequence.spawn` answers the actor it made.
    const lamp = (await ok('levelSequence.spawn', { path, kind: 'light', light: 'spot' })) as {
      actorId: string
    }
    await ok('levelSequence.spawn', { path, kind: 'camera' })
    await ok('levelSequence.spawn', { path, kind: 'camera' })

    const spawns = held(path).bindings.map(binding => binding.spawn)
    expect(spawns.map(actor => actor?.name)).toEqual(['Spot Light', 'Camera', 'Camera 2'])
    // Unplaced, a lamp stands where the view looks at.
    expect(spawns[0]).toMatchObject({ id: lamp.actorId, transform: { position: [1, 0, 0] } })
    expect(useLevelStore.getState().level?.actors).toEqual(main.actors)
  })

  // A sequence is a film of its own: a rig made from the Sequence editor is the sequence's, its camera too.
  it.each(['cameraRail', 'cameraCrane'])(
    'carries a %s with its camera hung on it, one undoable step, named apart',
    async kind => {
      const path = await made({ scene: null })
      await ok('levelSequence.spawn', { path, kind: 'camera' })
      // `as`: `levelSequence.spawn` answers the rig it made and the camera it came with.
      const rig = (await ok('levelSequence.spawn', { path, kind })) as {
        actorId: string
        camera: { actorId: string; bindingId: string }
      }

      const [, rigBinding, lensBinding] = held(path).bindings
      expect(rigBinding?.spawn).toMatchObject({ id: rig.actorId, kind, parentId: null })
      expect(lensBinding?.spawn).toMatchObject({
        id: rig.camera.actorId,
        kind: 'camera',
        name: 'Camera 2',
        parentId: rig.actorId,
      })
      expect(lensBinding?.id).toBe(rig.camera.bindingId)
      await ok('levelSequence.undo', { path })
      expect(held(path).bindings).toHaveLength(1)
    },
  )

  it('hangs an actor it carries under another it carries, never under one of the scene', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const rail = (await ok('levelSequence.spawn', { path, kind: 'cameraRail', name: 'Dolly' })) as {
      actorId: string
    }
    const lamp = (await ok('levelSequence.spawn', { path, kind: 'light', parentId: 'Dolly' })) as {
      actorId: string
    }
    expect(spawnOf(path, lamp.actorId)).toMatchObject({
      parentId: rail.actorId,
      // Unplaced, where a new one stands, in the frame of what it hangs on.
      transform: createActor('light').transform,
    })
    expect(
      await errorOf('levelSequence.spawn', { path, kind: 'light', parentId: crate.id }),
    ).toMatch(/No actor .* carried by this sequence/)

    await ok('levelSequence.updateSpawn', {
      path,
      actorId: lamp.actorId,
      patch: { parentId: null },
    })
    expect(spawnOf(path, lamp.actorId)?.parentId).toBeNull()
    await ok('levelSequence.updateSpawn', {
      path,
      actorId: rail.actorId,
      patch: { parentId: lamp.actorId },
    })
    expect(spawnOf(path, rail.actorId)?.parentId).toBe(lamp.actorId)
    expect(
      await errorOf('levelSequence.updateSpawn', {
        path,
        actorId: lamp.actorId,
        patch: { parentId: 'Camera' },
      }),
    ).toMatch(/loop/)
  })

  // The rig went back to the scene alone: its camera stayed the sequence's, hung on a rail no
  // world of the sequence would hold.
  it('converts a carried rig and its camera together, a camera alone refused', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the rig it made and the camera it came with.
    const rig = (await ok('levelSequence.spawn', { path, kind: 'cameraRail' })) as {
      bindingId: string
      camera: { bindingId: string }
    }
    expect(
      await errorOf('levelSequence.spawnable', {
        path,
        bindingIds: [rig.camera.bindingId],
        spawn: false,
      }),
    ).toMatch(/hangs under .* convert it/)

    await ok('levelSequence.spawnable', { path, bindingIds: [rig.bindingId], spawn: false })
    const scene = () => levelDocumentState(SCENE_DOCUMENT)?.level?.actors ?? []
    const [railId, lensId] = held(path).bindings.map(binding => binding.actorId)
    expect(held(path).bindings.map(binding => binding.spawn)).toEqual([undefined, undefined])
    expect(scene().find(actor => actor.id === lensId)?.parentId).toBe(railId)

    // Back: the rail takes its camera along, the whole family the sequence's again.
    await ok('levelSequence.spawnable', { path, bindingIds: [rig.bindingId], spawn: true })
    const [rail, lens] = held(path).bindings.map(binding => binding.spawn)
    expect(lens?.parentId).toBe(rail?.id)
    expect(scene().map(actor => actor.id)).toEqual(main.actors.map(actor => actor.id))
  })

  // An agent alone, with no scene at all: an unlinked film, its camera and its cut.
  it('lets an agent make a film of no scene, its camera and its cut, with actions alone', async () => {
    closeLevel()
    documentsCentre([])
    // `as`: `levelSequence.create` answers the path it wrote, and whether its tab shows it.
    const { path, shown } = (await ok('levelSequence.create', { template: 'custom' })) as {
      path: string
      shown: boolean
    }
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 0, values: [0, 2, 5] })
    await ok('levelSequence.addCut', { path, cameraId: actorId, start: 0 })

    expect(shown).toBe(true)
    expect(held(path)).toMatchObject({ levelId: null, cuts: [{ cameraId: actorId }] })
    expect(await ok('editor.state', {})).toMatchObject({
      sequenceEditor: { trail: [path], workingScene: null, tabShows: 'stage' },
    })
  })
})

/** The template of the actor `id` the sequence `path` carries. */
const spawnOf = (path: string, id: string): Actor | undefined =>
  held(path).bindings.find(binding => binding.spawn?.id === id)?.spawn

describe('the scene’s own commands while a sequence’s stage is in front', () => {
  // As at start-up (`registerAllActions`): the scene edited behind a stage is one it does not show.
  beforeEach(() => holdLevelCommands(stageRefusal))
  afterEach(() => holdLevelCommands(() => null))

  it('are refused, saying why, the scene left as it is; a read still answers', async () => {
    const path = await made({ scene: null })
    useFrontDocument.setState({ id: documentId('levelSequence', path) })

    expect(await errorOf('level.addActor', { kind: 'mesh' })).toBe(STAGE_IN_FRONT)
    expect(await errorOf('level.removeActors', { ids: [crate.id] })).toBe(STAGE_IN_FRONT)
    expect(await errorOf('level.updateActor', { id: crate.id, patch: { name: 'Box' } })).toBe(
      STAGE_IN_FRONT,
    )
    expect(useLevelStore.getState().level).toEqual(main)
    expect(await ok('level.get', {})).toMatchObject({ path: SCENE })
  })

  // Its tab draws a stage for a file it cannot read: what it shows is what the commands follow.
  it('are refused while the sequence in front cannot be read, its tab showing a stage', async () => {
    const path = 'Sequences/Broken.seq.json'
    await projectFs().write(path, '{ not a sequence')
    useFrontDocument.setState({ id: documentId('levelSequence', path) })
    // Its tab shows it: the failed read is what that tab goes by.
    const tab = sequenceDocuments.shown(path)
    await expect(sequenceDocuments.ensure(path)).rejects.toThrow()

    expect(await errorOf('level.addActor', { kind: 'mesh' })).toBe(STAGE_IN_FRONT)
    expect(useLevelStore.getState().level).toEqual(main)
    tab()
    sequenceDocuments.forget(path)
  })

  // The view in front is the stage's: what it frames and where it looks are the stage's own.
  it('frame what the stage shows, and leave the scene’s bookmarks to the scene', async () => {
    const path = await made({ scene: null })
    useFrontDocument.setState({ id: documentId('levelSequence', path) })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    selectActors([crate.id])
    const frame = vi.fn()
    // `as`: the members of a view the actions read: what it frames.
    setViewportStatus('ready', {
      frame,
      onRenderSize: () => () => undefined,
    } as unknown as Viewport)

    await ok('viewport.frame', {})
    expect(frame).toHaveBeenLastCalledWith([], [])
    await ok('levelSequence.selectSpawn', { path, actorId })
    await ok('viewport.frame', {})
    expect(frame).toHaveBeenLastCalledWith([], [actorId])
    expect(await errorOf('viewport.jumpToBookmark', { slot: 1 })).toBe(STAGE_IN_FRONT)
  })

  // A script's tab brought forward leaves the stage's view the one the actions reach: its eye was
  // written into the scene's bookmarks, its world moved and piloted, each answering success.
  it('are refused while the stage is the tab edited, a tab of another kind in front', async () => {
    const path = await made({ scene: null })
    useEditedTab.setState({ id: documentId('levelSequence', path) })
    useFrontDocument.setState({ id: documentId('code', 'Scripts/Door.ts') })
    viewLookingFrom([9, 9, 9], [0, 0, 0])

    expect(await errorOf('viewport.setBookmark', { slot: 1 })).toBe(STAGE_IN_FRONT)
    expect(await errorOf('viewport.snapToFloor', { ids: [crate.id] })).toBe(STAGE_IN_FRONT)
    expect(useLevelStore.getState().level).toEqual(main)
  })

  // The rows that run them — the Settings' level scope, « Add to level » — stayed offered there,
  // then were refused.
  it('grey their rows while the stage is the tab edited, a tab of another kind in front', async () => {
    const path = await made({ scene: null })
    const { result } = renderHook(() => useSceneRefusal('No scene'))
    expect(result.current).toBeNull()

    act(() => {
      useEditedTab.setState({ id: documentId('levelSequence', path) })
      useFrontDocument.setState({ id: documentId('code', 'Scripts/Door.ts') })
    })

    expect(result.current).toBe(i18n.t('sequenceEditor.needs.sceneTab'))
  })

  it('reach the scene again once the sequence’s tab shows it', async () => {
    const path = await made({ scene: null })
    useFrontDocument.setState({ id: documentId('levelSequence', path) })
    await ok('levelSequence.link', { path, scene: SCENE })

    await ok('level.addActor', { kind: 'mesh' })

    expect(useLevelStore.getState().level?.actors).toHaveLength(main.actors.length + 1)
  })
})

describe('an actor the sequence carries, in Details', () => {
  it('takes a patch on its template, its place at rest too, one undoable step of the sequence', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', {
      path,
      kind: 'light',
      light: 'point',
    })) as { actorId: string }
    const first = spawnOf(path, actorId)

    await ok('levelSequence.updateSpawn', { path, actorId, patch: { name: 'Key', intensity: 3 } })

    expect(spawnOf(path, actorId)).toMatchObject({ name: 'Key', intensity: 3 })
    expect(held(path).bindings[0]?.name).toBe('Key')
    await ok('levelSequence.undo', { path })
    expect(spawnOf(path, actorId)).toEqual(first)
    // Where it stands where its transform track keys nothing: what a drag with Auto Key off moves.
    await ok('levelSequence.updateSpawn', {
      path,
      actorId,
      patch: { transform: { position: [0, 9, 0] } },
    })
    expect(spawnOf(path, actorId)?.transform).toEqual({
      ...first?.transform,
      position: [0, 9, 0],
    })
    // Never under an actor of the scene, which the sequence does not own.
    expect(
      await errorOf('levelSequence.updateSpawn', { path, actorId, patch: { parentId: crate.id } }),
    ).toMatch(/No actor .* carried by this sequence/)
    expect(
      await errorOf('levelSequence.updateSpawn', { path, actorId: crate.id, patch: { name: 'X' } }),
    ).toContain(`No actor ${crate.id} carried by this sequence`)
    expect(useLevelStore.getState().level).toEqual(main)
  })

  it('is picked, the scene’s selection let go where its tab shows the scene', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    selectActors([crate.id])

    await ok('levelSequence.selectSpawn', { path, actorId })

    expect(sequenceEditorViewOf(path).spawnPicked).toBe(actorId)
    expect(useLevelStore.getState().selection).toEqual([])
    await ok('levelSequence.selectSpawn', { path, actorId: null })
    expect(sequenceEditorViewOf(path).spawnPicked).toBeNull()
    expect(await errorOf('levelSequence.selectSpawn', { path, actorId: crate.id })).toContain(
      'carried by this sequence',
    )
  })

  // Behind a model's tab, the scene is still the one its tab shows: its selection goes too, or it
  // would stand beside the pick once the sequence's tab comes forward.
  it('is picked, the scene’s selection let go behind a model’s tab too', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    selectActors([crate.id])
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Hero'))
    showLevelDocument(modelDocumentKey(MODEL))

    await ok('levelSequence.selectSpawn', { path, actorId })

    expect(sequenceEditorViewOf(path).spawnPicked).toBe(actorId)
    expect(levelDocumentState(SCENE_DOCUMENT)?.selection).toEqual([])
  })

  // A file written by hand may give an actor of the scene the id of one the sequence carries: the
  // one picked is still the sequence's, keyed where its stand-in stands.
  it('is what a key takes when picked, though the scene holds an actor of its id', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const twin = { ...createActor('light', { name: 'Twin' }), id: actorId }
    openLevel(SCENE, { ...main, actors: [...main.actors, twin] })
    const placed = (x: number) => ({
      position: { x, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    })
    // `as`: the members of a view an action reads: the scene's objects and the stand-ins apart.
    setViewportStatus('ready', {
      objectOf: () => placed(9),
      standInOf: () => placed(2),
      onRenderSize: () => () => undefined,
    } as unknown as Viewport)
    await ok('levelSequence.selectSpawn', { path, actorId })

    await ok('levelSequence.addKey', { path, time: 1 })

    const [track] = held(path).bindings[0]?.tracks ?? []
    expect(track?.channels[0]?.keys.map(key => key.value)).toEqual([2])
  })

  // Asked by its id, the scene's twin was taken, where the view and the preview take the carried one.
  it('is what a key asked by its id takes, though the scene holds an actor of that id', async () => {
    await serveEngineSchema()
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const twin = { ...createActor('light', { name: 'Twin' }), id: actorId }
    openLevel(SCENE, { ...main, actors: [...main.actors, twin] })

    await ok('levelSequence.addKey', { path, actorIds: [actorId], property: FOV, values: [40] })

    const tracks = held(path).bindings[0]?.tracks.map(trackKey)
    expect(tracks).toContain('camera.fov')
  })

  // A name both an actor of the scene and one the sequence carries answer to is not guessed: an
  // agent is told both ids, nothing done.
  it('refuses a name the scene and the sequence’s own both answer to, naming both', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', {
      path,
      kind: 'camera',
      name: lens.name,
    })) as { actorId: string }

    const error = await errorOf('levelSequence.bind', { path, actorIds: [lens.name] })

    expect(error).toContain(lens.id)
    expect(error).toContain(actorId)
    expect(held(path).bindings).toHaveLength(1)
  })

  // What only a scene holds — where its player starts, a volume of its own, a joint of its bodies,
  // a group of its actors, a sequence player — is no actor a sequence brings: refused, saying so,
  // nothing made.
  it('refuses what only a scene holds, saying so', async () => {
    const path = await made({ scene: null })

    const kinds = [
      'playerStart',
      'trigger',
      'group',
      'constraint',
      'audioVolume',
      'planarReflection',
      'water',
      'waterExclusion',
      'sequencePlayer',
    ]
    for (const kind of kinds)
      expect(await errorOf('levelSequence.spawn', { path, kind })).toContain(
        `A ${kind} is a scene's own`,
      )

    expect(held(path).bindings).toEqual([])
  })

  // Nor is one of the scene's made the sequence's own: Convert to Spawnable refuses it, saying why.
  it('converts nothing only a scene holds into its own, saying so', async () => {
    const start = createActor('playerStart', { name: 'Start' })
    openLevel(SCENE, { ...main, actors: [...main.actors, start] })
    const path = await made()
    await ok('levelSequence.bind', { path, actorIds: [start.id] })
    const bindingId = held(path).bindings[0]?.id

    expect(await errorOf('levelSequence.spawnable', { path, bindingIds: [bindingId] })).toContain(
      "A playerStart is a scene's own",
    )
    expect(held(path).bindings[0]?.spawn).toBeUndefined()
    expect(levelDocumentState(SCENE_DOCUMENT)?.level?.actors).toContainEqual(start)
  })

  // A sub-sequence's stand-in drawn in the view is its own sequence's to edit: empty space here.
  it('is picked from its view, another sequence’s stand-in being empty space', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    useSequenceEditor.setState({ previewing: path })

    expect(pickSpawnAt('sub-ghost')).toBe(false)
    expect(pickSpawnAt(actorId)).toBe(true)
    await vi.waitFor(() => expect(sequenceEditorViewOf(path).spawnPicked).toBe(actorId))
    useSequenceEditor.setState({ previewing: null })
  })

  // On its stage, picking one of its own is the one way to pick: S and « + » take it.
  it('is what a key and a cut take when picked, none selected', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.selectSpawn', { path, actorId })

    await ok('levelSequence.addKey', { path, time: 1 })
    // `as`: `levelSequence.addCut` answers the camera it put on air, and whether it made it.
    const cut = (await ok('levelSequence.addCut', { path, start: 0 })) as {
      cameraId: string
      spawned: boolean
    }

    const [track] = held(path).bindings[0]?.tracks ?? []
    expect(track?.channels[0]?.keys.map(key => key.time)).toEqual([1_000_000])
    expect(cut).toMatchObject({ cameraId: actorId, spawned: false })
  })

  // Delete takes it out as the Sequence editor's binding row does, with nothing picked on the band; the
  // cuts to it stood aimed at a camera no world would hold.
  it('is deleted with its binding and its cuts when nothing is picked on the band', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.selectSpawn', { path, actorId })
    await ok('levelSequence.addCut', { path, start: 0 })
    // The cut made is picked on the band, which Delete would take first.
    patchSequenceEditorView(path, { selected: [] })

    await ok('levelSequence.deletePicked', { path })

    expect(held(path)).toMatchObject({ bindings: [], cuts: [] })
    expect(sequenceEditorViewOf(path).spawnPicked).toBeNull()
    expect(await errorOf('levelSequence.deletePicked', { path })).toContain('Nothing is picked')
    await ok('levelSequence.undo', { path })
    expect(held(path).cuts.map(cut => cut.cameraId)).toEqual([actorId])
    expect(held(path).bindings).toHaveLength(1)
  })

  // An undo took the cut back and left it picked: Delete's first press took nothing.
  it('is deleted on the first press though an undo left a pick naming nothing', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.selectSpawn', { path, actorId })
    await ok('levelSequence.addCut', { path, start: 0 })
    await ok('levelSequence.undo', { path })
    expect(sequenceEditorViewOf(path).selected).toHaveLength(1)

    await ok('levelSequence.deletePicked', { path })

    expect(held(path).bindings).toEqual([])
  })

  // A pick naming a track gone refused every edit of the keys picked.
  it('edits the keys picked it still holds, one naming a track gone left aside', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1 })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(path, { selected: [keyRef('gone', 0), keyRef(trackId, SECOND)] })

    await ok('levelSequence.editKeys', { path, interpolation: 'linear' })

    const [key] = held(path).bindings[0]?.tracks[0]?.channels[0]?.keys ?? []
    expect(key?.interpolation).toBe('linear')
  })

  // An old pick of a key gone came back onto a key made where it was; the key made was not picked.
  it('picks the keys a key added made, as a cut added is', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(path, { selected: [keyRef(trackId, SECOND)] })

    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 2 })

    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, 2 * SECOND)])
  })

  // A drag of its own with Auto Key on went through the key added, which took the pick: the cut
  // picked left Details, and Delete took the new key.
  it('leaves the pick as it is for Auto Key’s key, an old pick at the head not landing on it', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    // `as`: `levelSequence.addCut` answers the cut it made.
    const { cutId } = (await ok('levelSequence.addCut', { path, start: 0, cameraId: actorId })) as {
      cutId: string
    }
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(path, { selected: [`cut:${cutId}`, keyRef(trackId, 0)], playhead: 0 })

    await ok('levelSequence.addKey', { path, actorIds: [actorId], keepPicks: true })

    expect(sequenceEditorViewOf(path).selected).toEqual([`cut:${cutId}`])
  })

  // Each actor and property asked twice was picked twice; a key of no channel given was picked.
  it('picks each key a key added made once, and none it did not make', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    const twice = { path, actorIds: [actorId, actorId], time: 1 }

    await ok('levelSequence.addKey', { ...twice, properties: ['transform', 'transform'] })
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, SECOND)])
    const nothing = Array.from({ length: 9 }, () => null)
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 2, values: nothing })
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, SECOND)])
  })

  // A key keyed again with the values it holds changed nothing, so was not picked: the pick stayed
  // on a key elsewhere, which a Delete right after removed.
  it('picks a key keyed again with the values it holds', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const values = [1, 2, 3, 0, 0, 0, 1, 1, 1]
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1, values })
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 2, values })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''

    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1, values })

    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, SECOND)])
  })

  // Keyed at the playhead's own time, off the frames: read by the nearest key within half a frame,
  // a time naming no key took another's. Named by the very time levelSequence.get lists, it is
  // picked, edited and removed; a time beside it names nothing, refused.
  it('reads a key off the frames by the very time levelSequence.get lists it', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    patchSequenceEditorView(path, { playhead: 1_010_000 })
    await ok('levelSequence.addKey', { path, actorIds: [actorId] })
    // `as`: `levelSequence.get` lists each track's key times in seconds.
    const listed = (await ok('levelSequence.get', { path })) as {
      bindings: { tracks: { id: string; keys: number[] }[] }[]
    }
    const [track] = listed.bindings[0]?.tracks ?? []
    const trackId = track?.id ?? ''
    const time = track?.keys[0] ?? 0

    expect(
      await errorOf('levelSequence.selectKeys', { path, keys: [{ trackId, time: 1 }] }),
    ).toContain(`on track ${trackId} at 1 s`)
    await ok('levelSequence.selectKeys', { path, keys: [{ trackId, time }] })
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, 1_010_000)])
    await ok('levelSequence.editKeys', { path, keys: [{ trackId, time }], interpolation: 'linear' })
    expect(held(path).bindings[0]?.tracks[0]?.channels[0]?.keys[0]?.interpolation).toBe('linear')
    await ok('levelSequence.removeKeys', { path, keys: [{ trackId, time }] })
    expect(held(path).bindings[0]?.tracks[0]?.channels[0]?.keys).toEqual([])
  })

  // Asked on a channel, a key of another channel of the track at that time was taken for it.
  it('edits a key on the channel asked, refusing one that channel does not hold', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const values = [5, null, null, null, null, null, null, null, null]
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1, values })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    const keys = [{ trackId, time: 1 }]

    expect(
      await errorOf('levelSequence.editKeys', { path, keys, channel: 1, interpolation: 'linear' }),
    ).toContain(`on track ${trackId} channel 1 at 1 s`)
  })

  // Each key named twice, or by two channels at one instant, was picked as many times.
  it('picks each key once, named twice or moved on two channels', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1 })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''

    await ok('levelSequence.selectKeys', { path, keys: [1, 1].map(time => ({ trackId, time })) })
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, SECOND)])
    const keys = [0, 1].map(channel => ({ trackId, time: 1, channel }))
    await ok('levelSequence.moveKeys', { path, keys, by: 1 })
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, 2 * SECOND)])
  })

  // A value past the track's channels keyed nothing, yet its key was picked.
  it('picks no key a key added did not make, values past its channels aside', async () => {
    await serveEngineSchema()
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    patchSequenceEditorView(path, { selected: [] })

    await ok('levelSequence.addKey', {
      path,
      actorIds: [actorId],
      property: FOV,
      time: 1,
      values: [null, 5],
    })

    expect(sequenceEditorViewOf(path).selected).toEqual([])
  })

  // It answered the count asked, a key the sequence does not hold among them, picked all the same.
  it('refuses to pick a key the sequence does not hold, saying which', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1 })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(path, { selected: [] })

    const keys = [
      { trackId, time: 1 },
      { trackId, time: 3 },
    ]
    expect(await errorOf('levelSequence.selectKeys', { path, keys })).toContain(
      `on track ${trackId} at 3 s`,
    )
    expect(sequenceEditorViewOf(path).selected).toEqual([])
  })

  // The edit let go of the moved key before the move picked it again: the Curve Editor, which
  // shows the track of the key picked, went blank between them and came back new.
  it('keeps a key moved picked at every step of its move', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 1 })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(path, { selected: [keyRef(trackId, SECOND)] })
    const seen: number[] = []
    const stop = useSequenceEditor.subscribe(state =>
      seen.push(state.views[path]?.selected.length ?? 0),
    )

    await ok('levelSequence.moveKeys', { path, keys: [{ trackId, time: 1 }], by: 1 })
    stop()

    expect(seen).not.toContain(0)
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, 2 * SECOND)])
  })

  // The step was snapped to the frames while a drag shows the key at the frame it reached: a key
  // off the frames landed about a frame away, and the Curve Editor's pick named no key.
  it('moves a key off the frames by the very step given, onto the frame a drag reached', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    const off = 1_010_000
    patchSequenceEditorView(path, { playhead: off })
    await ok('levelSequence.addKey', { path, actorIds: [actorId] })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    const frame = snapToFrame(2 * SECOND, held(path).fps)

    await ok('levelSequence.moveKeys', {
      path,
      keys: [{ trackId, time: usToSeconds(off) }],
      by: usToSeconds(frame - off),
    })

    const [key] = held(path).bindings[0]?.tracks[0]?.channels[0]?.keys ?? []
    expect(key?.time).toBe(frame)
    expect(sequenceEditorViewOf(path).selected).toEqual([keyRef(trackId, frame)])
  })

  // A move that left every key where it stood answered as one that moved them, the pick written.
  it('refuses a move of keys that leaves them where they are, saying so, with no step', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addKey', { path, actorIds: [actorId], time: 0 })
    const trackId = held(path).bindings[0]?.tracks[0]?.id ?? ''
    const keys = [{ trackId, time: 0 }]
    const before = held(path)
    const steps = sequenceDocuments.entryOf(path)?.history.past.length
    patchSequenceEditorView(path, { selected: [] })

    // No move at all, less than half a frame for keys on the frames, earlier than 0 s.
    for (const by of [0, 0.001, -1])
      expect(await errorOf('levelSequence.moveKeys', { path, keys, by }), String(by)).toContain(
        'leaves them where they are',
      )
    // A key the sequence does not hold is no key moved either.
    expect(
      await errorOf('levelSequence.moveKeys', { path, keys: [{ trackId, time: 3 }], by: 1 }),
    ).toContain(`on track ${trackId} at 3 s`)

    expect(held(path)).toBe(before)
    expect(sequenceDocuments.entryOf(path)?.history.past.length).toBe(steps)
    expect(sequenceEditorViewOf(path).selected).toEqual([])
  })

  // An actor of the scene of its id — an older file's — is the cut's camera too: the cut stays.
  it('leaves the cuts an actor of the scene shown answers to when taken out', async () => {
    const path = await made()
    // `as`: `levelSequence.spawn` answers the actor it made and its binding.
    const { actorId, bindingId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
      bindingId: string
    }
    await ok('levelSequence.addCut', { path, start: 0, cameraId: actorId })
    const twin = { ...createActor('camera', { name: 'Twin' }), id: actorId }
    openLevel(SCENE, { ...main, actors: [...main.actors, twin] })

    await ok('levelSequence.unbind', { path, bindingIds: [bindingId] })

    expect(held(path).cuts.map(cut => cut.cameraId)).toEqual([actorId])
  })

  // A field the patch names is the patch's own: what an object inherits names none.
  it('reads its kept fields by their own names alone', async () => {
    const path = await made({ scene: null })
    // `as`: `levelSequence.spawn` answers the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }

    expect(
      await errorOf('levelSequence.updateSpawn', { path, actorId, patch: { constructor: 1 } }),
    ).not.toContain('is not patched here')
  })
})
