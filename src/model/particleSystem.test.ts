import { describe, expect, it } from 'vitest'
import schemaText from '../../public/engine/schema.json?raw'
import {
  EFFECTS_LEVELS,
  newEmitter,
  newModule,
  ParticleSystem,
  sortedModules,
  stackProblems,
  emptyParticleSystem,
} from './particleSystem'
import { PARTICLE_TEMPLATES, particleTemplate } from './particleTemplates'

describe('particle system format', () => {
  it("names the engine's effects quality levels, in its order", () => {
    const { quality } = JSON.parse(schemaText)
    expect(quality.presets.filter((preset: string) => preset !== 'auto')).toEqual(EFFECTS_LEVELS)
  })

  it('reads a renderer and an emitter written before drawing and scalability as they were', () => {
    const { drawAs, sort, sortPriority, ...renderer } = newModule('spriteRenderer')
    const { smoothShare, ...state } = newModule('emitterState')
    // As a file holds it: what it was written without is not there.
    const system: unknown = {
      ...emptyParticleSystem([]),
      emitters: [
        { ...newEmitter('e', 'E'), modules: [state, newModule('initializeParticle'), renderer] },
      ],
    }
    const read = ParticleSystem.parse(system).emitters[0]?.modules
    expect(read?.find(one => one.type === 'spriteRenderer')).toMatchObject({
      drawAs: 'sprite',
      sort: 'none',
      sortPriority: 0,
    })
    expect(read?.find(one => one.type === 'emitterState')).toMatchObject({ smoothShare: 1 })
  })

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
