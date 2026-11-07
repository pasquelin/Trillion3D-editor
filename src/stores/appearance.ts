import { create } from 'zustand'
import { z } from 'zod'
import { HEX_COLOR } from '@shared/domain/color'
import { readStoredJson, writeStored } from '@/helpers/storage'
import {
  DEFAULT_SETTINGS,
  DENSITIES,
  FONT_SCALE,
  GIZMO_SIZE,
  SURFACE_OFFSET,
  THEMES,
  type PartialSettings,
  type Settings,
} from '@shared/domain/settings'

/**
 * Where the settings are kept: this browser, for every project — as the language is
 * (`t3d-editor.language`). AI Desktop Studio keeps them in its main process, which every window
 * replicates; here the page holds them, and another tab of the editor is the other window.
 */
const SETTINGS_KEY = 't3d-editor.settings'

// ADS's `main/settings/validation.ts`, appearance branch. Built from the shared unions, never
// retyped: a hand-copied list silently stops accepting what the screen offers.
const hexColor = z.string().regex(HEX_COLOR)

const appearance = z.object({
  theme: z.enum(THEMES).optional(),
  density: z.enum(DENSITIES).optional(),
  accent: hexColor.optional(),
  // Not `.int()`: this one is a slider with a 0.05 step.
  fontScale: z.number().min(FONT_SCALE.min).max(FONT_SCALE.max).optional(),
  reduceMotion: z.boolean().optional(),
})

// ADS's `three` branch, for the leaves the editor carries.
const three = z.object({
  gizmoSize: z.number().min(GIZMO_SIZE.min).max(GIZMO_SIZE.max).optional(),
  snapSurfaceAlign: z.boolean().optional(),
  snapSurfaceOffset: z.number().min(SURFACE_OFFSET.min).max(SURFACE_OFFSET.max).optional(),
})

const partialSettings = z.object({ appearance: appearance.optional(), three: three.optional() })

/** Validates what a screen writes. Throws: an out-of-bounds write must not be persisted. */
function parsePartialSettings(value: unknown): PartialSettings {
  return partialSettings.parse(value)
}

/**
 * Validates what the storage holds. A hand-edited or corrupted value falls back to the defaults
 * rather than propagating `theme: 'purple'` into the whole interface.
 */
function salvagePartialSettings(value: unknown): PartialSettings {
  const parsed = partialSettings.safeParse(value)
  return parsed.success ? parsed.data : {}
}

/** A partial completed onto full settings — ADS's `mergedSettings`, one branch deep. */
function mergedSettings(base: Settings, partial: PartialSettings): Settings {
  return {
    appearance: { ...base.appearance, ...partial.appearance },
    three: { ...base.three, ...partial.three },
  }
}

function stored(): Settings {
  return mergedSettings(DEFAULT_SETTINGS, salvagePartialSettings(readStoredJson(SETTINGS_KEY)))
}

type SettingsState = {
  settings: Settings
  /** Follows the changes another tab of the editor makes. Returns the unsubscribe. */
  connect: () => Promise<() => void>
  write: (partial: PartialSettings) => Promise<void>
}

/**
 * The person's settings — ADS's `useSettings`, under the same name and shape so what is ported
 * from it (`useAppearance`, the settings pages) reads it unchanged. Five appearance settings for
 * now: theme, density, accent, text scale and reduced motion; and the 3D view's handle size.
 */
export const useSettings = create<SettingsState>()((set, get) => ({
  settings: stored(),

  connect: async () => {
    // Another tab wrote: the `storage` event is what ADS's `settings.onChange` broadcast is here.
    const follow = (event: StorageEvent): void => {
      if (event.key === SETTINGS_KEY) set({ settings: stored() })
    }
    window.addEventListener('storage', follow)
    set({ settings: stored() })
    return () => window.removeEventListener('storage', follow)
  },

  write: async partial => {
    const settings = mergedSettings(get().settings, parsePartialSettings(partial))
    writeStored(SETTINGS_KEY, JSON.stringify(settings))
    set({ settings })
  },
}))
