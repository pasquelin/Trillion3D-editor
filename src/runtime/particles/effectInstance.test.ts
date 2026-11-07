import type { ParticleEmitterSpec, ParticleSpawn } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { addModule, emitterOf, patchModule } from '@/model/particleEdits'
import {
  emptyParticleSystem,
  newEmitter,
  newModule,
  type ParticleSystem,
} from '@/model/particleSystem'
import { createEffectInstance, type EffectAnchor } from './effectInstance'

type Pool = {
  spec: ParticleEmitterSpec
  updates: ParticleSpawn[]
  bursts: number[]
  disposed: boolean
  /** The spawn as it stands after every update. */
  spawn: ParticleSpawn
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
          update(patch: ParticleSpawn) {
            pool.updates.push(patch)
            pool.spawn = { ...pool.spawn, ...patch }
          },
          burst: (count: number) => void pool.bursts.push(count),
          dispose: () => void (pool.disposed = true),
        }
      },
    },
  }
}

/** A movable, hideable place: the identity matrix moved by `at`. */
function fakeAnchor() {
  const state = { at: [0, 0, 0], shown: true }
  const anchor: EffectAnchor = {
    matrix: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, state.at[0], state.at[1], state.at[2], 1],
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
  const instance = createEffectInstance({ sink: sink.sink, anchor: place.anchor, warn: () => {} })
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

  it('spreads a shaped emitter over its points, each with its share of the rate', () => {
    const system = addModule(plain(), 'e', { ...newModule('shapeLocation'), points: 4 })
    const { live } = playing(system)
    expect(live()).toHaveLength(4)
    expect(live().map(pool => pool.spawn.rate)).toEqual([5, 5, 5, 5])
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

  it('starts a new pool where it moved, the old one stopping and outliving its particles', () => {
    const { pools, live, place, instance } = playing(plain())
    place.state.at = [5, 0, 0]
    for (let i = 0; i < 7; i++) instance.step(1 / 60)
    expect(pools).toHaveLength(2)
    expect(pools[1]?.spec.origin).toEqual([5, 0, 0])
    expect(pools[0]?.spawn.active).toBe(false)
    for (let i = 0; i < 140; i++) instance.step(1 / 60)
    expect(live()).toEqual([pools[1]])
  })

  it('makes a new pool at most every tenth of a second while it keeps moving', () => {
    const { pools, place, instance } = playing(plain())
    for (let i = 1; i <= 30; i++) {
      place.state.at = [i * 0.1, 0, 0]
      instance.step(1 / 60)
    }
    expect(pools.length).toBeLessThanOrEqual(6)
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
    const origins = pools.slice(-2).map(pool => pool.spec.origin?.[0] ?? 0)
    expect(origins[0]).toBeGreaterThan(2)
    expect(origins[1]).toBeGreaterThan(2)
  })

  it('makes the pools of matter before those of light, whatever order the file lists them in', () => {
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
    expect(pools.map(pool => pool.spec.blend)).toEqual(['premultiplied', 'additive'])
  })

  it('updates what spawns live, without a new pool', () => {
    const { pools, instance } = playing(plain())
    const system = plain()
    instance.update(patchModule(system, 'e', index(system, 'addVelocityInCone'), { angle: 90 }))
    instance.step(1 / 60)
    expect(pools).toHaveLength(1)
    expect(pools[0]?.spawn.spread).toBeCloseTo(Math.PI / 2)
  })

  it('plays a colour parameter by a new pool, since a pool keeps its colour', () => {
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
    for (let i = 0; i < 7; i++) instance.step(1 / 60)
    expect(pools).toHaveLength(2)
    expect(pools[1]?.spec.color).toEqual([0, 0, 0, 1])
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

  it('bursts on demand, splitting the count over the points', () => {
    const system = addModule(plain(), 'e', { ...newModule('shapeLocation'), points: 4 })
    const { live, instance } = playing(system)
    instance.burst(10)
    expect(live().map(pool => pool.bursts.reduce((a, b) => a + b, 0))).toEqual([3, 3, 2, 2])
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
