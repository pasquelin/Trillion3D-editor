import { describe, expect, it } from 'vitest'
import { foliageTypeAssetText, parseFoliageTypeAsset } from '@/model/foliageAsset'
import { DENSITY_RANGE } from './foliageDefaults'
import { FOLIAGE_FAMILIES, FOLIAGE_TEMPLATES, templateSettings } from './foliageTemplates'

describe('the foliage library', () => {
  it('opens on today’s five', () => {
    expect(FOLIAGE_FAMILIES[0]).toEqual({
      id: 'essentials',
      templates: ['default', 'tree', 'bush', 'grass', 'rock'],
    })
  })

  it('lists every template in exactly one family', () => {
    const listed = FOLIAGE_FAMILIES.flatMap(family => family.templates)
    expect([...listed].sort()).toEqual([...FOLIAGE_TEMPLATES].sort())
  })

  it.each(FOLIAGE_TEMPLATES)('%s: the asset file reads back what it holds', template => {
    const settings = templateSettings(template)
    expect(parseFoliageTypeAsset(foliageTypeAssetText(settings))).toMatchObject(settings)
  })

  it.each(FOLIAGE_TEMPLATES)('%s: holds no model until one is given', template => {
    expect(templateSettings(template).mesh).toBe('')
    expect(templateSettings(template, 'Models/Pine/manifest.json').mesh).toBe(
      'Models/Pine/manifest.json',
    )
  })

  it.each(FOLIAGE_TEMPLATES)('%s: its numbers can hold together', template => {
    const { painting, placement, instance } = templateSettings(template)
    expect(painting.density).toBeGreaterThan(0)
    expect(painting.density).toBeLessThanOrEqual(DENSITY_RANGE.max)
    // The closest hexagonal packing of that spacing, per 10 m × 10 m: more could never be placed.
    if (painting.radius > 0)
      expect(painting.density).toBeLessThan(100 / (painting.radius ** 2 * Math.sqrt(3) * 0.5))
    for (const interval of [
      painting.scaleX,
      painting.scaleY,
      painting.scaleZ,
      placement.zOffset,
      placement.groundSlopeAngle,
      placement.height,
      instance.cullDistance,
    ])
      expect(interval.min).toBeLessThanOrEqual(interval.max)
    expect(painting.scaleX.min).toBeGreaterThan(0)
    expect(placement.groundSlopeAngle.max).toBeLessThanOrEqual(90)
    // A type drawn to the horizon is never thinned at some distance: both ends set, or neither.
    expect(instance.cullDistance.min === 0).toBe(instance.cullDistance.max === 0)
  })

  it('keeps what lives in or by the water to its height', () => {
    expect(templateSettings('seaweed').placement.height.max).toBeLessThan(0)
    expect(templateSettings('kelp').placement.height.max).toBeLessThan(0)
    expect(templateSettings('coral').placement.height.max).toBeLessThan(0)
    expect(templateSettings('reeds').placement.height.min).toBeLessThan(0)
    expect(templateSettings('reeds').placement.height.max).toBeGreaterThan(0)
  })

  it('grows scree on the steep alone, and undergrowth in the shade', () => {
    expect(templateSettings('scree').placement.groundSlopeAngle.min).toBeGreaterThanOrEqual(30)
    expect(templateSettings('fern').procedural.canGrowInShade).toBe(true)
    expect(templateSettings('conifer').procedural.canGrowInShade).toBe(false)
  })
})
