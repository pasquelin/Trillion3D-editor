import { useMemo } from 'react'
import {
  CUSTOM_DOLLIES,
  CUSTOM_LEFT_DRAGS,
  CUSTOM_ORBITS,
  CUSTOM_PANS,
  FLY_MODES,
  NAVIGATION_PRESETS,
  type CustomNavigation,
  type NavigationPreset,
} from '@shared/domain/navigationPreset'
import { useBindings } from '@/stores/bindings'
import { useDraftValue } from '@/stores/settingsDraft'

/** The staged value if it is one of `values`, else the stored one. */
function pick<T extends string>(values: readonly T[], staged: unknown, stored: T): T {
  return values.find(value => value === staged) ?? stored
}

/**
 * The navigation scheme as it stands, buffer included — AI Desktop Studio's `useStagedNavigation`:
 * a preset chosen in the 3D view section and not yet applied has to reach the shortcuts screen,
 * or its rows show the key of a scheme that is no longer the one being edited.
 */
export function useStagedNavigation(): [NavigationPreset, CustomNavigation] {
  const stored = useBindings(state => state.preset)
  const custom = useBindings(state => state.custom)
  const preset = pick(NAVIGATION_PRESETS, useDraftValue('three.navigationPreset', stored), stored)
  const orbit = pick(
    CUSTOM_ORBITS,
    useDraftValue('three.navigationCustomOrbit', null),
    custom.orbit,
  )
  const pan = pick(CUSTOM_PANS, useDraftValue('three.navigationCustomPan', null), custom.pan)
  const dolly = pick(
    CUSTOM_DOLLIES,
    useDraftValue('three.navigationCustomDolly', null),
    custom.dolly,
  )
  const leftDrag = pick(
    CUSTOM_LEFT_DRAGS,
    useDraftValue('three.navigationCustomLeftDrag', null),
    custom.leftDrag,
  )
  const fly = pick(FLY_MODES, useDraftValue('three.navigationCustomFly', null), custom.fly)

  // Memoised here rather than at the caller: a fresh object per render is a dependency that
  // never settles, and every consumer of this would recompute its merge on every keystroke.
  const staged = useMemo(
    () => ({ orbit, pan, dolly, leftDrag, fly }),
    [orbit, pan, dolly, leftDrag, fly],
  )
  return [preset, staged]
}
