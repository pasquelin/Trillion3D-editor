import { describe, expect, it } from 'vitest'
import {
  newEmitter,
  newModule,
  ParticleSystem,
  sortedModules,
  stackProblems,
  emptyParticleSystem,
} from './particleSystem'
import { PARTICLE_TEMPLATES, particleTemplate } from './particleTemplates'

describe('particle system format', () => {
  it.each(PARTICLE_TEMPLATES)('the %s template is a valid system', template => {
    expect(ParticleSystem.safeParse(particleTemplate(template)).success).toBe(true)
  })

  it('gives a fresh copy of a template each time', () => {
    const one = particleTemplate('fire')
    one.emitters[0]?.modules.pop()
    expect(particleTemplate('fire').emitters[0]?.modules.length).toBeGreaterThan(
      one.emitters[0]?.modules.length ?? 0,
    )
  })

  it('refuses an emitter without one of the modules every emitter needs', () => {
    const emitter = newEmitter('e', 'E')
    const bare = { ...emitter, modules: emitter.modules.filter(m => m.type !== 'spriteRenderer') }
    expect(stackProblems(bare)).toEqual(['no spriteRenderer module'])
    expect(ParticleSystem.safeParse(emptyParticleSystem([bare])).success).toBe(false)
  })

  it('refuses a module doubled that an emitter holds once', () => {
    const emitter = newEmitter('e', 'E')
    const doubled = { ...emitter, modules: [...emitter.modules, newModule('spawnRate')] }
    expect(stackProblems(doubled)).toEqual(['more than one spawnRate module'])
  })

  it('accepts several bursts and forces', () => {
    const emitter = newEmitter('e', 'E')
    const many = {
      ...emitter,
      modules: [
        ...emitter.modules,
        newModule('spawnBurst'),
        newModule('spawnBurst'),
        newModule('gravityForce'),
        newModule('gravityForce'),
      ],
    }
    expect(stackProblems(many)).toEqual([])
  })

  it('refuses two user parameters of one name', () => {
    const system = {
      ...emptyParticleSystem([newEmitter('e', 'E')]),
      parameters: [
        { name: 'Rate', type: 'float', value: 1 },
        { name: 'Rate', type: 'float', value: 2 },
      ],
    }
    expect(ParticleSystem.safeParse(system).success).toBe(false)
  })

  it('sorts a stack in stage order, keeping the order of modules of one type', () => {
    const first = { ...newModule('spawnBurst'), time: 1 }
    const second = { ...newModule('spawnBurst'), time: 2 }
    const sorted = sortedModules([
      newModule('spriteRenderer'),
      first,
      newModule('emitterState'),
      second,
    ])
    expect(sorted.map(module => module.type)).toEqual([
      'emitterState',
      'spawnBurst',
      'spawnBurst',
      'spriteRenderer',
    ])
    expect(sorted[1]).toBe(first)
  })
})
