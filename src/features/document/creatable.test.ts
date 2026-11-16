import { describe, expect, it } from 'vitest'
import { creatablesFor, creatablesOfRole, CREATABLES } from './creatable'

describe('creatablesFor', () => {
  it('puts the kind in front first, and drops none', () => {
    const offered = creatablesFor('script', undefined)

    expect(offered[0]).toBe('script')
    expect([...offered].sort()).toEqual([...CREATABLES].sort())
  })

  // A sky is the sky module's backdrop: nothing of it is made while the project switches it off.
  it('offers no kind of a module the project switched off, even the one in front', () => {
    const offered = creatablesFor('skybox', { sky: false })

    expect(offered).not.toContain('skybox')
    expect([...offered].sort()).toEqual(CREATABLES.filter(kind => kind !== 'skybox').sort())
    expect(creatablesOfRole('skyboxes', { sky: false })).toEqual([])
    expect(creatablesOfRole('skyboxes', undefined)).toEqual(['skybox'])
  })

  // A particle system is the particles' alone: no file of it made while they are off.
  it('offers no particle system while the project switches the particles off', () => {
    expect(creatablesFor('particleSystem', { particles: false })).not.toContain('particleSystem')
    expect(creatablesOfRole('effects', { particles: false })).not.toContain('particleSystem')
    expect(creatablesOfRole('effects', undefined)).toContain('particleSystem')
  })

  // A sequence and an animation graph are the animation's: none made while it is off.
  it('offers no sequence nor animation graph while the project switches the animation off', () => {
    const all = creatablesOfRole(null, undefined)
    const still = creatablesOfRole(null, { animation: false })

    expect(all).toEqual(expect.arrayContaining(['levelSequence', 'animationGraph']))
    expect(still).toEqual(all.filter(kind => kind !== 'levelSequence' && kind !== 'animationGraph'))
  })
})
