import type { BlendMode } from '@shared/domain/canvasBlend'
import type { PixelDepth } from '@shared/domain/floatPicture'
import { isDialKind, type AdjustmentKind } from './adjustmentParams'
import type { LayerStyleKind, LayerStyles } from './canvasLayers'
import { ADJUSTMENT_KINDS } from './canvasState'
import { heldStyles, STYLE_FIELDS } from './layerStyles'
import type { PictureFilterId } from './pictureFilter'

/**
 * What a float picture (`CanvasState.depth`) takes, and what it refuses: whatever reads tones
 * between 0 and 1 — a table of 256 tones, a formula of light against white, a shader that cuts its
 * result at 1 — would cut its light past 1, which is what a sky's sun is. Said once here: the
 * actions, the menus and the engine read these, and every text naming what a float picture takes
 * lists these lists.
 */

/**
 * The blends whose formula holds past 1: the GPU's own (normal, multiply) and Pixi's passes that
 * only compare or take away (darken, lighten, difference, subtract). Screen, the dodges, the
 * lights and the hue blends are written for tones under 1, and divide and linear dodge cut at 1.
 */
export const FLOAT_BLENDS: readonly BlendMode[] = [
  'normal',
  'multiply',
  'darken',
  'lighten',
  'difference',
  'subtract',
]

const blendsFloat = (blend: BlendMode): boolean => FLOAT_BLENDS.includes(blend)

/** Whether `blend` would cut the light past 1 of a picture of `depth`: a float one's. */
export const blendCutsFloat = (depth: PixelDepth | undefined, blend: BlendMode): boolean =>
  depth !== undefined && !blendsFloat(blend)

/**
 * The style of `after` that would cut the light past 1 of a picture of `depth`, a float one's, by
 * the blend it brings in — one added with it, or its mode changed to it —, or null. Switched on
 * or off, edited otherwise or removed, a style brings none: a picture that came with one is never
 * stuck with it.
 */
export function styleCutsFloat(
  depth: PixelDepth | undefined,
  before: LayerStyles | undefined,
  after: LayerStyles | undefined,
): LayerStyleKind | null {
  if (depth === undefined) return null
  for (const [kind, style] of heldStyles(after)) {
    if (!STYLE_FIELDS[kind].includes('blend') || blendsFloat(style.blend)) continue
    if (before?.[kind]?.blend !== style.blend) return kind
  }
  return null
}

/**
 * The adjustments in light: the dials — exposure a multiplier of linear light, contrast about its
 * middle grey, saturation, temperature —, uncut. Brightness/contrast, levels, curves, invert,
 * posterize and threshold read a table of 256 tones, hue/saturation and black and white cut their
 * colour at 1.
 */
export const gradesFloat = (kind: AdjustmentKind): boolean => isDialKind(kind)

/** Those adjustments, in the order the menu lists them: what every text naming them lists. */
export const FLOAT_GRADES: readonly AdjustmentKind[] = ADJUSTMENT_KINDS.filter(gradesFloat)

/**
 * The filters that average or move light, uncut: the blurs, the mosaic, the offset. Sharpening,
 * noise and the median cut their result at 1; emboss, find edges and high pass draw a relief about
 * middle grey; clouds and the normal map draw tones and directions, not light.
 */
export const FLOAT_FILTERS: readonly PictureFilterId[] = [
  'gaussianBlur',
  'motionBlur',
  'boxBlur',
  'mosaic',
  'offset',
]

export const filtersFloat = (filter: PictureFilterId): boolean => FLOAT_FILTERS.includes(filter)
