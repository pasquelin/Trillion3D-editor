import type { Object3D } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { createRagdolls } from './ragdolls'

/** A ragdoll as the engine hands it: its controls, its events, what was asked of it. */
function fakeRagdoll() {
  const heard = new Map<string, () => void>()
  const ragdoll = {
    mode: 'animated',
    strength: 1,
    hold: 1,
    fallen: false,
    settled: false,
    hits: [] as unknown[],
    disposed: false,
    fall: vi.fn(),
    recover: vi.fn(),
    hit(point: unknown, impulse: unknown) {
      ragdoll.hits.push([ragdoll.mode, point, impulse])
      return { index: 3 }
    },
    shot(point: unknown, impulse: unknown, reactions: unknown, part: unknown) {
      ragdoll.hits.push(['shot', ragdoll.mode, point, impulse, reactions, part])
      return { index: 5 }
    },
    acts: [] as unknown[],
    act(name: string, options: unknown) {
      ragdoll.acts.push([name, options])
    },
    on(event: string, listener: () => void) {
      heard.set(event, listener)
      return () => heard.delete(event)
    },
    dispose() {
      ragdoll.disposed = true
    },
  }
  return { ragdoll, tell: (event: string) => heard.get(event)?.() }
}

/** An actor's group with its model loaded under it, or not yet. */
function scene(answer: Promise<unknown>) {
  const model = { isLoadedModel: true, skeleton: {}, ragdoll: vi.fn(() => answer) }
  const group = { children: [] as unknown[] }
  return {
    // The engine's object, reduced to what the ragdolls read of it.
    group: group as unknown as Object3D,
    load: () => group.children.push(model),
    model,
  }
}

function hero(ragdoll?: ActorOf<'model'>['ragdoll']): ActorOf<'model'> {
  const actor = createActor('model', { name: 'Hero' })
  if (actor.kind !== 'model') throw new Error('a model actor')
  return { ...actor, source: 'Models/Hero/manifest.json', ...(ragdoll ? { ragdoll } : {}) }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe("the game's ragdolls", () => {
  it('asks the loaded model for its ragdoll once, set as the actor says', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    const actor = hero({ mode: 'active', strength: 2 })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    expect(place.model.ragdoll).not.toHaveBeenCalled()
    place.load()
    ragdolls.step()
    ragdolls.step()
    await settle()
    expect(place.model.ragdoll).toHaveBeenCalledTimes(1)
    expect(ragdoll).toMatchObject({ mode: 'active', strength: 2 })
    expect(ragdolls.control(actor.id)?.mode).toBe('active')
  })

  it('makes it of the ragdoll asset the actor names, in place of the compiled one', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const parts = [{ bone: 0, parent: -1, role: 'pelvis', side: 0 }]
    const read = vi.fn(async () => ({
      format: 'trillion3d.ragdollAsset',
      version: 1,
      model: 'Models/Hero/manifest.json',
      parts: parts.map(part => ({
        ...part,
        center: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        radius: 0.1,
        halfHeight: 0.1,
        mass: 10,
        joint: {
          position: [0, 0, 0],
          twistAxis: [0, 1, 0],
          planeAxis: [1, 0, 0],
          normalHalfCone: 0.5,
          planeHalfCone: 0.5,
          twistMin: -0.5,
          twistMax: 0.5,
        },
      })),
    }))
    const actor = { ...hero({}), ragdollAsset: 'Models/Hero.physics.json' }
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read,
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(read).toHaveBeenCalledWith('Models/Hero.physics.json')
    expect(place.model.ragdoll).toHaveBeenCalledWith({ parts: expect.any(Array) })
  })

  it('asks nothing of a model whose ragdoll is off', () => {
    const place = scene(Promise.resolve(fakeRagdoll().ragdoll))
    place.load()
    const actor = hero()
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    expect(place.model.ragdoll).not.toHaveBeenCalled()
    expect(ragdolls.control(actor.id)).toBeNull()
  })

  it('wakes an animated body before a hit, and puts its falls on the bus', async () => {
    const { ragdoll, tell } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const emit = vi.fn()
    const actor = hero({})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read: vi.fn(),
      emit,
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(ragdolls.control(actor.id)?.hit([0, 1, 0], [5, 0, 0])).toBe(3)
    expect(ragdoll.hits).toEqual([['active', { x: 0, y: 1, z: 0 }, { x: 5, y: 0, z: 0 }]])
    tell('fallen')
    expect(emit).toHaveBeenCalledWith('RagdollFallen', { actor: 'Hero' })
  })

  it('hands an act its options, a point written [x, y, z] as the engine takes it', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    const control = ragdolls.control(actor.id)
    control?.act('lean', { point: [1, 0, 2], weight: 0.5 })
    control?.act('lean', null)
    // A shot wakes an animated body as a hit does, and names the part it struck.
    expect(control?.shot([0, 1, 0], [9, 0, 0], { arms: 1 }, 2)).toBe(5)
    expect(ragdoll.hits.at(-1)).toEqual([
      'shot',
      'active',
      { x: 0, y: 1, z: 0 },
      { x: 9, y: 0, z: 0 },
      { arms: 1 },
      2,
    ])
    expect(ragdoll.acts).toEqual([
      ['lean', { point: { x: 1, y: 0, z: 2 }, weight: 0.5 }],
      ['lean', null],
    ])
  })

  it('turns an object option, an actor by handle or by name, into its node', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({})
    // The engine's node of the other actor, which the ragdolls only pass on.
    const crate = { name: 'crate node' } as unknown as Object3D
    const ragdolls = createRagdolls({
      log: vi.fn(),
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: named => (named === 'Crate' ? crate : null),
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    const control = ragdolls.control(actor.id)
    control?.act('lean', { object: 'Crate', at: [0, 1, 0] })
    expect(ragdoll.acts.at(-1)).toEqual(['lean', { object: crate, at: { x: 0, y: 1, z: 0 } }])
    expect(() => control?.act('lean', { object: 'Nobody' })).toThrow(TypeError)
    // Left out, as the engine reads an object not given: the point stays where it is.
    control?.act('lean', { object: null, at: [0, 1, 0] })
    expect(ragdoll.acts.at(-1)).toEqual(['lean', { at: { x: 0, y: 1, z: 0 } }])
  })

  it('says why a model has none, and gives a late one back when the game is gone', async () => {
    const log = vi.fn()
    const refused = scene(
      Promise.reject(
        new RangeError('Model Hero carries no ragdoll: give one (model.ragdoll(asset)).'),
      ),
    )
    refused.load()
    const late = fakeRagdoll()
    let answer: (value: unknown) => void = () => {}
    const slow = scene(new Promise(resolve => (answer = resolve)))
    slow.load()
    const ragdolls = createRagdolls({
      log,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [
        { actor: hero({}), object: refused.group },
        { actor: hero({}), object: slow.group },
      ],
    })
    ragdolls.step()
    await settle()
    expect(log).toHaveBeenCalledWith('warning', expect.stringContaining('compiling again'))
    ragdolls.dispose()
    answer(late.ragdoll)
    await settle()
    expect(late.ragdoll.disposed).toBe(true)
  })
})
