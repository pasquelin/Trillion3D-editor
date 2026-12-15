import '@/testing/engine-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { EngineTarget } from '@/model/engineFields'
import type { Actor } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { ENGINE_ACTIONS } from './actions'

/**
 * Several actors' engine fields edited at once: what the action does with them is what the Details
 * panel and an agent both get — a value set whole, or the keys named laid into each actor's own.
 */

const body = (id: string, physics: Actor['engine']): Actor => ({
  ...meshActor('box', id),
  id,
  physics: 'dynamic',
  engine: physics,
})

const engineOf = (id: string) =>
  useLevelStore.getState().level?.actors.find(one => one.id === id)?.engine

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [
      body('a', {
        physics: { collision: { profile: 'solid', responses: { sight: 'sense' } } },
      }),
      body('b', { physics: { collision: { enabled: 'queries' } } }),
    ],
  })
})

describe('engine fields edited on several actors at once', () => {
  it('lays the keys an edit names into each actor’s own, one undo step', async () => {
    const edited = await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { collision: { responses: { camera: 'stop' } } },
    })

    expect(edited.ok).toBe(true)
    expect(engineOf('a')?.physics?.collision).toEqual({
      profile: 'solid',
      responses: { sight: 'sense', camera: 'stop' },
    })
    expect(engineOf('b')?.physics?.collision).toEqual({
      enabled: 'queries',
      responses: { camera: 'stop' },
    })
    undoLevel()
    expect(engineOf('b')?.physics?.collision).toEqual({ enabled: 'queries' })
  })

  it('starts a structure the engine takes whole from its default, a damping half as it is', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { damping: { linear: 0.5 } },
    })
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'object',
      patch: { lightGroups: { channel1: true } },
    })

    // The engine fills the other half itself, a soft body's its own way.
    expect(engineOf('a')?.physics?.damping).toEqual({ linear: 0.5 })
    expect(engineOf('b')?.object?.lightGroups).toEqual({
      channel0: true,
      channel1: true,
      channel2: false,
    })
  })

  it('sizes a new collision shape from each body’s own geometry', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { shape: { type: 'sphere' } },
    })
    expect(engineOf('a')?.physics?.shape).toEqual({ type: 'sphere', radius: 0.5 })
  })

  // Stored, a word where the engine reads a structure would only be refused when the game starts.
  it.each(['collision', 'shape'])('refuses a %s that is no object', async name => {
    const refused = await runAction('engine.setActorFields', {
      id: 'a',
      target: 'physics',
      values: { [name]: 'solid' },
    })
    expect(refused.ok ? '' : refused.error).toMatch(new RegExp(`${name} is an object`))
    expect(engineOf('a')?.physics?.collision).toEqual({
      profile: 'solid',
      responses: { sight: 'sense' },
    })
  })

  it('refuses a mesh body the terrain’s height field, and stores nothing', async () => {
    const refused = await runAction('engine.setActorFields', {
      id: 'a',
      target: 'physics',
      values: {
        shape: { type: 'heightField', sampleCount: 3, quad: 1, heights: Array(9).fill(0) },
      },
    })

    expect(refused.ok ? '' : refused.error).toMatch(/heightField is the terrain's/)
    expect(engineOf('a')?.physics?.shape).toBeUndefined()
  })

  // Only choosing it is refused: the body keeps it, edited, until another shape is given.
  it('edits the height field an older file left a body', async () => {
    const terrain = {
      type: 'heightField',
      sampleCount: 3,
      quad: 1,
      heights: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    }
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [body('a', { physics: { shape: terrain } })],
    })
    const edited = await runAction('engine.setActorFields', {
      id: 'a',
      target: 'physics',
      patch: { shape: { quad: 2 } },
    })

    expect(edited.ok ? '' : edited.error).toBe('')
    expect(engineOf('a')?.physics?.shape).toEqual({ ...terrain, quad: 2 })
  })

  it('sets a value whole on every actor, their other keys dropped', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      values: { collision: { profile: 'ghost' } },
    })
    expect(engineOf('a')?.physics?.collision).toEqual({ profile: 'ghost' })
    expect(engineOf('b')?.physics?.collision).toEqual({ profile: 'ghost' })
  })
})

describe('engine fields the engine refuses', () => {
  // The schema carries no bounds: the engine's own check, on a light of its kind made afresh.
  it('are never stored: a light area with no width', async () => {
    const panel = { ...createActor('light', { light: 'rectArea' }), id: 'p' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [panel] })
    const before = engineOf('p')
    const refused = await runAction('engine.setActorFields', {
      id: 'p',
      target: 'light',
      values: { width: -1 },
    })
    expect(refused.ok ? '' : refused.error).toMatch(/width/)
    expect(engineOf('p')).toEqual(before)
  })

  // An older file's refused value is the build's to say: it stops no edit of another field.
  it('stop no edit of another field of the actor', async () => {
    const panel = { ...createActor('light', { light: 'rectArea' }), id: 'p' }
    const left = { ...panel, engine: { light: { width: -1 } } }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [left] })
    const edited = await runAction('engine.setActorFields', {
      id: 'p',
      target: 'light',
      patch: { height: 2 },
    })
    expect(edited.ok).toBe(true)
    expect(engineOf('p')?.light?.height).toBe(2)
  })
})

describe('a vehicle’s field of fields, one of the choices its schema lists', () => {
  const car: Actor = {
    ...meshActor('box', 'car'),
    id: 'car',
    physics: 'dynamic',
    engine: { vehicle: { kind: 'car', wheels: [] } },
  }

  // Kept, a 3 would leave the car refused whole by the engine when the game starts.
  it('refuses a sound’s strokes the engine does not take, set whole or edited, storing nothing', async () => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [car] })
    for (const input of [
      { values: { sound: { strokes: 3 } } },
      { patch: { sound: { strokes: 3 } } },
    ]) {
      const refused = await runAction('engine.setActorFields', {
        id: 'car',
        target: 'vehicle',
        ...input,
      })
      expect(refused.ok ? '' : refused.error).toMatch(/sound strokes must be one of 2, 4/)
    }
    expect(engineOf('car')?.vehicle).toEqual({ kind: 'car', wheels: [] })
  })

  it('takes one it does', async () => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [car] })
    const taken = await runAction('engine.setActorFields', {
      id: 'car',
      target: 'vehicle',
      patch: { sound: { strokes: 2 } },
    })

    expect(taken.ok).toBe(true)
    expect(engineOf('car')?.vehicle).toMatchObject({ sound: { strokes: 2 } })
  })
})

describe('engine fields on an actor of a kind that holds none', () => {
  const camera = (engine?: Actor['engine']): Actor => ({
    ...createActor('camera'),
    id: 'c',
    engine,
  })

  // Its kind said first: the checks of a body or wheels would speak of what it never has.
  it.each<[EngineTarget, Record<string, unknown>]>([
    ['object', { renderMarkedDepth: true }],
    ['vehicle', { mass: 900 }],
  ])('refuses those of %s, naming what its kind takes', async (target, values) => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [camera()] })
    const refused = await runAction('engine.setActorFields', { id: 'c', target, values })
    expect(refused.ok ? '' : refused.error).toMatch(
      new RegExp(`a camera, which takes no engine fields, not ${target}`),
    )
    expect(engineOf('c')).toBeUndefined()
  })

  it('takes away only whole fields from it, never laying keys into a default', async () => {
    const left = camera({ physics: { collision: { responses: { camera: 'stop' } } } })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [left] })
    const nested = await runAction('engine.setActorFields', {
      id: 'c',
      target: 'physics',
      patch: { collision: { responses: { camera: null } } },
    })
    expect(nested.ok).toBe(false)
    const whole = await runAction('engine.setActorFields', {
      id: 'c',
      target: 'physics',
      patch: { collision: null },
    })
    expect(whole.ok).toBe(true)
    expect(engineOf('c')?.physics?.collision).toBeUndefined()
  })

  it('still takes away what an older file left there', async () => {
    const left = camera({ object: { renderMarkedDepth: true } })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [left] })
    const cleared = await runAction('engine.setActorFields', {
      id: 'c',
      target: 'object',
      values: { renderMarkedDepth: null },
    })
    expect(cleared.ok).toBe(true)
    expect(engineOf('c')?.object?.renderMarkedDepth).toBeUndefined()
  })
})

describe("a camera's lens, as an agent reads it", () => {
  // What a camera actor's `cine` names: the engine's film camera's fields, its own table's.
  it('lists the film camera’s fields with their defaults, bounds and units', async () => {
    // Their sentences beside them, as the page fetches both.
    await serveEngineSchema()
    const read = await runAction('engine.schema', { filmCamera: true })
    if (!read.ok) throw new Error(read.error)

    expect(read.data).toMatchObject({
      focalLength: { type: 'number', default: 35, unit: 'millimetres' },
      bladeCount: { type: 'integer', min: 4, max: 16 },
      focusMethod: { type: 'enum', values: ['doNotOverride', 'manual', 'disable'] },
    })
    expect(read.data).toHaveProperty('aperture.description', expect.stringMatching(/f-stop/))
  })
})

// `undersideObjects.ts:497`: a rock imported, the grass under it forced object by object.
describe('what a compiled model does to the grass under it', () => {
  beforeEach(() => {
    const rock = { ...createActor('model', { name: 'Rock' }), id: 'rock' }
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [rock] })
  })

  it('is set on the model actor, one undo step', async () => {
    const set = await runAction('engine.setActorFields', {
      id: 'rock',
      target: 'object',
      values: { grassUnder: 'keep' },
    })

    expect(set.ok).toBe(true)
    expect(engineOf('rock')).toEqual({ object: { grassUnder: 'keep' } })
    undoLevel()
    expect(engineOf('rock')?.object?.grassUnder).toBeUndefined()
  })

  it('takes whether the model moves, one undo step', async () => {
    const set = await runAction('engine.setActorFields', {
      id: 'rock',
      target: 'object',
      values: { mobility: 'movable' },
    })

    expect(set.ok).toBe(true)
    expect(engineOf('rock')).toEqual({ object: { mobility: 'movable' } })
    undoLevel()
    expect(engineOf('rock')?.object?.mobility).toBeUndefined()
  })

  it('refuses an object field of a mesh the model does not take', async () => {
    const refused = await runAction('engine.setActorFields', {
      id: 'rock',
      target: 'object',
      values: { holdout: true },
    })

    expect(refused.ok).toBe(false)
    expect(engineOf('rock')).toBeUndefined()
  })
})
