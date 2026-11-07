import { describe, expect, it } from 'vitest'
import { ParticleSystem, type ParticleEmitter } from '@/model/particleSystem'
import { PARTICLE_FAMILIES, PARTICLE_TEMPLATES, particleTemplate } from '@/model/particleTemplates'

/**
 * One pool per birthplace: past a dozen each costs about 0.08 ms of GPU, whatever it holds
 * (`docs/fr/ecarts-moteur.md`, Particules). Weather spreads over many places; nothing goes past this.
 */
const POOL_BUDGET = 32

const poolsOf = (emitter: ParticleEmitter): number =>
  emitter.modules.reduce(
    (pools, module) => (module.type === 'shapeLocation' ? module.points : pools),
    1,
  )

describe('the particle library', () => {
  it('lists each template once, in one family', () => {
    const listed = PARTICLE_FAMILIES.flatMap(family => family.templates)
    expect(new Set(listed).size).toBe(listed.length)
    expect(listed.length).toBe(PARTICLE_TEMPLATES.length)
  })

  it('holds no system twice under two names', () => {
    const said = PARTICLE_TEMPLATES.map(template => JSON.stringify(particleTemplate(template)))
    expect(new Set(said).size).toBe(said.length)
  })

  it('opens on the essentials', () => {
    expect(PARTICLE_FAMILIES[0]?.id).toBe('essentials')
  })

  it.each(PARTICLE_TEMPLATES.map(template => [template]))(
    '%s is a system the engine can play',
    template => {
      const system = particleTemplate(template)
      expect(() => ParticleSystem.parse(system)).not.toThrow()
      const ids = system.emitters.map(emitter => emitter.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(
        system.emitters.reduce((sum, emitter) => sum + poolsOf(emitter), 0),
      ).toBeLessThanOrEqual(POOL_BUDGET)
      for (const emitter of system.emitters)
        for (const module of emitter.modules) {
          if (module.type === 'initializeParticle')
            expect(module.lifetimeMax).toBeGreaterThanOrEqual(module.lifetimeMin)
          if (module.type === 'addVelocityInCone')
            expect(module.speedMax).toBeGreaterThanOrEqual(module.speedMin)
        }
    },
  )

  it('links only parameters a system declares', () => {
    for (const template of PARTICLE_TEMPLATES) {
      const system = particleTemplate(template)
      const declared = new Set(system.parameters.map(parameter => parameter.name))
      for (const emitter of system.emitters)
        for (const module of emitter.modules)
          for (const parameter of Object.values(module.links ?? {}))
            expect(declared, `${template} links ${parameter}`).toContain(parameter)
    }
  })
})
