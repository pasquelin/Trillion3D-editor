// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence, type Sequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { SEQUENCE_ACTIONS } from './actions'

/** A track as `levelSequence.get` answers it. */
type TrackRead = {
  id: string
  property: string
  target?: string
  field?: string
  type?: string
  keys: number[]
  skipped?: string
}
type BindingRead = { actorId: string; tracks: TrackRead[] }
/** A field as `levelSequence.fields` answers it. */
type FieldRead = { target: string; field: string; type: string; value: (number | null)[] }

const lamp = { ...createActor('light', { name: 'Lamp' }), intensity: 3 }
const box = createActor('mesh', { name: 'Box' })

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const refused = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (result.ok) throw new Error(`${name} took it`)
  return result.error
}

async function sequence(): Promise<string> {
  // `as`: `levelSequence.create` answers the path it wrote.
  const made = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
    path: string
  }
  return made.path
}

async function tracksOf(path: string, actorId: string): Promise<TrackRead[]> {
  // `as`: the summary `levelSequence.get` answers, read for the tracks these tests check.
  const read = (await ok('levelSequence.get', { path })) as { bindings: BindingRead[] }
  return read.bindings.find(binding => binding.actorId === actorId)?.tracks ?? []
}

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [lamp, box]))
  // The engine's schema, as the editor fetches it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('a field track, by action', () => {
  it('adds a track keying one engine setting of the actor, with its type, one per field', async () => {
    const path = await sequence()
    const field = { path, actorId: lamp.id, target: 'light', field: 'intensity' }
    await ok('levelSequence.addTrack', field)
    await ok('levelSequence.addTrack', field)
    expect(await tracksOf(path, lamp.id)).toEqual([
      expect.objectContaining({
        property: 'field',
        target: 'light',
        field: 'intensity',
        type: 'number',
        keys: [],
      }),
    ])
  })

  it('refuses a field the actor has not, and a track named twice over', async () => {
    const path = await sequence()
    const add = (input: object) => refused('levelSequence.addTrack', { path, ...input })
    expect(await add({ actorId: lamp.id, target: 'material', field: 'color' })).toMatch(
      /has no material/,
    )
    expect(await add({ actorId: lamp.id, target: 'light', field: 'lightingChannels' })).toMatch(
      /levelSequence\.fields/,
    )
    expect(
      await add({ actorId: lamp.id, property: 'visible', target: 'light', field: 'intensity' }),
    ).toMatch(/one track at a time/)
    expect(await add({ actorId: lamp.id, target: 'light' })).toMatch(/both its target/)
  })

  it('keys a field from the actor, or from values the field takes', async () => {
    const path = await sequence()
    const intensity = { target: 'light', field: 'intensity' }
    await ok('levelSequence.addKey', { path, actorIds: [lamp.id], property: intensity, time: 0 })
    await ok('levelSequence.addKey', {
      path,
      actorIds: [lamp.id],
      property: intensity,
      time: 1,
      values: [8],
    })
    // `as`: the frame `levelSequence.evaluate` answers, read for one binding's values.
    const at = async (time: number) =>
      (
        (await ok('levelSequence.evaluate', { path, time })) as {
          bindings: { values: Record<string, (number | null)[]> }[]
        }
      ).bindings[0]?.values['light.intensity']
    expect(await at(0)).toEqual([3])
    expect(await at(1)).toEqual([8])
    const share = { target: 'light', field: 'diffuseShare' }
    const key = (values: number[]) =>
      refused('levelSequence.addKey', { path, actorIds: [lamp.id], property: share, values })
    expect(await key([2])).toMatch(/1 at most/)
    const shadow = { target: 'light', field: 'castShadow' }
    expect(
      await refused('levelSequence.addKey', {
        path,
        actorIds: [lamp.id],
        property: shadow,
        values: [0.5],
      }),
    ).toMatch(/0 or 1/)
  })

  // With no working scene its tab shows a stage of its own, where it acts on what it carries alone.
  // The reference Sequencer's Enum track: a key holds one option, by its name over MCP.
  it('keys an option of an enum field by its name, and refuses one its list lacks', async () => {
    const path = await sequence()
    const mobility = { target: 'light', field: 'mobility' }
    const key = (time: number, values: unknown[]) =>
      ok('levelSequence.addKey', { path, actorIds: [lamp.id], property: mobility, time, values })
    await key(0, ['static'])
    await key(1, [2])
    const track = (await tracksOf(path, lamp.id)).find(one => one.field === 'mobility')
    expect(track).toMatchObject({ type: 'enum', keys: [0, 1] })
    // `as`: the summary `levelSequence.get` answers, read for the options the track was made with.
    const { sequence: held } = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    const made = held.bindings[0]?.tracks[0]
    expect(made?.property === 'field' && made.options).toEqual(['static', 'stationary', 'movable'])
    expect(made?.channels[0]?.keys.map(one => [one.value, one.interpolation])).toEqual([
      [0, 'constant'],
      [2, 'constant'],
    ])
    const refuse = (values: unknown[]) =>
      refused('levelSequence.addKey', { path, actorIds: [lamp.id], property: mobility, values })
    expect(await refuse(['flying'])).toMatch(/one of static, stationary, movable/)
    expect(await refuse([3])).toMatch(/one of static/)
    expect(await refuse([0.5])).toMatch(/one of static/)
    // A number field takes no name.
    const intensity = { target: 'light', field: 'intensity' }
    expect(
      await refused('levelSequence.addKey', {
        path,
        actorIds: [lamp.id],
        property: intensity,
        values: ['bright'],
      }),
    ).toMatch(/takes numbers/)
  })

  it('keys a field of an actor the sequence carries, on its own stage', async () => {
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', {
      template: 'custom',
      open: false,
      scene: null,
    })) as { path: string }
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', {
      path,
      kind: 'light',
      name: 'Glow',
      patch: { intensity: 2 },
    })) as { actorId: string }
    const intensity = { target: 'light', field: 'intensity' }

    await ok('levelSequence.addKey', { path, actorIds: [actorId], property: intensity, time: 0 })
    const key = { path, actorIds: [actorId], property: intensity, time: 1, values: [6] }
    await ok('levelSequence.addKey', key)

    const field = (await tracksOf(path, actorId)).find(track => track.property === 'field')
    expect(field).toMatchObject({ target: 'light', field: 'intensity', keys: [0, 1] })
    expect(field?.skipped).toBeUndefined()
    // `as`: the answer of `levelSequence.fields`, read for the field these tests check.
    const read = (await ok('levelSequence.fields', { path, actorIds: [actorId] })) as {
      actors: { fields: FieldRead[] }[]
    }
    const listed = read.actors[0]?.fields.find(one => one.field === 'intensity')
    expect(listed?.value).toEqual([2])
    // The scene's lamp is none of the stage's.
    const scene = { path, actorIds: [lamp.id], property: intensity }
    expect(await refused('levelSequence.addKey', scene)).toMatch(/carried by this sequence/)
  })

  it('lists an actor’s keyable fields, each with what the actor holds now', async () => {
    const path = await sequence()
    // `as`: the answer of `levelSequence.fields`, read for the fields these tests check.
    const read = (await ok('levelSequence.fields', { path, actorIds: [lamp.id] })) as {
      actors: { actorId: string; fields: FieldRead[] }[]
    }
    const fields = read.actors[0]?.fields ?? []
    expect(fields.find(one => one.field === 'intensity')).toMatchObject({
      target: 'light',
      type: 'number',
      value: [3],
    })
    expect(fields.find(one => one.field === 'castShadow')?.type).toBe('bool')
    expect(fields.some(one => one.field === 'visible')).toBe(false)
  })

  it('says which field track plays nothing, and why, in get and evaluate', async () => {
    const path = await sequence()
    const gone: Sequence = {
      ...emptySequence('custom', null),
      bindings: [
        {
          id: 'lamp',
          actorId: lamp.id,
          name: lamp.name,
          tracks: [
            {
              id: 'gone',
              property: 'field',
              target: 'light',
              field: 'wattage',
              type: 'number',
              channels: [{ keys: [] }],
            },
          ],
        },
      ],
    }
    // `as`: `levelSequence.get` answers the level id the sequence animates.
    const { sequence: held } = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    await ok('levelSequence.set', { path, sequence: { ...gone, levelId: held.levelId } })
    expect((await tracksOf(path, lamp.id))[0]?.skipped).toMatch(/no keyable field wattage/)
    // `as`: the frame `levelSequence.evaluate` answers, read for the skipped tracks.
    const frame = (await ok('levelSequence.evaluate', { path, time: 0 })) as {
      bindings: { skipped?: Record<string, string> }[]
    }
    expect(frame.bindings[0]?.skipped?.['light.wattage']).toMatch(/no keyable field wattage/)
  })
})
