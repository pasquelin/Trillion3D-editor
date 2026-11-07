import { describe, expect, it } from 'vitest'
import { drawableLightFields, drawableMaterialFields } from './drawableFields'

describe('a lamp’s engine fields, as the engine can draw them', () => {
  it('give up nits on a bulb with no source, which would stop every frame', () => {
    expect(drawableLightFields('point', { intensityUnits: 'nits' })).toEqual({
      intensityUnits: 'unitless',
    })
    expect(drawableLightFields('spot', { intensityUnits: 'nits', radius: 0 })).toEqual({
      intensityUnits: 'unitless',
      radius: 0,
    })
  })

  it('keep nits on what has an area to shine from', () => {
    const sized = { intensityUnits: 'nits', radius: 0.1 }
    expect(drawableLightFields('point', sized)).toBe(sized)
    const panel = { intensityUnits: 'nits' }
    expect(drawableLightFields('rectArea', panel)).toBe(panel)
  })

  it('keep them where the bulb reads no unit at all', () => {
    const falling = { intensityUnits: 'nits', inverseSquared: false }
    expect(drawableLightFields('point', falling)).toBe(falling)
  })

  it('leave every other unit, and no fields at all, alone', () => {
    const candelas = { intensityUnits: 'candelas' }
    expect(drawableLightFields('point', candelas)).toBe(candelas)
    expect(drawableLightFields('point', undefined)).toBeUndefined()
  })
})

describe('a surface’s engine fields, as the engine can draw them', () => {
  it('blend a transmissive surface normally, any other way stopping every frame', () => {
    expect(drawableMaterialFields({ transmission: 0.5 }, { blending: 'additive' })).toEqual({
      blending: 'normal',
    })
  })

  it('leave a surface that lets nothing through, and a normal blending, alone', () => {
    const additive = { blending: 'additive' }
    expect(drawableMaterialFields({ transmission: 0 }, additive)).toBe(additive)
    expect(drawableMaterialFields({}, additive)).toBe(additive)
    const normal = { blending: 'normal' }
    expect(drawableMaterialFields({ transmission: 0.5 }, normal)).toBe(normal)
    expect(drawableMaterialFields({ transmission: 0.5 }, undefined)).toBeUndefined()
  })
})
