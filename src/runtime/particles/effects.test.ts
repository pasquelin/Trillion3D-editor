import type { Object3D, ParticleEmitterSpec, ParticleSpawn } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptyParticleSystem, newEmitter, type ParticleSystem } from '@/model/particleSystem'
import { applyFrame } from '../sequencePlayer'
import { anchorOf, createEffects, effectAt } from './effects'

type Node = {
  visible: boolean
  parent: Node | null
  removed: boolean
  updateWorldMatrix(): Node
  matrixWorld: { elements: number[] }
  removeFromParent(): void
}

function node(parent: Node | null): Node {
  const made: Node = {
    visible: true,
    parent,
    removed: false,
    updateWorldMatrix: () => made,
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    removeFromParent() {
      made.parent = null
      made.removed = true
    },
  }
  return made
}

// `as`: the effects read a node's world matrix, visibility and parent alone, which these carry.
const asObject = (one: Node) => one as unknown as Object3D

/** A frame of the host that steps the effects: the editor's viewport, or a running game. */
const FRAME = 1 / 60

function fakeWorld() {
  const scene = node(null)
  const hooks: ((frame: { delta: number }) => void)[] = []
  const added: { spec: ParticleEmitterSpec; disposed: boolean; spawning: boolean }[] = []
  return {
    scene,
    added,
    /** One frame the world draws, whether its host steps the effects or not. */
    frame: (delta = FRAME) => hooks.forEach(hook => hook({ delta })),
    world: {
      scene: asObject(scene),
      particles: {
        add(spec: ParticleEmitterSpec) {
          const pool = { spec, disposed: false, spawning: spec.active ?? true }
          added.push(pool)
          return {
            update: (patch: ParticleSpawn) => void (pool.spawning = patch.active ?? pool.spawning),
            burst() {},
            advance() {},
            restart() {},
            alive: 0,
            dispose: () => void (pool.disposed = true),
          }
        },
      },
      onFrame(hook: (frame: { delta: number }) => void) {
        hooks.push(hook)
        return () => hooks.splice(hooks.indexOf(hook), 1)
      },
      invalidate() {},
    },
  }
}

const SYSTEM: ParticleSystem = emptyParticleSystem([newEmitter('e', 'E')])

/** One loop of a tenth of a second, then done. */
const ONCE: ParticleSystem = emptyParticleSystem([
  {
    ...newEmitter('e', 'E'),
    modules: newEmitter('e', 'E').modules.map(module =>
      module.type === 'emitterState' ? { ...module, loop: 'once', loopDuration: 0.1 } : module,
    ),
  },
])

const effectActor = (system: string, autoActivate?: boolean) => {
  const actor = createActor('particleEffect')
  if (actor.kind !== 'particleEffect') throw new Error('not an effect')
  return { ...actor, system, autoActivate } satisfies ActorOf<'particleEffect'>
}

/** Lets the loader's promise hand its system over. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('the effects of a world', () => {
  it('plays an auto-activated actor once its system is read', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    const object = asObject(node(fake.scene))
    const actor = effectActor('Effects/A.particles.json')
    effects.syncActors([{ actor, object }])
    await settle()
    effects.step(FRAME)
    expect(effects.instanceOf(actor.id)?.active).toBe(true)
    expect(effectAt(object)).toBe(effects.instanceOf(actor.id))
    expect(fake.added).toHaveLength(1)
  })

  it('leaves an actor whose Auto Activate is off waiting', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    effects.syncActors([{ actor: effectActor('A', false), object: asObject(node(fake.scene)) }])
    await settle()
    effects.step(FRAME)
    expect(fake.added).toEqual([])
  })

  it('stops an actor gone from the level', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    effects.syncActors([{ actor: effectActor('A'), object: asObject(node(fake.scene)) }])
    await settle()
    effects.step(FRAME)
    effects.syncActors([])
    expect(fake.added.every(pool => pool.disposed)).toBe(true)
  })

  it('keeps playing an actor whose node was rebuilt', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    const actor = effectActor('A')
    effects.syncActors([{ actor, object: asObject(node(fake.scene)) }])
    await settle()
    effects.step(FRAME)
    const rebuilt = asObject(node(fake.scene))
    effects.syncActors([{ actor, object: rebuilt }])
    effects.step(FRAME)
    expect(fake.added).toHaveLength(1)
    expect(effectAt(rebuilt)).toBe(effects.instanceOf(actor.id))
  })

  it('removes a spawned effect once it finished, when it destroys itself', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => ONCE, warn: () => {} })
    const spot = node(fake.scene)
    effects.spawn('A', asObject(spot), { autoActivate: true, autoDestroy: true })
    await settle()
    for (let i = 0; i < 200; i++) effects.step(FRAME)
    expect(spot.removed).toBe(true)
  })

  it('steps only when its host steps it: a paused game draws on without them', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => ONCE, warn: () => {} })
    const spot = node(fake.scene)
    effects.spawn('A', asObject(spot), { autoActivate: true, autoDestroy: true })
    await settle()
    for (let i = 0; i < 200; i++) fake.frame()
    expect(spot.removed).toBe(false)
    expect(fake.added).toEqual([])
  })

  it('spawns nothing while held, an effect started then too, and spawns again once let go', async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    effects.syncActors([{ actor: effectActor('A'), object: asObject(node(fake.scene)) }])
    await settle()
    effects.step(FRAME)
    expect(fake.added.map(pool => pool.spawning)).toEqual([true])

    effects.hold(true)
    effects.spawn('B', asObject(node(fake.scene)), { autoActivate: true, autoDestroy: false })
    await settle()
    effects.step(FRAME)
    expect(fake.added.map(pool => pool.spawning)).toEqual([false, false])

    effects.hold(false)
    expect(fake.added.map(pool => pool.spawning)).toEqual([true, true])
  })

  it('stops an effect whose node left the scene', () => {
    const scene = node(null)
    const inside = node(scene)
    expect(anchorOf(asObject(inside), asObject(scene)).visible()).toBe(true)
    inside.removeFromParent()
    expect(anchorOf(asObject(inside), asObject(scene)).visible()).toBe(false)
  })

  it("follows a sequence's Active track: 0 deactivates, 1 activates", async () => {
    const fake = fakeWorld()
    const effects = createEffects({ world: fake.world, load: async () => SYSTEM, warn: () => {} })
    const object = asObject(node(fake.scene))
    const actor = effectActor('A')
    effects.syncActors([{ actor, object }])
    await settle()
    const frame = (on: number) => ({
      bindings: [{ actorId: actor.id, values: { active: [on] } }],
      cut: null,
    })
    applyFrame(frame(0), () => ({ actor, object }))
    expect(effects.instanceOf(actor.id)?.active).toBe(false)
    applyFrame(frame(1), () => ({ actor, object }))
    expect(effects.instanceOf(actor.id)?.active).toBe(true)
  })
})
