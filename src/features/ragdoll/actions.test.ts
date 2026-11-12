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
