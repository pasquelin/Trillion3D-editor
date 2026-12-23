import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schemaText from '../../../public/engine/schema.json?raw'
import { emptyLevel } from '@/model/factory'
import { settingFacts } from '@/features/settings/gates/settingFacts'
import { focusFields, lensFields, lensWaits } from './lensFields'

const schema: EngineSchema = JSON.parse(schemaText)

/** The waits with the engine's settings as a preset and `set` leave them in force. */
function waitsOf(
  values: Record<string, unknown>,
  set: Record<string, string | number> = {},
  preset = '',
) {
  const { settings } = emptyLevel('Main')
  const engine = { values: set, quality: preset ? { preset } : {} }
  const facts = settingFacts(schema, {
    project: null,
    level: { settings: { ...settings, engine } },
    staged: {},
    hardwareGroups: null,
    lines: {},
    editor: {},
  })
  return lensWaits(schema, values, facts.setting)
}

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
    expect(focusFields(schema).aperture).toMatchObject({ minimum: 1, maximum: 32 })
    expect(fields.petzvalExclusionBox).toMatchObject({ default: [0, 0] })
  })

  it('greys on a fresh pass what the swirl, the depth blur and the barrel read', () => {
    expect(Object.keys(waitsOf({})).sort()).toEqual([
      'barrelRadius',
      'blurByDepthAmount',
      'petzvalExclusionBox',
      'petzvalExclusionRadius',
      'petzvalFalloff',
    ])
  })

  it('frees each field once what it waits on is set', () => {
    const waits = waitsOf({
      depthBlurRadius: 2,
      petzvalBokeh: -1,
      petzvalExclusionBox: [0.4, 0.4],
      barrelLength: 3,
    })
    expect(waits).toEqual({})
  })

  it('greys the blades while the lens is at its widest, the rounding while the area is flat', () => {
    const waits = waitsOf({
      aperture: 1.2,
      petzvalBokeh: 1,
      petzvalExclusionBox: [0.4, 0],
    })
    expect(waits).toHaveProperty('bladeCount')
    expect(waits).toHaveProperty('petzvalExclusionRadius')
    expect(waits).not.toHaveProperty('petzvalFalloff')
  })

  it('frees the barrel’s radius under a matte box with a flag', () => {
    expect(waitsOf({ matteBox: [{ length: 2 }] })).not.toHaveProperty('barrelRadius')
  })

  const FULL = {
    aperture: 4,
    petzvalBokeh: 1,
    petzvalExclusionBox: [0.4, 0.4],
    depthBlurRadius: 2,
    barrelLength: 3,
  }

  // The presets the engine lists (`DEPTH_OF_FIELD_PRESET_LEVELS`): these two gather at the low
  // quality, with no shape of the diaphragm and no recombine.
  it.each(['balanced', 'fine'])('greys what the %s quality draws none of', preset => {
    const need = (name: string) => `details.post.needs.${name}`
    expect(waitsOf(FULL, {}, preset)).toEqual({
      minAperture: need('lensBladesDrawn'),
      bladeCount: need('lensBladesDrawn'),
      petzvalBokeh: need('lensSwirlDrawn'),
      petzvalFalloff: need('lensSwirlDrawn'),
      petzvalExclusionBox: need('lensSwirlDrawn'),
      petzvalExclusionRadius: need('lensSwirlDrawn'),
      barrelRadius: need('lensBarrelDrawn'),
      barrelLength: need('lensBarrelDrawn'),
    })
  })

  it('names the share scattered where it is 0, not a scatter already on', () => {
    const waits = waitsOf(FULL, { depthOfFieldScatterMaxRatio: 0 })
    expect(waits.barrelLength).toBe('details.post.needs.lensBarrelShare')
    expect(waits.barrelRadius).toBe('details.post.needs.lensBarrelShare')
  })

  it('greys nothing at the qualities that draw the whole lens', () => {
    for (const preset of ['max', 'cinematic']) expect(waitsOf(FULL, {}, preset)).toEqual({})
  })

  it('greys every field, the focus and the aperture included, without its quality', () => {
    const waits = waitsOf({ petzvalBokeh: 1 }, { depthOfFieldQuality: 'off' })
    expect(Object.keys(waits).sort()).toEqual(
      ['focusDistance', 'aperture', ...Object.keys(lensFields(schema))].sort(),
    )
    expect(new Set(Object.values(waits))).toEqual(new Set(['engineFields.gates.image.dofOn']))
  })
})
