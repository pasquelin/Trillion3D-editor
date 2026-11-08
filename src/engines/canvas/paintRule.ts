import { isGroup, isRedrawn, type CanvasState, type Layer } from './canvasState'
import { invert, placementOf } from './layerSpace'

/**
 * Why a stroke or a fill cannot land — the engine's own answer (`paintRefused`), which the actions
 * throw and the menus grey their rows with: one rule, never restated. `paintBusy` is the engine's
 * alone: a stroke under way in the tab, or a surface it has not built yet.
 */
export type PaintRefusal =
  | 'noLayer'
  | 'paintNoPixels'
  | 'paintLocked'
  | 'noMask'
  | 'paintDrawn'
  | 'paintCrushed'
  | 'paintBusy'

/**
 * Whether `layer` of `state` takes paint, on its pixels or on its mask: never a group, nothing
 * padlocked; on its pixels, never an adjustment layer (none of its own) nor a caption or a shape
 * (redrawn whole from their settings, so a stroke on one would be wiped with no step to bring it
 * back); on its mask, one it has; and never through a layer crushed onto a line — by its own scale
 * or by a group's over it, as the engine places it (`placementOf`): painting through a singular map
 * writes NaN over the whole texture.
 */
export function paintRefusal(
  state: Pick<CanvasState, 'layers' | 'width' | 'height'>,
  layer: Layer | null,
  mask = false,
): PaintRefusal | null {
  if (!layer) return 'noLayer'
  if (isGroup(layer)) return 'paintNoPixels'
  if (layer.locked.pixels) return 'paintLocked'
  if (mask && !layer.mask) return 'noMask'
  if (!mask && layer.kind === 'adjustment') return 'paintNoPixels'
  if (!mask && isRedrawn(layer)) return 'paintDrawn'
  return invert(placementOf(state, layer, mask)) ? null : 'paintCrushed'
}
