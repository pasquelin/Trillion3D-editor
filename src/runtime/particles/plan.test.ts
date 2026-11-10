import { describe, expect, it } from 'vitest'
import { patchModule, emitterOf, linkInput, addModule } from '@/model/particleEdits'
import {
  emptyParticleSystem,
  newEmitter,
  newModule,
  type ModuleOf,
  type ParticleModuleType,
  type ParticleSystem,
} from '@/model/particleSystem'
import { particleTemplate } from '@/model/particleTemplates'
import { autoCapacity, framingOf, momentOf, planSystem, type EmitterPlan } from './plan'

const plain = (): ParticleSystem => emptyParticleSystem([newEmitter('e', 'E')])
const at = (system: ParticleSystem, type: string) =>
  emitterOf(system, 'e').modules.findIndex(module => module.type === type)
const only = (system: ParticleSystem, values = {}) => {
  const [plan] = planSystem(system, values)
  if (!plan) throw new Error('no plan')
  return plan
}

describe('particle plans', () => {
  it('leaves out an emitter turned off', () => {
    const system = plain()
    const off = { ...system, emitters: [{ ...emitterOf(system, 'e'), enabled: false }] }
    expect(planSystem(off)).toEqual([])
  })

  it('turns the cone angle into radians and sums the forces', () => {
    let system = addModule(plain(), 'e', newModule('gravityForce'))
    system = addModule(system, 'e', { ...newModule('accelerationForce'), acceleration: [1, 2, 0] })
    const plan = only(system)
    expect(plan.spread).toBeCloseTo((15 * Math.PI) / 180)
    expect(plan.acceleration).toEqual([1, 2 - 9.81, 0])
  })

  it('ignores a force module turned off', () => {
    const system = addModule(plain(), 'e', { ...newModule('gravityForce'), enabled: false })
    expect(only(system).acceleration).toEqual([0, 0, 0])
  })

  it('fades from the birth colour to the death colour, opacity included', () => {
    let system = plain()
    system = patchModule(system, 'e', at(system, 'initializeParticle'), {
      color: '#ffffff',
      opacity: 0.5,
      intensity: 4,
    })
    system = patchModule(system, 'e', at(system, 'colorOverLife'), {
      endColor: '#000000',
      endOpacity: 0.25,
    })
    const plan = only(system)
    expect(plan.color).toEqual([4, 4, 4, 0.5])
    expect(plan.fade).toEqual([0, 0, 0, 0.5])
  })

  it('plays a linked input from the value given, then from the parameter', () => {
    let system: ParticleSystem = {
      ...plain(),
      parameters: [{ name: 'Rate', type: 'float', value: 7 }],
    }
    system = linkInput(system, 'e', at(system, 'spawnRate'), 'rate', 'Rate')
    expect(only(system).rate).toBe(7)
    expect(only(system, { Rate: 99 }).rate).toBe(99)
    // A value of the wrong type reads the parameter's own.
    expect(only(system, { Rate: '#ffffff' }).rate).toBe(7)
  })

  it('sizes an automatic capacity from the rate, the lifetime and the bursts', () => {
    let system = addModule(plain(), 'e', { ...newModule('spawnBurst'), count: 30 })
    system = patchModule(system, 'e', at(system, 'spawnRate'), { rate: 100 })
    const plan = only(system)
    // 100 a second over 2 s, plus a burst of 30 alive over the one loop a life spans.
    expect(autoCapacity(plan)).toBe(Math.ceil((200 + 30) * 1.15))
    expect(plan.capacity).toBe(autoCapacity(plan))
  })

  it('keeps a capacity set by hand', () => {
    const system = plain()
    const fixed = { ...system, emitters: [{ ...emitterOf(system, 'e'), capacity: 12 }] }
    expect(only(fixed).capacity).toBe(12)
  })

  it('plans the shape the particles are born in, centred where its offset says', () => {
    const box: ModuleOf<'shapeLocation'> = {
      ...newModule('shapeLocation'),
      boxSize: [4, 0, 2],
      offset: [0, 1, 0],
    }
    expect(only(addModule(plain(), 'e', box)).shape).toEqual({
      kind: 'box',
      size: [4, 0, 2],
      offset: [0, 1, 0],
    })
    const ball: ModuleOf<'shapeLocation'> = { ...box, shape: 'sphere', sphereRadius: 2 }
    expect(only(addModule(plain(), 'e', ball)).shape).toEqual({
      kind: 'sphere',
      radius: 2,
      offset: [0, 1, 0],
    })
    expect(only(plain()).shape).toBeNull()
  })

  it('plans the forces, the kill volume, the collision and the size over life the engine runs', () => {
    const added: ParticleModuleType[] = [
      'drag',
      'windForce',
      'curlNoiseForce',
      'pointAttractionForce',
      'vortexVelocity',
      'killParticlesInVolume',
      'collision',
      'scaleSpriteSize',
    ]
    const system = added.reduce((with_, type) => addModule(with_, 'e', newModule(type)), plain())
    const plan = only(system)
    expect(plan.drag).toBe(1)
    expect(plan.wind).toEqual({ velocity: [2, 0, 0], resistance: 1 })
    expect(plan.vortex?.speed).toBeCloseTo(Math.PI / 2)
    expect(plan.killVolume).toEqual({
      kind: 'box',
      center: [0, 0, 0],
      size: [4, 4, 4],
      invert: true,
    })
    expect(plan.collision?.response).toBe('bounce')
    expect(plan.sizeOverLife).toEqual([
      { at: 0, value: 1 },
      { at: 1, value: 2 },
    ])
    // Nothing of them where no module asks.
    const bare = only(plain())
    expect(bare.drag).toBe(0)
    expect(bare.wind).toBeUndefined()
    expect(bare.collision).toBeUndefined()
  })

  it('plans how the pool is drawn, sorted and spawned at each effects quality', () => {
    let system = patchModule(plain(), 'e', at(plain(), 'spriteRenderer'), {
      drawAs: 'mesh',
      meshShape: 'shard',
      meshFacing: 'velocity',
      sort: 'viewDepth',
      sortPriority: 2,
    })
    system = patchModule(system, 'e', at(system, 'emitterState'), { smoothShare: 0.25 })
    expect(only(system)).toMatchObject({
      drawAs: 'mesh',
      mesh: { shape: 'shard', facing: 'velocity' },
      sort: 'viewDepth',
      sortPriority: 2,
      qualityShare: { smooth: 0.25, balanced: 1, fine: 1, max: 1, cinematic: 1 },
    })
  })

  it('frames the emitter holding the most particles', () => {
    const fire = planSystem(particleTemplate('fire'))
    const flames = framingOf(fire.filter(plan => plan.id === 'flames'))
    expect(framingOf(fire)).toEqual(flames)
    expect(flames.rise).toBeGreaterThan(0)
  })
})

describe('momentOf', () => {
  const shot = (rate: number, bursts: { time: number; count: number }[], size = 1, delay = 0) =>
    // `as`: the moment reads only these of a plan's many fields.
    ({
      rate,
      bursts,
      size,
      maxLifetime: 0.3,
      lifetime: [0.1, 0.3],
      loop: { delay },
    }) as unknown as EmitterPlan

  it('waits for an effect that keeps spawning to fill out, a life at most', () => {
    expect(momentOf([shot(20, [])], 3)).toBeCloseTo(0.3)
    expect(momentOf([shot(20, [])], 0.2)).toBeCloseTo(0.2)
  })

  it('reads the subject: a thin loop under a big burst does not make it steady', () => {
    const moment = momentOf([shot(1, [], 0.01), shot(0, [{ time: 0.1, count: 40 }])], 3)
    expect(moment).toBeCloseTo(0.1 + 0.2 * 0.35)
  })

  it('takes a shot just after the biggest burst of what covers the image', () => {
    const moment = momentOf(
      [shot(0, [{ time: 0.5, count: 900 }], 0.01), shot(0, [{ time: 0.1, count: 40 }])],
      1.2,
    )
    expect(moment).toBeCloseTo(0.1 + 0.2 * 0.35)
  })

  it('waits for a burst that comes late: before it, there is only the floor to see', () => {
    expect(momentOf([shot(0, [{ time: 4.2, count: 9 }])], 1.2)).toBeCloseTo(4.2 + 0.2 * 0.35)
  })

  it('counts the delay its loop waits before anything happens', () => {
    expect(momentOf([shot(20, [], 1, 2)], 3)).toBeCloseTo(2.3)
    expect(momentOf([shot(0, [{ time: 0.5, count: 9 }], 1, 2)], 1.2)).toBeCloseTo(2.5 + 0.2 * 0.35)
  })
})
