import '@/testing/engine-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { EngineSchema } from '@/engine/engineSchema'
import { emptyLevel, meshActor } from '@/model/factory'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaJson from '../../../public/engine/schema.json'
import { ENGINE_ACTIONS } from './actions'

/**
 * A vehicle's field whose null is the engine's « none » (`none`: an open differential, no traction
 * limit): set whole, the null is kept as that none, through the edits of other fields; an edit's
 * null takes it back to its kind's default, as it does any field.
 */

// The generated file, read as the editor fetches it.
const schema = schemaJson as unknown as EngineSchema

const vehicleOf = () =>
  useLevelStore.getState().level?.actors.find(one => one.id === 'car')?.engine?.vehicle

const write = (input: Record<string, unknown>) =>
  runAction('engine.setActorFields', { id: 'car', target: 'vehicle', ...input })

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schemaJson)))
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [
      {
        ...meshActor('box', 'car'),
        id: 'car',
        physics: 'dynamic',
        engine: { vehicle: { kind: 'car', wheels: [] } },
      },
    ],
  })
})

describe('a vehicle’s field whose null is the engine’s none', () => {
  it('is marked none where its default is another value, an item’s field too', () => {
    const fields = schema.objects.vehicle
    for (const name of ['limitedSlip', 'centreLimitedSlip', 'tractionLimit', 'antiLock'])
      expect(fields[name]?.none, name).toBe(true)
    expect(fields.differentials?.items?.properties?.limitedSlip?.none).toBe(true)
    expect(fields.suspensionStiffness?.none).toBeUndefined()
    expect(schema.objects.material.density?.none).toBeUndefined()
  })

  it('keeps a null set whole as that none, through another field’s edit', async () => {
    expect((await write({ values: { limitedSlip: null } })).ok).toBe(true)
    expect(vehicleOf()).toMatchObject({ limitedSlip: null })

    await write({ patch: { antiLock: 0.1 } })
    expect(vehicleOf()).toMatchObject({ limitedSlip: null, antiLock: 0.1 })
    undoLevel()
    undoLevel()
    expect(vehicleOf()).not.toHaveProperty('limitedSlip')
  })

  it('takes it back to its default by an edit’s null', async () => {
    await write({ values: { tractionLimit: null } })
    await write({ patch: { tractionLimit: null } })

    expect(vehicleOf()).not.toHaveProperty('tractionLimit')
  })

  it('takes a null of a field with no none as its reset, set whole or not', async () => {
    await write({ values: { antiRoll: 0.5 } })
    await write({ values: { antiRoll: null } })

    expect(vehicleOf()).not.toHaveProperty('antiRoll')
  })
})
