// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { inEditGesture, newEditGesture } from '@/core/gesture'
import { addActors, replaceActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { Actor, type ActorOf } from '@/model/level'
import { ragdollAssetFile } from '@/model/ragdollAsset'
import { useViewportClips } from '@/features/animation/viewportClips'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { ragdollPart as part, setRagdoll as run } from '@/testing/ragdoll-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { RAGDOLL_ACTIONS } from './actions'

let id = ''
let other = ''

const model = (which = id): ActorOf<'model'> => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === which)
  if (actor?.kind !== 'model') throw new Error('the model actor is in the level')
  return actor
}

beforeAll(() => registerActions(RAGDOLL_ACTIONS))

/** The Hero's ragdoll asset: a pelvis at its root, on bone 0, and a thigh on a bone named. */
const ASSET = 'Models/Hero.physics.json'
const FILE = ragdollAssetFile('Models/Hero/manifest.json', [
  part(0, -1, 'pelvis'),
  { ...part(3, 0, 'thigh'), boneName: 'thigh_l' },
])

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem({ [ASSET]: JSON.stringify(FILE) }) })
  useViewportClips.setState({ byActor: {}, rigged: {} })
  const hero = { ...createActor('model', { name: 'Hero' }), source: 'Models/Hero/manifest.json' }
  const guard = { ...createActor('model', { name: 'Guard' }), source: 'Models/Hero/manifest.json' }
  id = hero.id
  other = guard.id
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [hero, guard]))
  // The engine's schema, as the editor fetches it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe("a model actor's ragdoll", () => {
  it('turns on at its defaults, then takes the controls the engine names', async () => {
    expect(await run({ id, on: true })).toEqual({})
    expect(await run({ id, values: { mode: 'active', strength: 2 } })).toEqual({
      mode: 'active',
      strength: 2,
    })
  })

  it('is one undo step', async () => {
    await run({ id, values: { mode: 'limp' } })
    undoLevel()
    expect(model().ragdoll).toBeUndefined()
  })

  it('takes a control back to its default with null, and turns off whole', async () => {
    await run({ id, values: { mode: 'limp', hold: 0.5 } })
    expect(await run({ id, values: { hold: null } })).toEqual({ mode: 'limp' })
    expect(await run({ id, on: false })).toBeNull()
    expect(model().ragdoll).toBeUndefined()
  })

  it('refuses a control the engine does not have, or a value out of its bounds', async () => {
    await expect(run({ id, values: { stiffness: 1 } })).rejects.toThrow(/no ragdoll control/)
    await expect(run({ id, values: { mode: 'floppy' } })).rejects.toThrow(/mode/)
    await expect(run({ id, values: { hold: 3 } })).rejects.toThrow(/hold/)
    expect(model().ragdoll).toBeUndefined()
  })

  it('takes its reflexes apart from its controls, each checked against the engine', async () => {
    expect(await run({ id, reflexes: { getUp: 0, balance: 0.5 } })).toEqual({
      reflexes: { getUp: 0, balance: 0.5 },
    })
    expect(await run({ id, reflexes: { getUp: null } })).toEqual({ reflexes: { balance: 0.5 } })
    await expect(run({ id, reflexes: { balance: 2 } })).rejects.toThrow(/balance/)
    await expect(run({ id, reflexes: { dance: 1 } })).rejects.toThrow(/no reflex/)
  })

  it('takes its damping and its tuning group by group, each value back to its default by null', async () => {
    const tuning = { body: { reaction: 0.5 }, fall: { land: 0.6 } }
    expect(await run({ id, damping: { tumble: 2 }, tuning })).toEqual({
      damping: { tumble: 2 },
      tuning,
    })
    // A value null back to its default, a group null back whole: an empty group is not kept.
    expect(await run({ id, tuning: { body: { reaction: null }, fall: null } })).toEqual({
      damping: { tumble: 2 },
    })
    expect(await run({ id, damping: null })).toEqual({})
  })

  it('refuses a tuning value past its bounds, or a group or a value the engine lacks', async () => {
    await expect(run({ id, tuning: { body: { reaction: 3 } } })).rejects.toThrow(
      /body reaction must be at most 2/,
    )
    await expect(run({ id, tuning: { dance: { step: 1 } } })).rejects.toThrow(
      /dance is no tuning group/,
    )
    await expect(run({ id, tuning: { body: { wobble: 1 } } })).rejects.toThrow(
      /body wobble is not one of its fields/,
    )
    await expect(run({ id, damping: { tumble: -1 } })).rejects.toThrow(/tumble must be at least 0/)
    await expect(run({ id, damping: { spin: 1 } })).rejects.toThrow(/no damping value/)
    expect(model().ragdoll).toBeUndefined()
  })

  it('takes whole families back to their defaults on every model edited together', async () => {
    await run({ ids: [id, other], reflexes: { getUp: 0 }, tuning: { body: { reaction: 0.5 } } })
    await run({ ids: [id, other], reflexes: null, tuning: null })
    expect(model().ragdoll).toEqual({})
    expect(model(other).ragdoll).toEqual({})
  })

  // A reset sent to a model with none, alone or edited beside one that has one, turned it on.
  it('turns on no model for a value taken back to its default', async () => {
    await run({ id, tuning: { body: { reaction: 0.5 } } })
    await run({ ids: [other, id], tuning: { body: { reaction: null } } })
    await run({ ids: [other, id], tuning: { body: null } })
    await run({ id: other, reflexes: { balance: null }, damping: { tumble: null } })
    await run({ id: other, values: { mode: null } })
    expect(model(other).ragdoll).toBeUndefined()
    expect(model().ragdoll).toEqual({})
  })

  it('sets several models at once', async () => {
    await run({ ids: [id, other], values: { mode: 'active' } })
    expect(model().ragdoll).toEqual({ mode: 'active' })
    expect(model(other).ragdoll).toEqual({ mode: 'active' })
  })

  it('keeps an edit landing while the schema is read, each gesture its own undo step', async () => {
    await run({ id, values: { strength: 1 } })
    await inEditGesture(newEditGesture(), () => run({ id, values: { strength: 2 } }))
    const pending = inEditGesture(newEditGesture(), () => run({ id, values: { strength: 3 } }))
    editLevel('rename', level => replaceActor(level, { ...model(), name: 'Renamed' }))
    await pending
    expect(model()).toMatchObject({ name: 'Renamed', ragdoll: { strength: 3 } })
    undoLevel()
    expect(model()).toMatchObject({ name: 'Renamed', ragdoll: { strength: 2 } })
  })
})

describe("a model actor's ragdoll, part by part and when it gets up", () => {
  it("keeps a part's controls under its bone, a pose whole, each back to its default alone", async () => {
    expect(await run({ id, parts: { thigh_l: { blend: 0.5 } } })).toEqual({
      parts: { thigh_l: { blend: 0.5 } },
    })
    await run({ id, parts: null })
    expect(await run({ id, parts: { 3: { strength: 0.5, pose: { plane: 0.2 } } } })).toEqual({
      parts: { 3: { strength: 0.5, pose: { plane: 0.2 } } },
    })
    expect(await run({ id, parts: { 3: { strength: null } } })).toEqual({
      parts: { 3: { pose: { plane: 0.2 } } },
    })
    // A pose emptied of its turns holds none: back to the engine's, and the part with it.
    expect(await run({ id, parts: { 3: { pose: {} } } })).toEqual({})
  })

  it('refuses a part control the engine lacks, one past its bounds, or a part with no name', async () => {
    await expect(run({ id, parts: { 3: { stiffness: 1 } } })).rejects.toThrow(/no part control/)
    await expect(run({ id, parts: { 3: { strength: 5 } } })).rejects.toThrow(
      /strength must be at most 4/,
    )
    await expect(run({ id, parts: { '': { strength: 1 } } })).rejects.toThrow()
    expect(model().ragdoll).toBeUndefined()
  })

  it('keeps the clips it gets up by, side by side, refuses a side the engine lacks', async () => {
    const getUpClips = { faceUp: 'Animations/GetUp.glb', faceDown: 'Animations/Crawl.glb' }
    expect(await run({ id, getUpClips })).toEqual({ getUpClips })
    expect(await run({ id, getUpClips: { faceDown: null } })).toEqual({
      getUpClips: { faceUp: 'Animations/GetUp.glb' },
    })
    await expect(run({ id, getUpClips: { sideways: 'Animations/Roll.glb' } })).rejects.toThrow(
      /sideways is no get-up clip side/,
    )
    expect(await run({ id, getUpClips: null })).toEqual({})
  })

  it('sets parts and clips on every model edited together, in one undo step', async () => {
    await run({
      ids: [id, other],
      parts: { 3: { blend: 0.25 } },
      getUpClips: { faceUp: 'Animations/GetUp.glb' },
    })
    const set = { parts: { 3: { blend: 0.25 } }, getUpClips: { faceUp: 'Animations/GetUp.glb' } }
    expect(model().ragdoll).toEqual(set)
    expect(model(other).ragdoll).toEqual(set)
    undoLevel()
    expect(model().ragdoll).toBeUndefined()
    expect(model(other).ragdoll).toBeUndefined()
  })

  it('keeps them in the level as it is saved and read again', async () => {
    await run({ id, parts: { 3: { collision: { profile: 'ghost' } } } })
    await run({ id, getUpClips: { faceDown: 'Animations/Crawl.glb' } })
    const saved = JSON.parse(JSON.stringify(model()))
    expect(Actor.parse(saved)).toMatchObject({
      ragdoll: {
        parts: { 3: { collision: { profile: 'ghost' } } },
        getUpClips: { faceDown: 'Animations/Crawl.glb' },
      },
    })
  })
})

describe("a model actor's ragdoll against the body it is made of", () => {
  // Any key was kept without a word: settings under the rank of a bone its asset names, counted in
  // Details, acted on no part.
  it('says a part key no part of its asset bears, and keeps it', async () => {
    const parts = { 3: { strength: 0.5 }, thigh_l: { blend: 0.5 } }
    expect(await run({ id, asset: ASSET, parts })).toEqual({
      parts,
      warnings: [expect.stringMatching(/^parts\.3 names no part/)],
    })
    // Its body not known yet, nothing is said.
    expect(await run({ id: other, parts })).toEqual({ parts })
  })

  // A clip its model does not ship was kept without a word: that side got up by its muscles.
  it('says a clip its model does not ship once its clips are known, and keeps it', async () => {
    expect(await run({ id, getUpClips: { faceDown: 'Crawl' } })).toEqual({
      getUpClips: { faceDown: 'Crawl' },
    })
    useViewportClips.setState({ byActor: { [id]: [{ name: 'GetUp', duration: 2 }] } })
    expect(await run({ id, getUpClips: { faceUp: 'GetUp' } })).toEqual({
      getUpClips: { faceDown: 'Crawl', faceUp: 'GetUp' },
      warnings: [expect.stringMatching(/^getUpClips\.faceDown: .* Crawl/)],
    })
  })

  // A pose given the root part was kept, and the engine refused it in play: no joint holds it.
  it('refuses a pose of the root part of its body, once its parts are known', async () => {
    const posed = (key: string) => ({
      id,
      asset: ASSET,
      parts: { [key]: { pose: { plane: 0.2 } } },
    })
    await expect(run(posed('0'))).rejects.toThrow(/0 is the root part/)
    expect(model().ragdoll).toBeUndefined()
    expect(await run(posed('thigh_l'))).toEqual({ parts: { thigh_l: { pose: { plane: 0.2 } } } })
  })

  // A turn null given the root part passed, and the scene kept a pose of it, refused in play.
  it('refuses a pose of the root part whose turns are null', async () => {
    const posed = { id, asset: ASSET, parts: { 0: { pose: { twist: null } } } }
    await expect(run(posed)).rejects.toThrow(/0 is the root part/)
    expect(model().ragdoll).toBeUndefined()
  })

  // A pose of the root written before its body was known could not be taken back once it was:
  // whatever was given of it, a turn less or none, was refused. Kept, it was said nowhere.
  it('takes back, turn by turn, a pose of the root part written before its body was known', async () => {
    const posed = (pose: Record<string, number>) => ({ id, asset: ASSET, parts: { 0: { pose } } })
    // Its body not known yet, nothing refuses it.
    await run({ id, parts: { 0: { pose: { plane: 0.2, twist: 0.1 } } } })
    // Said while it stays, as nothing of it acts.
    expect(await run(posed({ plane: 0.2 }))).toEqual({
      parts: { 0: { pose: { plane: 0.2 } } },
      warnings: [expect.stringMatching(/^parts\.0\.pose: the root part takes no pose/)],
    })
    await expect(run(posed({ plane: 0.3 }))).rejects.toThrow(/0 is the root part/)
    expect(await run(posed({}))).toEqual({})
  })

  // A library clip was copied into the project before an asset of another skeleton was refused: a
  // file made for an edit that never was.
  it('copies no clip of the library for a change it refuses', async () => {
    const guard = 'Models/Guard.physics.json'
    const file = ragdollAssetFile('Models/Guard/manifest.json', [part(0, -1, 'pelvis')])
    const fs = memoryFileSystem({ [guard]: JSON.stringify(file) })
    useProjectStore.setState({ project: parsedProject(), fs })
    // The library holds a clip, Walk, which a change would copy into the project.
    const served = async (url: string) =>
      new Response(url.includes('animations/files.json') ? '["Walk"]' : schemaText)
    vi.stubGlobal('fetch', vi.fn(served))
    await expect(run({ id, asset: guard, getUpClips: { faceUp: 'Walk' } })).rejects.toThrow(
      /another skeleton/,
    )
    expect(await fs.stat('Animations/Walk.glb')).toBeNull()
  })

  // Parts were set by the name of a bone, and no action read which names a model has.
  it('lists the parts of the asset it is made of, each with its key, and the keys of none', async () => {
    await run({ id, asset: ASSET, parts: { thigh_l: { blend: 0.5 }, 9: { blend: 0 } } })
    expect(await ok('model.ragdollParts', { id })).toEqual({
      asset: ASSET,
      parts: [
        { key: '0', bone: 0, boneName: null, role: 'pelvis', side: 0, parent: -1 },
        { key: 'thigh_l', bone: 3, boneName: 'thigh_l', role: 'thigh', side: 0, parent: 0 },
      ],
      orphans: ['9'],
    })
    // A compiled ragdoll is known once the view has loaded its model.
    expect(await ok('model.ragdollParts', { id: other })).toEqual({
      asset: null,
      parts: null,
      orphans: null,
    })
  })
})
