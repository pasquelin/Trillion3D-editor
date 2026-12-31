import type { NavigationPreset } from './navigationPreset'

/**
 * The ids four presets were stored under before they were named after what they do: a browser's
 * saved preference or an agent's call may still carry one. The only place that writes them.
 */
export const LEGACY_NAVIGATION_PRESETS: Readonly<Record<string, NavigationPreset>> = {
  unreal: 'walkFly',
  unity: 'selectFly',
  blender: 'middleOrbit',
  roblox: 'keyFly',
}

/** A preset's id of today for one of before; anything else as it came, for the schema to judge. */
export const currentPresetId = (value: unknown): unknown =>
  typeof value === 'string' && Object.hasOwn(LEGACY_NAVIGATION_PRESETS, value)
    ? LEGACY_NAVIGATION_PRESETS[value]
    : value
