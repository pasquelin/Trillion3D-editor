// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { inNamedGesture } from '@/core/gesture'
import { FILE_READ_ACTIONS } from '@/features/content/fileReadActions'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { frontStepRefusal, HISTORY_STORES } from '@/features/history/historySources'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { setDocumentsApi, showDocumentTab } from '@/features/shell/documents'
import { followAll } from '@/features/shell/frontVerbs'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level, Vec3 } from '@/model/level'
import {
  editLevel,
  jumpLevelHistory,
  openLevel,
  takeLevelEdits,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from './actions'
import { sequenceDocuments } from './sequenceDocuments'

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const crate = createActor('mesh', { name: 'Crate' })
const barrel = createActor('mesh', { name: 'Barrel' })
const scene: Level = { ...emptyLevel('Main'), actors: [crate, barrel] }

const crateAt = () =>
  useLevelStore.getState().level?.actors.find(actor => actor.id === crate.id)?.transform.position
const valueOf = (path: string) => sequenceDocuments.entryOf(path)?.value

/** A sequence of the open scene — or of `scene` —, its tab open in front of the scene's. */
async function sequenceOpen(link: { scene?: null } = {}): Promise<string> {
  // `as`: `levelSequence.create` answers the path it wrote.
  const { path } = (await ok('levelSequence.create', {
    template: 'custom',
    name: 'Intro',
    open: false,
    ...link,
  })) as { path: string }
  await ok('files.open', { path })
  return path
}

const moveCrate = (position: Vec3 = [3, 0, 0]) =>
  ok('level.setTransform', { id: crate.id, position })
const moveBarrel = () => ok('level.setTransform', { id: barrel.id, position: [0, 0, 4] })
const keyCrate = (path: string) => ok('levelSequence.addKey', { path, actorIds: [crate.id] })

/** A level change that puts one actor at `position`, as a store edit takes it. */
const placed =
  (id: string) =>
  (position: Vec3) =>
  (level: Level): Level => ({
    ...level,
    actors: level.actors.map(actor =>
      actor.id === id ? { ...actor, transform: { ...actor.transform, position } } : actor,
    ),
  })
const crateTo = placed(crate.id)
const barrelTo = placed(barrel.id)

beforeAll(() =>
  registerActions([...SEQUENCE_ACTIONS, ...FILE_READ_ACTIONS, ...EDITOR_ACTIONS, ...LEVEL_ACTIONS]),
)

beforeEach(() => {
  for (const path of Object.keys(sequenceDocuments.useEntries.getState().entries))
    sequenceDocuments.forget(path)
  useProjectStore.setState({ fs: memoryFileSystem({ [SCENE]: JSON.stringify(scene) }) })
  openLevel(SCENE, scene)
  documentsCentre([['level', SCENE]])
})

describe('one ⌘Z for a scene and the sequence open with it', () => {
  it('takes back the actor moved after a key, its sequence’s tab in front', async () => {
    const path = await sequenceOpen()
    const unkeyed = valueOf(path)
    await keyCrate(path)
    const keyed = valueOf(path)
    await moveCrate()

    // What ⌘Z runs in the sequence's tab.
    expect(await ok('levelSequence.undo', {})).toMatchObject({ undone: true, history: 'scene' })
    expect(crateAt()).toEqual(crate.transform.position)
    expect(valueOf(path)).toBe(keyed)

    expect(await ok('levelSequence.undo', {})).toMatchObject({ undone: true, history: path })
    expect(valueOf(path)).toEqual(unkeyed)
  })

  it('takes back the key set after a move, the scene’s tab in front, and gives it back', async () => {
    const path = await sequenceOpen()
    const unkeyed = valueOf(path)
    await moveCrate()
    await keyCrate(path)
    const keyed = valueOf(path)
    showDocumentTab('level')

    // What ⌘Z and ⇧⌘Z run in the scene's tab.
    expect(await ok('level.undo', {})).toMatchObject({ undone: true, history: path })
    expect(valueOf(path)).toEqual(unkeyed)
    expect(crateAt()).toEqual([3, 0, 0])

    expect(await ok('level.redo', {})).toMatchObject({ redone: true, history: path })
    expect(valueOf(path)).toEqual(keyed)
  })

  // One history offers no redo once an edit is made: neither side's undone step comes back.
  it('ends the redo of a key once the scene is edited, and of a move once a key is set', async () => {
    const path = await sequenceOpen()
    await keyCrate(path)
    await ok('level.undo', {})
    await moveCrate()
    expect(await ok('level.redo', {})).toMatchObject({ redone: false })
    expect(frontStepRefusal('redo')).not.toBeNull()

    await ok('level.undo', {})
    await keyCrate(path)
    expect(await ok('level.redo', {})).toMatchObject({ redone: false })
    expect(crateAt()).toEqual(crate.transform.position)
    expect(frontStepRefusal('redo')).not.toBeNull()
  })

  it('gives back what a jump took back in the order it went, after the key undone before', async () => {
    const path = await sequenceOpen()
    await moveCrate()
    await moveBarrel()
    await keyCrate(path)
    await ok('levelSequence.undo', {})
    // The Undo History's jump to before both moves: the barrel's taken back, then the crate's.
    jumpLevelHistory(0)

    expect(await ok('level.redo', {})).toMatchObject({ history: 'scene' })
    expect(crateAt()).toEqual([3, 0, 0])
    expect(await ok('level.redo', {})).toMatchObject({ history: 'scene' })
    expect(await ok('level.redo', {})).toMatchObject({ history: path })
  })

  // Merged, the two moves were one step stamped last: ⌘Z took both back before the key.
  it('keeps apart two moves of one actor with a key set between them', async () => {
    const path = await sequenceOpen()
    await moveCrate([3, 0, 0])
    await keyCrate(path)
    await moveCrate([5, 0, 0])

    expect(await ok('level.undo', {})).toMatchObject({ history: 'scene' })
    expect(crateAt()).toEqual([3, 0, 0])
    expect(await ok('level.undo', {})).toMatchObject({ history: path })
  })

  // Auto Key writes its keys in the drag's named gesture while the scene's own part of each
  // pointer move steps outside any gesture: that step beside must not end the keys' gesture.
  it('keeps a gizmo drag keyed by Auto Key one sequence step while it moves the scene too', async () => {
    const path = await sequenceOpen()
    const steps = () => sequenceDocuments.entryOf(path)?.history.past.length ?? -1
    const before = steps()
    takeLevelEdits((id, _before, after) => {
      const value = valueOf(path)
      if (value)
        inNamedGesture(id, () => sequenceDocuments.change(path, { ...value, end: value.end + 1 }))
      return after
    })
    const scenePast = () => useLevelStore.getState().history.past.length
    const sceneBefore = scenePast()
    try {
      for (const x of [1, 2, 3]) editLevel('move:barrel:1', barrelTo([x, 0, 0]))
    } finally {
      takeLevelEdits(null)
    }
    expect(steps() - before).toBe(1)
    expect(scenePast() - sceneBefore).toBe(1)
  })

  // A command id is named again by an agent's next edit of that actor: a scene step between two
  // of them must keep their keys two steps, as it keeps two moves of one actor apart.
  it('keeps two keys of one id apart when a scene step comes between them', async () => {
    const path = await sequenceOpen()
    const steps = () => sequenceDocuments.entryOf(path)?.history.past.length ?? -1
    const before = steps()
    // Keys what moves the crate, as Auto Key keys a bound actor, and nothing else.
    takeLevelEdits((id, _before, after) => {
      const value = valueOf(path)
      if (value && id === 'transform:crate')
        inNamedGesture(id, () => sequenceDocuments.change(path, { ...value, end: value.end + 1 }))
      return after
    })
    try {
      editLevel('transform:crate', crateTo([1, 0, 0]))
      editLevel('transform:barrel', barrelTo([0, 0, 2]))
      editLevel('transform:crate', crateTo([2, 0, 0]))
    } finally {
      takeLevelEdits(null)
    }
    expect(steps() - before).toBe(2)
  })

  // Its tab on its own stage shows nothing of the scene: ⌘Z there never takes a scene step back.
  it('steps a sequence whose tab shows its own stage alone, the scene’s steps aside', async () => {
    const path = await sequenceOpen({ scene: null })
    await ok('levelSequence.settings', { path, fps: 30 })
    await moveCrate()

    expect(await ok('levelSequence.undo', {})).toMatchObject({ undone: true })
    expect(valueOf(path)?.fps).toBe(25)
    expect(crateAt()).toEqual([3, 0, 0])
    expect(await ok('level.undo', {})).toMatchObject({ undone: true })
    expect(crateAt()).toEqual(crate.transform.position)
  })

  it('is followed by the Edit menu as the sequence shown changes', async () => {
    await sequenceOpen()
    const heard = vi.fn()
    const stop = followAll(HISTORY_STORES, heard)

    // A centre laid afresh shows no sequence: the scene's ⌘Z steps alone again.
    setDocumentsApi(null)

    expect(heard).toHaveBeenCalled()
    stop()
  })

  // Annuler greyed on the scene's own history would leave the sequence's step out of reach.
  it('offers Annuler in the scene’s tab while only the sequence has a step', async () => {
    const path = await sequenceOpen()
    await keyCrate(path)
    showDocumentTab('level')

    expect(useLevelStore.getState().history.past).toHaveLength(0)
    expect(frontStepRefusal('undo')).toBeNull()
  })
})
