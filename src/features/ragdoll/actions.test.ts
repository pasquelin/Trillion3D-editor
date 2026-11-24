// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { inEditGesture, newEditGesture } from '@/core/gesture'
import { addActors, replaceActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { RAGDOLL_ACTIONS } from './actions'

let id = ''
let other = ''

const run = async (input: unknown) => {
  const result = await runAction('model.setRagdoll', input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const model = (which = id): ActorOf<'model'> => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === which)
  if (actor?.kind !== 'model') throw new Error('the model actor is in the level')
  return actor
}

beforeAll(() => registerActions(RAGDOLL_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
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
