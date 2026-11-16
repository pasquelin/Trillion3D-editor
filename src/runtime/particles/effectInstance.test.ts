import type { ParticleEmitterSpec, ParticleEmitterUpdate } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { addModule, emitterOf, patchModule } from '@/model/particleEdits'
import {
  emptyParticleSystem,
  newEmitter,
  newModule,
  type ModuleOf,
  type ParticleSystem,
} from '@/model/particleSystem'
import { createEffectInstance, type EffectAnchor } from './effectInstance'

type Pool = {
  spec: ParticleEmitterSpec
  updates: ParticleEmitterUpdate[]
  bursts: number[]
  disposed: boolean
  /** The spawn as it stands after every update. */
  spawn: ParticleEmitterUpdate
}

/** A world's `particles` that records what it was asked. */
function fakeSink() {
  const pools: Pool[] = []
  return {
    pools,
    live: () => pools.filter(pool => !pool.disposed),
    sink: {
      add(spec: ParticleEmitterSpec) {
        const pool: Pool = { spec, updates: [], bursts: [], disposed: false, spawn: { ...spec } }
        pools.push(pool)
        return {
          update(patch: ParticleEmitterUpdate) {
            pool.updates.push(patch)
            pool.spawn = { ...pool.spawn, ...patch }
          },
          burst: (count: number) => void pool.bursts.push(count),
          advance: () => {},
          restart: () => {},
          restarts: 0,
          // The GPU's count, as the engine reads it back: every particle spawned so far.
          get alive() {
            return pool.bursts.reduce((sum, count) => sum + count, 0)
          },
          dispose: () => void (pool.disposed = true),
        }
      },
    },
  }
}

/** A movable, scalable, hideable place: the identity matrix scaled by `scale`, moved by `at`. */
function fakeAnchor() {
  const state = { at: [0, 0, 0], scale: 1, mirrored: false, shown: true }
  const anchor: EffectAnchor = {
    matrix: () => {
      const k = state.scale
      const x = state.mirrored ? -k : k
      return [x, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, state.at[0], state.at[1], state.at[2], 1]
    },
    visible: () => state.shown,
  }
  return { state, anchor }
}

const index = (system: ParticleSystem, type: string) =>
  emitterOf(system, 'e').modules.findIndex(module => module.type === type)

/** One emitter: 20 a second over 2 s loops, lifetime 1 to 2 s. */
const plain = () => emptyParticleSystem([newEmitter('e', 'E')])

function playing(system: ParticleSystem) {
  const sink = fakeSink()
  const place = fakeAnchor()
  const instance = createEffectInstance({
    sink: sink.sink,
    anchor: place.anchor,
    warn: () => {},
  })
  instance.setSystem(system)
  instance.activate()
  instance.step(1 / 60)
  return { ...sink, place, instance }
}

describe('a particle effect instance', () => {
  it('makes one pool per emitter at its place, spawning at its rate', () => {
    const { live } = playing(plain())
    expect(live()).toHaveLength(1)
    expect(live()[0]?.spawn).toMatchObject({ rate: 20, active: true, origin: [0, 0, 0] })
  })

  it('hands the engine its shape, on the actor’s scale, in one pool at its whole rate', () => {
    const shape: ModuleOf<'shapeLocation'> = {
      ...newModule('shapeLocation'),
      boxSize: [2, 0, 2],
      offset: [0, 1, 0],
    }
    const { live, place, instance } = playing(addModule(plain(), 'e', shape))
    expect(live()).toHaveLength(1)
    expect(live()[0]?.spawn).toMatchObject({
      rate: 20,
      shape: { kind: 'box', size: [2, 0, 2], offset: [0, 1, 0] },
    })
    place.state.scale = 2
    instance.step(1 / 60)
    expect(live()).toHaveLength(1)
    expect(live()[0]?.spawn.shape).toEqual({ kind: 'box', size: [4, 0, 4], offset: [0, 2, 0] })
  })

  it('fires a burst when the loop reaches it, and again next loop', () => {
    const system = addModule(plain(), 'e', { ...newModule('spawnBurst'), time: 0.5, count: 30 })
    const { live, instance } = playing(system)
    const pool = live()[0]
    for (let i = 0; i < 30; i++) instance.step(1 / 60)
    expect(pool?.bursts).toEqual([30])
    for (let i = 0; i < 120; i++) instance.step(1 / 60)
    expect(pool?.bursts).toEqual([30, 30])
  })

  it('ages by the whole of a long step in a game, a fast pace', () => {
    const { instance } = playing(plain())
    const before = instance.time
    instance.step(0.33)
    expect(instance.time - before).toBeCloseTo(0.33)
  })

  it('fires a burst a long step passes, once', () => {
    const system = addModule(plain(), 'e', { ...newModule('spawnBurst'), time: 0.2, count: 7 })
    const { live, instance } = playing(system)
    instance.step(0.33)
    expect(live()[0]?.bursts).toEqual([7])
  })

  it('puts the bursts of one long step at the emitter’s place now, with one update', () => {
    const { live, place, instance } = playing(plain())
    place.state.at = [5, 0, 0]
    const before = live()[0]?.updates.length ?? 0
    instance.step(0.33)
    const updates = (live()[0]?.updates ?? []).slice(before)
    expect(updates.filter(patch => patch.origin !== undefined)).toHaveLength(1)
  })

  it('fires the bursts of two laps, not of every lap a long step crosses', () => {
    const base = addModule(plain(), 'e', { ...newModule('spawnBurst'), time: 0.1, count: 3 })
    const { live, instance } = playing(base)
    const pool = live()[0]
    const before = pool?.bursts.length ?? 0
    instance.step(1.9)
    // A 2 s loop with a burst at 0.1 s: a step of 1.9 crosses it once, not many times.
    expect((pool?.bursts.length ?? 0) - before).toBeLessThanOrEqual(2)
  })

  it('fires as many bursts in one long step as in small ones, no whole lap between', () => {
    const base = plain()
    const timed = patchModule(base, 'e', index(base, 'emitterState'), {
      loopDuration: 0.2,
      loopDelay: 0.5,
    })
    const system = addModule(timed, 'e', { ...newModule('spawnBurst'), time: 0.1, count: 3 })
    const long = playing(system)
    const small = playing(system)
    long.instance.step(1)
    for (let i = 0; i < 60; i++) small.instance.step(1 / 60)
    expect(long.live()[0]?.bursts).toEqual(small.live()[0]?.bursts)
  })

  it('fires the last lap of a counted loop before it ends, however long the step', () => {
    const base = plain()
    const timed = patchModule(base, 'e', index(base, 'emitterState'), {
      loop: 'multiple',
      loopCount: 3,
      loopDuration: 0.1,
    })
    const system = addModule(timed, 'e', { ...newModule('spawnBurst'), time: 0.05, count: 3 })
    const { live, instance } = playing(system)
    instance.step(1)
    // The first lap and the last owed one fire; the lap between is skipped.
    expect(live()[0]?.bursts).toEqual([3, 3])
    expect(instance.running).toBe(false)
  })

  it('takes no step of no number for a step, and does not hang on an infinite one', () => {
    const { instance } = playing(plain())
    const before = instance.time
    instance.step(Infinity)
    instance.step(NaN)
    expect(instance.time).toBe(before)
  })

  it('fires a burst at the loop start on the first step', () => {
    const system = addModule(plain(), 'e', { ...newModule('spawnBurst'), time: 0, count: 5 })
    const { live } = playing(system)
    expect(live()[0]?.bursts).toEqual([5])
  })

  it('stops spawning after one loop when it plays once, and finishes once its particles died', () => {
    const base = plain()
    const system = patchModule(base, 'e', index(base, 'emitterState'), {
      loop: 'once',
      loopDuration: 1,
    })
    const { live, instance } = playing(system)
    for (let i = 0; i < 65; i++) instance.step(1 / 60)
    expect(live()[0]?.spawn.active).toBe(false)
    expect(instance.running).toBe(false)
    expect(instance.finished).toBe(false)
    for (let i = 0; i < 150; i++) instance.step(1 / 60)
    expect(instance.finished).toBe(true)
    expect(live()).toEqual([])
  })

  it('waits out the loop delay before spawning', () => {
    const base = plain()
    const system = patchModule(base, 'e', index(base, 'emitterState'), { loopDelay: 0.5 })
    const { live, instance } = playing(system)
    expect(live()[0]?.spawn.active).toBe(false)
    for (let i = 0; i < 31; i++) instance.step(1 / 60)
    expect(live()[0]?.spawn.active).toBe(true)
  })

  it('follows the rate curve over the loop', () => {
    const base = plain()
    const system = patchModule(base, 'e', index(base, 'spawnRate'), {
      curve: [
        { t: 0, value: 0 },
        { t: 1, value: 2 },
      ],
    })
    const { live, instance } = playing(system)
    for (let i = 0; i < 59; i++) instance.step(1 / 60)
    expect(live()[0]?.spawn.rate).toBeCloseTo(20, 0)
  })

  it('stops spawning when deactivated and lets the particles finish', () => {
    const { live, instance } = playing(plain())
    instance.deactivate()
    expect(live()[0]?.spawn.active).toBe(false)
    expect(live()).toHaveLength(1)
  })

  it('takes every particle away when killed', () => {
    const { live, instance } = playing(plain())
    instance.kill()
    expect(live()).toEqual([])
  })

  it('follows its actor with the same pool', () => {
    const { pools, place, instance } = playing(plain())
    place.state.at = [5, 0, 0]
    instance.step(1 / 60)
    expect(pools).toHaveLength(1)
    expect(pools[0]?.spawn.origin).toEqual([5, 0, 0])
    expect(pools[0]?.spawn.active).toBe(true)
    // Its place alone: the engine spreads the births along the move rather than spawning anew.
    expect(Object.keys(pools[0]?.updates.at(-1) ?? {})).toEqual(['origin', 'orientation'])
  })

  it('keeps the side of its offset and its cone on a mirrored actor', () => {
    const shape: ModuleOf<'shapeLocation'> = { ...newModule('shapeLocation'), offset: [1, 0, 0] }
    const base = addModule(plain(), 'e', shape)
    const cone = index(base, 'addVelocityInCone')
    const { live, place, instance } = playing(
      patchModule(base, 'e', cone, { direction: [1, 0, 0] }),
    )
    place.state.mirrored = true
    instance.step(1 / 60)
    expect(live()[0]?.spawn.shape).toMatchObject({ offset: [-1, 0, 0] })
    expect(live()[0]?.spawn.direction).toEqual([-1, 0, 0])
  })

  it('scales its forces’ places with the actor, and clears a force taken away', () => {
    const attraction: ModuleOf<'pointAttractionForce'> = {
      ...newModule('pointAttractionForce'),
      position: [0, 1, 0],
      radius: 2,
    }
    const system = addModule(plain(), 'e', attraction)
    const { live, place, instance } = playing(system)
    place.state.scale = 2
    instance.step(1 / 60)
    expect(live()[0]?.spawn.attractor).toMatchObject({ position: [0, 2, 0], radius: 4 })
    instance.update(plain())
    instance.step(1 / 60)
    expect(live()[0]?.spawn.attractor).toBeUndefined()
  })

  it('stops while its actor is scaled to a point', () => {
    const { live, place, instance } = playing(plain())
    place.state.scale = 0
    instance.step(1 / 60)
    expect(live()).toEqual([])
  })

  it('reshapes its pool for a new capacity, its particles kept, never a second pool', () => {
    const system = plain()
    const rate = index(system, 'spawnRate')
    const { pools, instance } = playing(system)
    const first = pools[0]?.spec.capacity ?? 0
    for (let i = 1; i <= 30; i++) {
      instance.update(patchModule(system, 'e', rate, { rate: 20 + i * 10 }))
      instance.step(1 / 60)
    }
    expect(pools).toHaveLength(1)
    expect(pools[0]?.spawn.capacity).toBeGreaterThan(first)
    // Sent only when it changes: a move alone or a colour leaves the pool's shape alone.
    expect(pools[0]?.updates.filter(update => update.capacity !== undefined)).toHaveLength(30)
  })

  it('moves every emitter of an effect that keeps moving, not only the first', () => {
    const system = plain()
    const two: ParticleSystem = {
      ...system,
      emitters: [...system.emitters, { ...emitterOf(system, 'e'), id: 'second' }],
    }
    const { pools, place, instance } = playing(two)
    for (let i = 1; i <= 30; i++) {
      place.state.at = [i * 0.1, 0, 0]
      instance.step(1 / 60)
    }
    expect(pools).toHaveLength(2)
    // The editor hands its places as arrays (`spawnOf`), though the engine takes a vector too.
    expect(pools.map(pool => pool.spawn.origin)).toEqual([
      [3, 0, 0],
      [3, 0, 0],
    ])
  })

  it('draws matter before light, then in the order of the file, whatever order the pools were made in', () => {
    const fire = plain()
    const smoke = { ...emitterOf(fire, 'e'), id: 'smoke' }
    const sprite = index(fire, 'spriteRenderer')
    const lit = patchModule(fire, 'e', sprite, { blend: 'additive' })
    const two: ParticleSystem = {
      ...lit,
      emitters: [
        ...lit.emitters,
        {
          ...smoke,
          modules: smoke.modules.map((module, at) =>
            at === sprite && module.type === 'spriteRenderer'
              ? { ...module, blend: 'premultiplied' }
              : module,
          ),
        },
      ],
    }
    const { pools } = playing(two)
    const order = pools.map(({ spec }) => [spec.blend, spec.sortOrderHint, spec.emitterOrder])
    expect(order).toEqual([
      ['additive', 1, 0],
      ['premultiplied', 0, 1],
    ])
  })

  it('updates what spawns live, without a new pool', () => {
    const { pools, instance } = playing(plain())
    const system = plain()
    instance.update(patchModule(system, 'e', index(system, 'addVelocityInCone'), { angle: 90 }))
    instance.step(1 / 60)
    expect(pools).toHaveLength(1)
    expect(pools[0]?.spawn.spread).toBeCloseTo(Math.PI / 2)
  })

  it('plays a colour parameter in place', () => {
    const base: ParticleSystem = {
      ...plain(),
      parameters: [{ name: 'Tint', type: 'color', value: '#ffffff' }],
    }
    const init = index(base, 'initializeParticle')
    const linked = {
      ...base,
      emitters: [
        {
          ...emitterOf(base, 'e'),
          modules: emitterOf(base, 'e').modules.map((module, at) =>
            at === init ? { ...module, links: { color: 'Tint' } } : module,
          ),
        },
      ],
    }
    const { pools, instance } = playing(linked)
    instance.setParameter('Tint', '#000000')
    instance.step(1 / 60)
    expect(pools).toHaveLength(1)
    expect(pools[0]?.spawn.color).toEqual([0, 0, 0, 1])
  })

  it('takes its pools away while hidden and makes them again when shown', () => {
    const { live, place, instance } = playing(plain())
    place.state.shown = false
    instance.step(1 / 60)
    expect(live()).toEqual([])
    place.state.shown = true
    instance.step(1 / 60)
    expect(live()).toHaveLength(1)
  })

  it('bursts on demand into its pool, and reads the particles alive off the engine', () => {
    const { live, instance } = playing(plain())
    instance.burst(10)
    expect(live()[0]?.bursts).toEqual([10])
    expect(instance.snapshot()[0]?.alive).toBe(10)
  })

  it('reads a parameter as set, else as its system holds it', () => {
    const system: ParticleSystem = {
      ...plain(),
      parameters: [{ name: 'Rate', type: 'float', value: 3 }],
    }
    const { instance } = playing(system)
    expect(instance.parameter('Rate')).toBe(3)
    instance.setParameter('Rate', 8)
    expect(instance.parameter('Rate')).toBe(8)
  })
})
