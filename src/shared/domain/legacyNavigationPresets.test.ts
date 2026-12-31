import { describe, expect, it } from 'vitest'
import { currentPresetId, LEGACY_NAVIGATION_PRESETS } from './legacyNavigationPresets'
import { NAVIGATION_PRESETS } from './navigationPreset'

describe('the former ids of the navigation presets', () => {
  it('each lead to the preset that took their place, in the order of the list', () => {
    expect(Object.keys(LEGACY_NAVIGATION_PRESETS).map(currentPresetId)).toEqual([
      'walkFly',
      'selectFly',
      'middleOrbit',
      'keyFly',
    ])
  })

  it('leave today’s ids, and what is no id, as they came', () => {
    for (const value of [...NAVIGATION_PRESETS, 'toString', 3, undefined])
      expect(currentPresetId(value)).toBe(value)
  })
})
