import { describe, expect, it } from 'vitest'
import { systemPathOf } from './gameEffects'

describe('a script naming a particle system', () => {
  it('takes a project path as it is', () => {
    expect(systemPathOf('FX/Hit.particles.json')).toBe('FX/Hit.particles.json')
  })

  it('finds a bare name in Effects', () => {
    expect(systemPathOf('Sparks')).toBe('Effects/Sparks.particles.json')
  })

  it('completes a path given without its extension', () => {
    expect(systemPathOf('FX/Hit')).toBe('FX/Hit.particles.json')
  })
})
