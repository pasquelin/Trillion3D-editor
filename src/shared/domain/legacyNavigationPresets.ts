import type { NavigationPreset } from './navigationPreset'

/**
 * The ids four presets were stored under before they were named after what they do: a browser's
 * saved preference or an agent's call may still carry one. The only place that writes them, read
 * with the editor's other earlier names (`currentNames`).
 */
export const LEGACY_NAVIGATION_PRESETS: Readonly<Record<string, NavigationPreset>> = {
  unreal: 'walkFly',
  unity: 'selectFly',
  blender: 'middleOrbit',
  roblox: 'keyFly',
}
