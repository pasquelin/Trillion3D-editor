import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schemaText from '../../../public/engine/schema.json?raw'
import { lensFields, lensWaits } from './lensFields'

const schema: EngineSchema = JSON.parse(schemaText)

describe('the lens of the scene’s depth of field', () => {
  it('draws every field the engine’s pass takes but the ones with a row of their own', () => {
    const pass = schema.objectDefaults?.fields?.DepthOfField ?? {}
    const apart = ['enabled', 'focusDistance', 'aperture', 'idle']
    expect(Object.keys(lensFields(schema))).toEqual(
      Object.keys(pass).filter(name => !apart.includes(name)),
    )
  })

  it('takes the bounds and the defaults of the engine', () => {
    const fields = lensFields(schema)
    expect(fields.bladeCount).toMatchObject({ minimum: 4, maximum: 16, default: 5 })
    expect(fields.petzvalExclusionBox).toMatchObject({ default: [0, 0] })
  })

  it('greys on a fresh pass what the swirl, the depth blur and the barrel read', () => {
    expect(Object.keys(lensWaits(schema, {})).sort()).toEqual([
      'barrelRadius',
      'blurByDepthAmount',
      'petzvalExclusionBox',
      'petzvalExclusionRadius',
      'petzvalFalloff',
    ])
  })

  it('frees each field once what it waits on is set', () => {
    const waits = lensWaits(schema, {
      depthBlurRadius: 2,
      petzvalBokeh: -1,
      petzvalExclusionBox: [0.4, 0.4],
      barrelLength: 3,
    })
    expect(waits).toEqual({})
  })

  it('greys the blades while the lens is at its widest, the rounding while the area is flat', () => {
    const waits = lensWaits(schema, {
      aperture: 1.2,
      petzvalBokeh: 1,
      petzvalExclusionBox: [0.4, 0],
    })
    expect(waits).toHaveProperty('bladeCount')
    expect(waits).toHaveProperty('petzvalExclusionRadius')
    expect(waits).not.toHaveProperty('petzvalFalloff')
  })

  it('frees the barrel’s radius under a matte box with a flag', () => {
    expect(lensWaits(schema, { matteBox: [{ length: 2 }] })).not.toHaveProperty('barrelRadius')
  })
})
