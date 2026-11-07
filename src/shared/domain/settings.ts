/**
 * The part of AI Desktop Studio's `shared/domain/settings.ts` the editor carries: the five
 * appearance settings and the handle size of the 3D view (`three.gizmoSize`), with the types,
 * defaults and merge that read them. The other branches of
 * ADS's `Settings` describe its own surfaces; a branch ported later joins `Settings` here, and
 * `mergePartial` picks it up from the defaults on its own.
 */

/**
 * Spelled exactly as ADS spells them — Electron's `nativeTheme.themeSource`, which takes these
 * three words — so a setting reads the same on both sides.
 */
export type Theme = 'dark' | 'light' | 'system'
export type ResolvedTheme = 'dark' | 'light'
export type Density = 'compact' | 'comfortable'

/** The values beside the types: the registry's options and zod both enumerate them from here. */
export const THEMES: readonly Theme[] = ['dark', 'light', 'system']
export const DENSITIES: readonly Density[] = ['comfortable', 'compact']

/**
 * The daisyUI theme names, which are also what `data-theme` carries: daisyUI selects a theme by
 * matching that attribute against the name declared in `index.css`. Written once here so the
 * stylesheet, the renderer that publishes the attribute and the tests all read the same word.
 */
export const THEME_ATTRIBUTE: Record<ResolvedTheme, string> = {
  dark: 'aidesktopstudio-dark',
  light: 'aidesktopstudio-light',
}

/**
 * The bounds of `appearance.fontScale` — ADS's registry entry (`settingsRegistryFirst.ts`),
 * which the screen offers and the validation refuses beyond: the same numbers on both sides.
 */
export const FONT_SCALE = { min: 0.85, max: 1.4, step: 0.05 }

/**
 * The bounds of `three.gizmoSize` — ADS's registry entry (`settingsRegistrySecond.ts`). Up to
 * twice what the object measures: the cap is a CEILING, and somebody working on a small part
 * wants the handles to stand clear of it rather than hug its outline.
 */
export const GIZMO_SIZE = { min: 0.75, max: 2, step: 0.05 }

/** The bounds of `three.snapSurfaceOffset` — ADS's registry entry: up to a metre above. */
export const SURFACE_OFFSET = { min: 0, max: 1, step: 0.01 }

/** Settings the editor keeps for the person, in this browser, whatever project is open. */
export type Settings = {
  appearance: {
    theme: Theme
    density: Density
    /** Overrides `--color-accent`. The theme's own accent when left unset. */
    accent?: string
    /** Multiplies the interface's base size. 1 is what the design was drawn at. */
    fontScale: number
    reduceMotion: boolean
  }
  three: {
    /**
     * How big the transform handles are drawn, as a share of what `TransformControls` calls 1.
     * Their size on SCREEN stays constant whatever the distance — that is the control's own
     * doing, and what every 3D application does — so this is how much of the screen they take.
     */
    gizmoSize: number
    /** The surface snap lays what it drops along the slope it meets (ADS's `snapSurfaceAlign`). */
    snapSurfaceAlign: boolean
    /** Metres what the surface snap lays down floats above the surface. */
    snapSurfaceOffset: number
  }
}

/**
 * The defaults, and the only place they are written: `defaultAt` reads them through a path, so
 * the registry describes settings without restating what they start at. A fresh install is
 * exactly this.
 */
export const DEFAULT_SETTINGS: Settings = {
  appearance: { theme: 'dark', density: 'comfortable', fontScale: 1, reduceMotion: false },
  three: { gizmoSize: 0.75, snapSurfaceAlign: true, snapSurfaceOffset: 0 },
}

export type PartialSettings = { [K in keyof Settings]?: Partial<Settings[K]> }

/**
 * The branches, read off the defaults rather than listed: a section added to `Settings` shows
 * up here on its own, which is what `mergePartial` needs in order not to drop it.
 */
const BRANCHES: readonly (keyof Settings)[] = Object.keys(DEFAULT_SETTINGS).filter(
  (key): key is keyof Settings => key in DEFAULT_SETTINGS,
)

/**
 * Accumulates one write onto another, one branch deep — which is the whole depth of `Settings`.
 *
 * Not the same thing as the store's `merge`, which completes a partial onto a full `Settings`
 * and therefore has the compiler check that no branch is missing. This one accumulates two
 * partials, where an absent branch is normal: it is what an editing buffer is made of.
 */
export function mergePartial(base: PartialSettings, next: PartialSettings): PartialSettings {
  const merged: PartialSettings = { ...base }

  for (const branch of BRANCHES) {
    if (next[branch]) merged[branch] = { ...base[branch], ...next[branch] }
  }

  return merged
}
