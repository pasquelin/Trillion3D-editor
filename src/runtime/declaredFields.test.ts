import { describe, expect, it } from 'vitest'
import { applyMaterialFields } from './declaredFields'

describe('the material fields the engine only declares', () => {
  it('writes a field the engine reads but does not create, which applyFields refuses', () => {
    const material: Record<string, unknown> = { roughness: 0.5 }
    const refused = applyMaterialFields(
      material,
      {
        translucentDirectionalLightShadowQuality: 0.7,
        roughness: 0.2,
      },
      {},
    )
    expect(material).toEqual({ roughness: 0.2, translucentDirectionalLightShadowQuality: 0.7 })
    expect(refused).toEqual([])
  })

  it('still refuses a name the engine does not know', () => {
    const material: Record<string, unknown> = {}
    expect(applyMaterialFields(material, { nothing: 1 }, {})).toEqual([
      'nothing: not a field of this engine object',
    ])
    expect(material).toEqual({})
  })

  it('takes nothing for a value that is not a number', () => {
    const material: Record<string, unknown> = {}
    applyMaterialFields(material, { translucentDirectionalLightShadowQuality: 'high' }, {})
    expect(material).toEqual({})
  })
})
