import {
  allLayers,
  holdsPixels,
  isGroup,
  layerById,
  isRedrawn,
  showsAdjustments,
  shownLayers,
  type CanvasState,
  type Layer,
} from './canvasState'
import { sameValues } from '@/helpers/objects'
import { invert, NO_MAP, placementOf } from './layerSpace'
import { hasStyles } from './layerStyles'

/**
 * Why a stroke or a fill cannot land — the engine's own answer (`paintRefused`), which the actions
 * throw and the menus grey their rows with: one rule, never restated. `paintBusy` is the engine's
 * alone: a stroke under way in the tab, or a surface it has not built yet. So is `paintNoWebGL`:
 * a page that gave no WebGL 2 has neither the blends nor the passes every write is laid with.
 */
export type PaintRefusal =
  | 'noLayer'
  | 'paintNoPixels'
  /** The magic wand's: what has no pixels of its own has none to read either. */
  | 'readNoPixels'
  | 'paintLocked'
  | 'noMask'
  | 'paintDrawn'
  | 'paintCrushed'
  | 'paintBusy'
  | 'paintNoWebGL'
  /** A float picture (`CanvasState.depth`) on a page that cannot draw its floats. */
  | 'paintNoFloat'
  /**
   * The engine not up to it yet: a layer's pixels not up in its tab — the wand's read, a merge's
   * (`mergeReady`) —, or no renderer at all — a flatten (`flattenReady`), no engine for the port.
   */
  | 'readBusy'
  /** Adjustments drawn into pixels or read as they show, on a page without WebGL 2. */
  | 'gradeNoWebGL'
  /** A merge into a layer whose look depends on what is under it: its blend is not normal. */
  | 'mergeBlend'
  /**
   * A merge into a styled layer whose pixels do not map the picture one to one: its look, drawn in
   * the picture's space, would not go into them exactly.
   */
  | 'mergeStyled'
  /** A normal map's: it reads a layer's colours as height, and a mask holds none. */
  | 'filterMask'
  /** A filter whose shaders did not compile on this GPU: nothing was drawn, nor written. */
  | 'filterBroken'
  /** A filter that reads tones between 0 and 1, on a float picture's light (`filtersFloat`). */
  | 'filterFloat'
  /** A press of the clone stamp or the healing brush before ⌥-click gave it a source. */
  | 'sourceUnset'
  /**
   * The healing brush's source off the layer's pixels at the press: the box its first dab's ring
   * reads there leaves the surface (`CanvasStrokes.openStroke`).
   */
  | 'sourceOff'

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

/**
 * Whether `layer` can be READ as it shows — what the magic wand samples: never a group nor an
 * adjustment layer, which have no pixels of their own, nor a layer crushed onto a line, which
 * shows none. A padlock stops a write, never a read; a caption or a shape reads as drawn.
 */
function readRefusal(
  state: Pick<CanvasState, 'layers' | 'width' | 'height'>,
  layer: Layer,
): PaintRefusal | null {
  if (!holdsPixels(layer)) return 'readNoPixels'
  return invert(placementOf(state, layer)) ? null : 'paintCrushed'
}

/**
 * Whether drawing `layer` runs a grading pass — its shown adjustments, or itself, a shown
 * adjustment layer of the old kind — or the passes of its styles (`LayerStyler`), as much GLSL ES
 * 3.00 as a grading's.
 */
export const runsGrading = (layer: Layer): boolean =>
  layer.kind === 'adjustment' ? layer.visible : showsAdjustments(layer) || hasStyles(layer)

/**
 * Why `layers` cannot be drawn into pixels or read as they show: their grading passes are GLSL ES
 * 3.00, which WebGL 2 alone compiles (`gradesPixels` false). The engine refuses rather than write a
 * layer wrong, and the menus grey the same rows, from the same layers.
 */
export const gradeRefusal = (
  layers: readonly Layer[],
  gradesPixels: boolean,
): PaintRefusal | null => (!gradesPixels && layers.some(runsGrading) ? 'gradeNoWebGL' : null)

/**
 * What a `.psd` draws (`layerPictures`): each layer with pixels of its own, hidden ones too, then
 * the picture as it shows — the composite, groups and adjustment layers of the old kind with it.
 */
export const psdReads = (state: Pick<CanvasState, 'layers'>): Layer[] => [
  ...allLayers(state.layers).filter(holdsPixels),
  ...shownLayers(state.layers).filter(layer => !holdsPixels(layer)),
]

/**
 * Why `aboveIds` — the layers a merge lays, as `mergedOf` takes them — cannot be merged into
 * `belowId` on `state`, as the edit is asked and at every apply (a redo, a jump in the history):
 * - the lower layer gone, or crushed onto a line, with no way back into its pixels — the map
 *   `surfaceMatrix` inverts, a surface being document-sized;
 * - its pixels locked: the merge, and the bake of its look, both write into them;
 * - in another blend than normal: its look depends on what is under it, which the pixels its look
 *   is baked into cannot keep (`keptByMerge`);
 * - styled, but moved, turned or scaled — or in a group that is: its look is drawn in the picture's
 *   space, and goes into its pixels exactly only where they map the picture one to one;
 * - a grading the page cannot compile (`gradesPixels`, the tab's capability, which never changes).
 */
export function mergeRule(
  state: Pick<CanvasState, 'layers' | 'width' | 'height'>,
  belowId: string,
  aboveIds: readonly string[],
  gradesPixels: boolean,
): PaintRefusal | null {
  const below = layerById(state, belowId)
  if (!below) return 'noLayer'
  if (!invert(placementOf(state, below))) return 'paintCrushed'
  if (below.locked.pixels) return 'paintLocked'
  if (below.blend !== 'normal') return 'mergeBlend'
  // To the last digit: a styled layer's look goes into its pixels only exactly.
  if (hasStyles(below) && !sameValues(placementOf(state, below), NO_MAP)) return 'mergeStyled'
  return gradeRefusal([below, ...aboveIds.flatMap(id => layerById(state, id) ?? [])], gradesPixels)
}

/**
 * Why the picture cannot be composed as it shows on `state` — a flatten, a flat export, the
 * scene's live picture: a grading the page cannot compile.
 */
export const composedRule = (
  state: Pick<CanvasState, 'layers'>,
  gradesPixels: boolean,
): PaintRefusal | null => gradeRefusal(shownLayers(state.layers), gradesPixels)

/**
 * Why the colours a selection grows from cannot be read — the magic wand, the quick selection,
 * Image › Grow and Similar: with `sampleAll`, the picture as it is seen (`composedRule`); else
 * `layer` as it shows, a layer with pixels of its own that a map can undo (`readRefusal`), its
 * gradings compiled on WebGL 2 alone. A padlock does not stop a read.
 */
export function colourReadRule(
  state: Pick<CanvasState, 'layers' | 'width' | 'height'>,
  layer: Layer | null,
  sampleAll: boolean,
  gradesPixels: boolean,
): PaintRefusal | null {
  if (sampleAll) return composedRule(state, gradesPixels)
  if (!layer) return 'noLayer'
  return readRefusal(state, layer) ?? gradeRefusal([layer], gradesPixels)
}
