// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { addActors } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence, type Sequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, useSequenceEditor } from '@/stores/sequenceEditor'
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
const cam = { ...createActor('camera', { name: 'Cam' }), id: 'cam' }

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
  openLevel('Scenes/Main.scene.json', addActors(emptyLevel('Main'), [lamp, box, cam]))
  // The engine's schema, as the editor fetches it.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  useSequenceEditor.setState({ previewing: null })
})

describe("a spawnable's Spawned track, by action", () => {
  it('keys a spawnable alone, which stands in the world while its key is 1', async () => {
    const path = await sequence()
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'light' })) as {
      actorId: string
    }
    const scene = { path, actorId: box.id, property: 'spawned' }
    expect(await refused('levelSequence.addTrack', scene)).toMatch(/spawnable alone/)
    const key = { path, actorIds: [actorId], property: 'spawned' }
    await ok('levelSequence.addKey', { ...key, time: 0, values: [0] })
    await ok('levelSequence.addKey', { ...key, time: 1, values: [1] })

    // `as`: the answers of `levelSequence.evaluate` and `get`, read for what these tests check.
    const at = async (time: number) =>
      ((await ok('levelSequence.evaluate', { path, time })) as { spawned: object }).spawned
    expect(await at(0.5)).toEqual({ [actorId]: false })
    expect(await at(1.5)).toEqual({ [actorId]: true })
    const read = (await ok('levelSequence.get', { path })) as { bindings: BindingRead[] }
    expect(read.bindings.find(binding => binding.actorId === actorId)).toMatchObject({
      spawnable: true,
      spawned: false,
    })
  })

  // As the game plays it: a cut on a camera out of the world shows the game's view meanwhile.
  it('says no cut is on air while the camera cut to is out of the world', async () => {
    const path = await sequence()
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'camera' })) as {
      actorId: string
    }
    await ok('levelSequence.addCut', { path, cameraId: actorId, time: 0 })
    const key = { path, actorIds: [actorId], property: 'spawned' }
    await ok('levelSequence.addKey', { ...key, time: 0, values: [0] })
    await ok('levelSequence.addKey', { ...key, time: 1, values: [1] })

    // `as`: the answer of `levelSequence.evaluate`, read for its cut.
    const cut = async (time: number) =>
      ((await ok('levelSequence.evaluate', { path, time })) as { cut: { cameraId: string } | null })
        .cut
    expect(await cut(0.5)).toBeNull()
    expect((await cut(1.5))?.cameraId).toBe(actorId)
  })
})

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
    expect(await add({ actorId: lamp.id, target: 'light', field: 'lightGroups' })).toMatch(
      /levelSequence\.fields/,
    )
    expect(
      await add({ actorId: lamp.id, property: 'visible', target: 'light', field: 'intensity' }),
    ).toMatch(/one track at a time/)
    expect(await add({ actorId: lamp.id, target: 'light' })).toMatch(/both its target/)
  })

  it('keys a field named by the name the engine gave up under the one it took', async () => {
    const path = await sequence()
    const old = { target: 'light', field: 'renderCustomDepth' }
    await ok('levelSequence.addKey', { path, actorIds: [lamp.id], property: old, values: [1] })
    const fields = (await tracksOf(path, lamp.id)).map(track => track.field)
    expect(fields).toEqual(['renderMarkedDepth'])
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
    expect(await key([2])).toMatch(/light\.diffuseShare must be at most 1, not 2/)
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
  // The reference Sequence editor's Enum track: a key holds one option, by its name over MCP.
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
    expect(await refuse([3])).toMatch(/rank, 0 to 2 \(static, stationary, movable\), not 3/)
    expect(await refuse([0.5])).toMatch(/not 0\.5/)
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

  // A key holds its option by its rank in the track's own list: a rank past it names none.
  it('refuses an enum key set to a rank its options lack', async () => {
    const path = await sequence()
    const mobility = { target: 'light', field: 'mobility' }
    const key = { path, actorIds: [lamp.id], property: mobility, time: 0, values: ['static'] }
    await ok('levelSequence.addKey', key)
    const trackId = (await tracksOf(path, lamp.id)).find(one => one.field === 'mobility')?.id
    const set = (value: number) =>
      refused('levelSequence.editKeys', { path, keys: [{ trackId, time: 0 }], value })
    expect(await set(3)).toMatch(/rank, 0 to 2 \(static, stationary, movable\), not 3/)
    expect(await set(-1)).toMatch(/not -1/)
    expect(await set(0.5)).toMatch(/not 0\.5/)
    await ok('levelSequence.editKeys', { path, keys: [{ trackId, time: 0 }], value: 2 })
    // `as`: the summary `levelSequence.get` answers, read for the key's rank.
    const { sequence: held } = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    expect(held.bindings[0]?.tracks[0]?.channels[0]?.keys[0]?.value).toBe(2)
  })

  // One rule holds a key made and a key edited: the engine's own of the field (`valueRefusal`).
  it('refuses a key edited to a value its field does not take, as a key made', async () => {
    const path = await sequence()
    const field = (name: string) => ({ target: 'light', field: name })
    const key = (name: string, values: unknown[]) =>
      ok('levelSequence.addKey', {
        path,
        actorIds: [lamp.id],
        property: field(name),
        time: 0,
        values,
      })
    await key('intensity', [3])
    await key('markedDepthStencilValue', [4])
    await key('softAngle', [10])
    await ok('levelSequence.addKey', { path, actorIds: [lamp.id], property: 'visible', time: 0 })
    const tracks = await tracksOf(path, lamp.id)
    const idOf = (name: string) => tracks.find(one => (one.field ?? one.property) === name)?.id
    const set = (name: string, value: number) =>
      refused('levelSequence.editKeys', { path, keys: [{ trackId: idOf(name), time: 0 }], value })

    expect(await set('intensity', -1)).toMatch(/light\.intensity must be at least 0, not -1/)
    expect(await set('markedDepthStencilValue', 1.5)).toMatch(/must be a whole number, not 1\.5/)
    expect(await set('markedDepthStencilValue', 300)).toMatch(/must be at most 255, not 300/)
    // Its open end: a light's soft angle stays under 180°.
    expect(await set('softAngle', 180)).toMatch(/must be below 180, not 180/)
    expect(await set('visible', 0.5)).toMatch(/0 or 1/)
    const made = (name: string, value: number) =>
      refused('levelSequence.addKey', {
        path,
        actorIds: [lamp.id],
        property: name === 'visible' ? name : field(name),
        values: [value],
      })
    expect(await made('intensity', -1)).toMatch(/light\.intensity must be at least 0, not -1/)
    expect(await made('softAngle', 180)).toMatch(/must be below 180, not 180/)
    expect(await made('markedDepthStencilValue', 1.5)).toMatch(/must be a whole number/)
    expect(await made('visible', 0.5)).toMatch(/0 or 1/)
    // What the field takes is taken.
    await ok('levelSequence.editKeys', {
      path,
      keys: [{ trackId: idOf('softAngle'), time: 0 }],
      value: 179,
    })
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

  // Details' edit of an actor the sequence carries, Auto Key on: as an edit of an actor of the scene,
  // what it changed is keyed at the head and its template keeps its value at rest; the rest of the
  // edit — its name — is the template's.
  it('keys an edit of an actor the sequence carries while Auto Key is on', async () => {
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
    useSequenceEditor.setState({ previewing: path })
    patchSequenceEditorView(path, { autoKey: true, playhead: 1_000_000 })

    // `as`: the summary `levelSequence.get` answers, read for the actor the sequence carries.
    const spawnOf = async () =>
      ((await ok('levelSequence.get', { path })) as { sequence: Sequence }).sequence.bindings[0]
        ?.spawn
    const before = await spawnOf()
    await ok('levelSequence.updateSpawn', {
      path,
      actorId,
      patch: { intensity: 7, color: '#ff0000' },
    })
    await ok('levelSequence.updateSpawn', { path, actorId, patch: { name: 'Glow 2' } })

    const fields = (await tracksOf(path, actorId)).filter(track => track.property === 'field')
    expect(fields.map(track => [track.field, track.keys]).sort()).toEqual([
      ['color', [1]],
      ['intensity', [1]],
    ])
    // `as`: the frame `levelSequence.evaluate` answers, read for one binding's values.
    const frame = (await ok('levelSequence.evaluate', { path, time: 1 })) as {
      bindings: { values: Record<string, (number | null)[]> }[]
    }
    expect(frame.bindings[0]?.values['light.intensity']).toEqual([7])
    // White to red: green and blue moved, red did not.
    expect(frame.bindings[0]?.values['light.color']).toEqual([null, 0, 0])
    expect(await spawnOf()).toEqual({ ...before, name: 'Glow 2' })

    // Auto Key off, the edit is its template's.
    patchSequenceEditorView(path, { autoKey: false })
    await ok('levelSequence.updateSpawn', { path, actorId, patch: { intensity: 9 } })
    // `as`: as above.
    const after = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    expect(after.sequence.bindings[0]?.spawn).toMatchObject({ intensity: 9 })
  })

  // Its patch is level.updateActor's, read as the scene's file is: the engine's fields under their
  // names now, what the user named as given.
  it('takes an engine field of an actor the sequence carries under the name it had', async () => {
    const path = await sequence()
    // `as`: `levelSequence.spawn` answers the id of the actor it made.
    const { actorId } = (await ok('levelSequence.spawn', { path, kind: 'light' })) as {
      actorId: string
    }
    const patch = { name: 'renderCustomDepth', engine: { light: { renderCustomDepth: true } } }
    await ok('levelSequence.updateSpawn', { path, actorId, patch })
    // `as`: the summary `levelSequence.get` answers, read for the actor the sequence carries.
    const read = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    expect(read.sequence.bindings[0]?.spawn).toMatchObject({
      name: 'renderCustomDepth',
      engine: { light: { renderMarkedDepth: true } },
    })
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

  // The engine's film camera's lens, a camera's own field tracks: the reference's Current Focal
  // Length, Aperture and Manual Focus Distance, none the editor's.
  it('keys a camera’s lens as fields of its film camera, and says when its focus shows nothing', async () => {
    const path = await sequence()
    await ok('levelSequence.addKey', {
      path,
      actorIds: [cam.id],
      property: { target: 'camera', field: 'focalLength' },
      time: 0,
      values: [50],
    })
    await ok('levelSequence.addKey', {
      path,
      actorIds: [cam.id],
      property: { target: 'camera', field: 'focusDistance' },
      time: 0,
      values: [3],
    })
    const tracks = await tracksOf(path, cam.id)
    const read = (field: string) => tracks.find(track => track.field === field)
    expect(read('focalLength')).toMatchObject({ target: 'camera', type: 'number', keys: [0] })
    expect(read('focalLength')).not.toHaveProperty('skipped')
    // A camera that hands the depth of field nothing: its keys kept, saying why they show nothing.
    expect(read('focusDistance')?.skipped).toMatch(/focusMethod doNotOverride/)
  })
})
