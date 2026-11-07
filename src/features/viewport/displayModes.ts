import { z } from 'zod'

/**
 * How the level viewport draws its surfaces — AI Desktop Studio's ten display modes
 * (`shared/domain/sceneViewport.ts`), in its order. The engine's own debug views are another
 * question, asked through `engine.debug { view }` (`world.diagnostic.mode`).
 */
export const DisplayMode = z.enum([
  'shaded',
  'wireframe',
  'both',
  'solid',
  'material',
  'studio',
  'matcap',
  'density',
  'ghost',
  'skeleton',
])

export const DISPLAY_MODES = DisplayMode.options

export type DisplayMode = z.infer<typeof DisplayMode>

/**
 * The modes Trillion3D cannot draw yet, with the i18n key that says why. Greyed in the menu and
 * refused by `viewport.setViewMode`; each one is written down in `docs/fr/ecarts-moteur.md`.
 */
export const DISPLAY_GAPS: Partial<Record<DisplayMode, string>> = {
  skeleton: 'sceneDisplay.skeletonGap',
}

/** The next mode in the list, wrapping — what the display button's own click does. */
export function nextDisplayMode(mode: DisplayMode): DisplayMode {
  const drawn = DISPLAY_MODES.filter(one => DISPLAY_GAPS[one] === undefined)
  return drawn[(drawn.indexOf(mode) + 1) % drawn.length] ?? 'shaded'
}
