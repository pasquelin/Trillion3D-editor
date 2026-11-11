import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import { readsHeight, type PictureFilterId } from '@/engines/canvas/pictureFilter'
import {
  blendCutsFloat,
  filtersFloat,
  FLOAT_BLENDS,
  FLOAT_FILTERS,
  FLOAT_GRADES,
  gradesFloat,
} from '@/engines/canvas/floatRules'
import type { AdjustmentKind } from '@/engines/canvas/adjustmentParams'
import type { BlendMode } from '@shared/domain/canvasBlend'
import {
  carriesAdjustments,
  canRemoveLayers,
  holdsAdjustments,
  holdsPixels,
  IDENTITY,
  isGroup,
  layerBelow,
  layerById,
  pickedInOrder,
  shownLayers,
  wearsStyles,
  type CanvasState,
  type Layer,
  type LayerStyleKind,
  type VectorPath,
} from '@/engines/canvas/canvasState'
import {
  groupRelooks,
  mergeDownRelooks,
  mergedOf,
  mergeRelooks,
  ungroupRelooks,
} from '@/engines/canvas/commandsStructure'
import { enclosesSomething } from '@/engines/canvas/vectorPath'
import type { PaintSurface } from '@/engines/canvas/canvasEngineSupport1'
import {
  composedRule,
  gradeRefusal,
  mergeRule,
  paintRefusal,
  psdReads,
  colourReadRule,
  runsGrading,
  type PaintRefusal,
} from '@/engines/canvas/paintRule'
import { hasStyles } from '@/engines/canvas/layerStyles'
import { selectsWith } from '@/engines/canvas/canvasTool'
import { sameSize, type Size } from '@/engines/core/geometry'
import { sameValues } from '@/helpers/objects'
import { RefusalForPerson } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import {
  activeOf,
  cropFrameOf,
  filteringOf,
  pickedAdjustmentOf,
  picksOf,
  selectionOf,
  toolOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import { canvasHost, gradesPixelsAt } from './canvasHosts'
import { FILTER_WORDS } from './components/filterWords'
import { ADJUSTMENT_WORDS, BLEND_NAMES } from './components/layerWords'
import { useFilterMemory } from './filterMemory'
import { MAX_PICTURE_SIDE, tooLarge } from './imageFiles'
import { engineToolOf } from './imageTools'
import { sizeWanted } from './pictureSize'
import type { AiEdit } from './aiEdits'

/**
 * Why an edit of the stack cannot run, each rule written once: the action throws it, and the Image
 * menu and the Layers menu grey their row with it — a row offered is a row whose action runs, and
 * its key does nothing when it is greyed (`commandAnswer`).
 */
type LayerRefusal =
  | PaintRefusal
  | 'mergeNone'
  | 'mergeNoPixels'
  | 'maskTaken'
  | 'maskless'
  | 'noSelection'
  | 'noCropFrame'
  | 'noGuides'
  | 'sizeRange'
  | 'sizeSame'
  | 'positionLocked'
  | 'flat'
  | 'removeLast'
  | 'notGroup'
  | 'mergeKind'
  | 'adjustNone'
  | 'noAdjustment'
  | 'ungroupLook'
  | 'mergeLook'
  | 'groupLook'
  | 'mergeHidden'
  | 'mergeCrushed'
  | 'mergeLocked'
  | 'noLastFilter'
  | 'noFilterSet'
  | 'styleless'
  | 'styleOn'
  | 'unstyled'
  | 'styleMissing'
  | 'noPath'
  | 'noSubpath'
  | 'pathOpen'
  | 'pathPoint'
  | 'noSlice'
  | 'noSlices'
  | 'nothingFolds'
  | 'floatBlend'
  | 'floatGrade'
  | 'floatExport'
  | 'floatAi'
  | 'upscaleFull'
  | 'sendNoPixels'

/** What a menu's tooltip says of each, in the words of what to do first. */
export const REFUSAL_KEYS: Record<LayerRefusal, string> = {
  noLayer: 'layers.noActive',
  mergeNone: 'layers.mergeDownNone',
  mergeNoPixels: 'layers.mergeDownPixels',
  paintLocked: 'layers.paintLocked',
  paintDrawn: 'layers.paintDrawn',
  paintNoPixels: 'layers.paintNoPixels',
  readNoPixels: 'layers.readNoPixels',
  paintCrushed: 'layers.paintCrushed',
  paintBusy: 'layers.paintBusy',
  paintNoWebGL: 'layers.paintNoWebGL',
  paintNoFloat: 'layers.paintNoFloat',
  readBusy: 'layers.readBusy',
  noMask: 'layers.noMask',
  maskTaken: 'layers.maskTaken',
  maskless: 'layers.maskless',
  noSelection: 'imageMenu.needs.selection',
  noCropFrame: 'imageMenu.needs.cropFrame',
  noGuides: 'imageMenu.needs.guides',
  // Only Double can pass the largest side, and only Half can leave a picture as it is (1 × 1).
  sizeRange: 'imageMenu.needs.room',
  sizeSame: 'imageMenu.needs.sameSize',
  positionLocked: 'layers.moveLocked',
  flat: 'layers.flatAlready',
  removeLast: 'layers.removeLast',
  notGroup: 'layers.ungroupNone',
  mergeKind: 'layers.mergeKind',
  adjustNone: 'adjustment.noneOn',
  noAdjustment: 'adjustment.noneSelected',
  ungroupLook: 'layers.ungroupLook',
  mergeLook: 'layers.mergeLook',
  groupLook: 'layers.groupLook',
  mergeHidden: 'layers.mergeHidden',
  mergeCrushed: 'layers.mergeCrushed',
  mergeLocked: 'layers.mergeLocked',
  mergeBlend: 'layers.mergeBlend',
  mergeStyled: 'layers.mergeStyled',
  gradeNoWebGL: 'layers.gradeNoWebGL',
  filterMask: 'imageFilter.needs.pixels',
  filterBroken: 'imageFilter.needs.shader',
  sourceUnset: 'imageTools.sourceUnset',
  sourceOff: 'imageTools.healOff',
  noLastFilter: 'imageFilter.needs.last',
  noFilterSet: 'imageFilter.needs.pending',
  styleless: 'layers.styleless',
  styleOn: 'layers.styleOn',
  unstyled: 'layers.unstyled',
  styleMissing: 'layers.styleMissing',
  noPath: 'imageMenu.needs.path',
  noSubpath: 'imageMenu.needs.subpath',
  pathOpen: 'imageMenu.needs.pathInside',
  pathPoint: 'imageMenu.needs.pathSegment',
  noSlice: 'imageMenu.needs.slice',
  noSlices: 'imageMenu.needs.slices',
  nothingFolds: 'layers.nothingToFold',
  filterFloat: 'imageFilter.needs.float',
  floatBlend: 'layers.floatBlend',
  floatGrade: 'adjustment.floatRefused',
  floatExport: 'imageMenu.needs.bytes',
  floatAi: 'imageAi.needs.float',
  upscaleFull: 'imageAi.needs.upscaleRoom',
  sendNoPixels: 'imageAi.needs.pixels',
}

/** Why an edit of several layers cannot run, and whom it names: one of them, all, or none. */
type Refused = { refusal: LayerRefusal; layer: Layer | readonly Layer[] | null }

/** No layer to act on: what every rule of one layer or of several answers first. */
const NO_LAYER: Refused = { refusal: 'noLayer', layer: null }

/** What a tooltip says of a refusal, in the words of what to do first. */
export const refusalTip = (refused: Refused): string => refusalWords(refused.refusal)

/**
 * What a float picture takes, in the person's words, as the refusals of one list it: its blends,
 * its adjustments, its filters — read off the lists the rules hold (`floatRules.ts`).
 */
const FLOAT_TAKES: Partial<Record<LayerRefusal, () => string[]>> = {
  floatBlend: () => FLOAT_BLENDS.map(blend => i18n.t(BLEND_NAMES[blend])),
  floatGrade: () => FLOAT_GRADES.map(kind => i18n.t(ADJUSTMENT_WORDS[kind].label)),
  filterFloat: () => FLOAT_FILTERS.map(filter => i18n.t(FILTER_WORDS[filter].name)),
}

/**
 * A refusal in the person's words: what a float picture takes listed in its language, and the
 * largest side a picture can have (`max`), which the size refusal names.
 */
export function refusalWords(refusal: LayerRefusal): string {
  const takes = FLOAT_TAKES[refusal]?.()
  const names = takes && new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(takes)
  return i18n.t(REFUSAL_KEYS[refusal], { max: MAX_PICTURE_SIDE, ...(names ? { names } : {}) })
}

/** How the panel and its agent name several layers: « Ink, Wall ». */
export const namesOf = (layers: readonly Layer[]): string =>
  layers.map(layer => layer.name).join(', ')

/** Who a refusal names: a layer, the set (« A, B »), or the picture. */
export const nameOf = (layer: Layer | readonly Layer[] | null): string =>
  layer === null ? 'The picture' : 'name' in layer ? layer.name : namesOf(layer)

/**
 * How long an agent's stroke or fill waits for the hand to let go of the tab (`handsFree`) before
 * it is refused: a drag by hand is seconds long, and the call lands once it ends.
 */
export const GESTURE_WAIT = 30_000

/** What an agent reads when the action refuses: the same reason, naming the layer. */
export function refusalText(refusal: LayerRefusal, layer: Layer | readonly Layer[] | null): string {
  const name = nameOf(layer)
  const said: Record<LayerRefusal, string> = {
    noLayer: 'The picture has no active layer: name one with layerId, or select one',
    mergeNone: `${name} has no layer under it at its level: nothing to merge into`,
    mergeNoPixels: `${name} or the layer under it is a group or an adjustment layer: only layers with pixels of their own merge`,
    paintLocked: `${name}’s pixels are locked: unlock them to paint`,
    paintDrawn: `${name} is a text or a shape layer, drawn from its settings: paint on a pixel layer`,
    paintNoPixels: `${name} is a group or an adjustment layer, with no pixels of its own to paint`,
    readNoPixels: `${name} is a group or an adjustment layer, with no pixels of its own to select a colour from`,
    paintCrushed: `${name}, or a group it is in, is scaled to nothing on one side: its pixels cannot be reached until both have a width and a height again`,
    paintBusy: `Nothing was painted on ${name}: a gesture by hand in its tab was still under way after ${GESTURE_WAIT / 1000} s, or its pixels were not read yet`,
    paintNoWebGL: `Nothing was painted on ${name}: the browser of its tab gave the image editor no WebGL 2, which every stroke and fill is laid with — turn hardware acceleration on, or use a browser with WebGL 2`,
    paintNoFloat: `Nothing was painted on ${name}: its picture holds floats (.hdr, .exr), and the browser of its tab cannot draw them — WebGL 2 with float colour buffers (EXT_color_buffer_float), and for full floats their blending and filtering (EXT_float_blend, OES_texture_float_linear); written in bytes, its light past 1 would be lost`,
    readBusy: `No colour was read on ${name}: its pixels were not up in its tab yet — try again in a moment`,
    noMask: `${name} has no mask: add one first (image.addMask)`,
    maskTaken: `${name} already has a mask: change it, or delete it first`,
    maskless: `${name} is a group or an adjustment layer: only pixel, text and shape layers take a mask`,
    noSelection: 'Nothing is selected: select a region first (image.select)',
    noCropFrame:
      'No crop frame is drawn: draw one with the crop tool first (image.crop also takes x, y, width and height)',
    noGuides: `${name} has no guide: pull one off a ruler first`,
    sizeRange: `That size is outside what a picture holds: 1 to ${MAX_PICTURE_SIDE} pixels a side`,
    sizeSame: `${name} already is that size: nothing would change`,
    positionLocked: `${name}’s position is locked: unlock it, or leave it out of the layers moved`,
    flat: 'The picture already is one plain layer: there is nothing to flatten',
    removeLast: `Deleting ${name} would leave no layer to paint on: a picture keeps at least one`,
    notGroup: `${name} is not a group: only groups are taken apart`,
    mergeKind: `${name} is a group or an adjustment layer: only pixel, text and shape layers merge`,
    adjustNone: `${name} is an adjustment layer, a grading itself: add the adjustment to a pixel, text or shape layer, or to a group`,
    noAdjustment:
      'No adjustment of a layer is selected: name one with layerId and adjustmentId (image.get lists each layer’s adjustments), or select one in the Layers panel',
    ungroupLook: `${name} changes how its layers are seen — its shown adjustments, its opacity, blend or mask, an adjustment layer inside it, or its being hidden: taken apart, the picture would change — make it neutral first (image.setLayer, image.removeAdjustment, image.removeLayer)`,
    mergeLook: `${name}: these layers are not seen the same way — through a group’s adjustments, opacity, blend, mask or visibility, an adjustment layer, or a clip — or would not be where the merged layer would land: merged, the picture would change — merge layers seen the same way, or change what sets them apart first`,
    groupLook: `${name}: these layers are not seen the same way — through a group’s adjustments, opacity, blend, mask or visibility, an adjustment layer, or a clip — or would not be where the new group would go: grouped, the picture would change — group layers seen the same way, or change what sets them apart first`,
    mergeHidden: `${name}: a merge takes shown layers only, two at least — a hidden one never goes into it, nor leaves the stack unseen; show it first (image.setLayer visible)`,
    mergeCrushed: `${name}, the layer the merge draws into, or a group it is in, is scaled to nothing on one side: give it back a width and a height first (image.setLayer scaleX, scaleY)`,
    mergeLocked: `${name}, the layer the merge draws into, has its pixels locked: unlock them first (image.setLayer locked)`,
    mergeBlend: `${name}, the layer the merge draws into, is in a blend other than normal: how it looks depends on what is under it, which its pixels cannot keep — set its blend to normal first (image.setLayer blend)`,
    mergeStyled: `${name}, the layer the merge draws into, wears styles but is moved, turned or scaled, or in a group that is: its styles are drawn in the picture’s own space, and go into its pixels exactly only where they lie one to one over it — put it back in place first (image.setLayer x 0, y 0, rotation 0, scaleX 1, scaleY 1, and the same for its groups), or remove its styles (image.removeLayerStyle)`,
    gradeNoWebGL: `${name} carries adjustments or layer styles, which the browser of its tab cannot draw into pixels nor read as they show: it gave the image editor no WebGL 2 — turn hardware acceleration on, or use a browser with WebGL 2`,
    filterMask: `${name}’s mask is being painted: a normal map reads a layer’s colours as height, and a mask holds greys — paint the layer’s pixels (image.setTool mask: false), or name the layer (layerId)`,
    noLastFilter: 'No filter has been applied yet: apply one first (image.applyFilter)',
    noFilterSet: 'No filter is being set on this picture: start one first (image.showFilter)',
    filterBroken: `${name} was left as it was: this filter’s shaders did not compile on this GPU (the console says why)`,
    styleless: `${name} is a group or an adjustment layer: only pixel, text and shape layers wear styles`,
    styleOn: `${name} already draws that style: set its fields with image.setLayerStyle`,
    unstyled: `${name} has no style: add one first (image.setLayerStyle)`,
    styleMissing: `${name} has no such style: image.get lists each layer’s styles`,
    noPath:
      'No vector path is active: draw one with the pen (image.setTool pen), make one (image.addPath), or choose one (image.selectPath; image.get lists paths)',
    noSubpath:
      'The pen draws no subpath in this picture’s tab: there is none to end — a path is made whole by call (image.addPath, image.setPath)',
    pathOpen:
      'The path encloses nothing: it needs a subpath of three anchors at least — a closed one, or an open one its fill closes',
    pathPoint: 'The path has no segment: it needs a subpath of two anchors at least',
    noSlice:
      'No slice is chosen: draw one with the slice tool, or choose one (image.selectSlice; image.get lists slices)',
    noSlices: 'The picture has no slice: draw one with the slice tool, or add one (image.addSlice)',
    nothingFolds: `${name} has nothing to fold: only a group, or a layer carrying adjustments or styles, folds`,
    filterFloat: `${name} holds light in floats (a .hdr or .exr picture): this filter reads tones between 0 and 1 and would cut the light past 1 — on a float picture, use ${FLOAT_FILTERS.join(', ')}`,
    floatBlend: `${name} is in a picture of floats (.hdr, .exr): this blend reads tones between 0 and 1 and would cut the light past 1 — use ${FLOAT_BLENDS.join(', ')}`,
    floatGrade: `${name} is in a picture of floats (.hdr, .exr): this adjustment reads tones between 0 and 1 and would cut the light past 1 — use ${FLOAT_GRADES.join(', ')} (exposure in stops, on the light itself)`,
    floatExport:
      'This picture holds light in floats (.hdr, .exr): a PNG, JPEG, WebP or PSD holds bytes and would cut the light past 1 — save it as it is (image.save)',
    floatAi:
      'This picture holds light in floats (.hdr, .exr): the models take and give pictures in bytes, which would cut its light past 1 — hand them a picture of bytes (.png, .jpg, .webp)',
    upscaleFull: `The picture is already ${MAX_PICTURE_SIDE} pixels on a side, the largest a picture has: an upscale has no room left to add a pixel`,
    sendNoPixels: `${name} is a group or an adjustment layer, with no pixels of its own to hand a model: arm a pixel, text or shape layer, or hand the whole picture (from: picture)`,
    sourceUnset: `Nothing was painted on ${name}: the clone stamp and the healing brush copy from a source, and none was given — give one (source)`,
    sourceOff: `Nothing was healed on ${name}: at the first point, the healing brush reads its source — the brush’s disc and the ring of pixels just around it — and there it leaves ${name}’s pixels; give a source further from the layer’s edges, where the brush and its ring lie wholly on the layer, best a clean place with the same texture as the flaw’s`,
  }
  return said[refusal]
}

/**
 * The refusal as an action throws it: naming whom for the agent, and in the person's words, as its
 * greyed row says it (`refusalWords`) — a refusal of a press by hand reaches them translated.
 */
export const refusalError = (
  refusal: LayerRefusal,
  layer: Layer | readonly Layer[] | null,
): RefusalForPerson => new RefusalForPerson(refusalText(refusal, layer), [refusalWords(refusal)])

/**
 * The refusal, thrown as an action answers it; nothing when the rule lets it run — and past the
 * call, the caller's value is known not to be a refusal.
 */
export function throwRefusal(
  refusal: LayerRefusal | null,
  layer: Layer | readonly Layer[] | null,
): asserts refusal is null {
  if (refusal) throw refusalError(refusal, layer)
}

/** The same for a rule of several layers. */
const throwRefused = (refused: Refused | null): void =>
  throwRefusal(refused?.refusal ?? null, refused?.layer ?? null)

/** A rule of the one layer acted on, naming it when it refuses. */
const naming = (layer: Layer | null, refusal: LayerRefusal | null): Refused | null =>
  refusal && { refusal, layer }

/** The first of `layers` a rule of one layer refuses — the one a refusal of several names. */
function firstRefused(
  layers: readonly Layer[],
  rule: (layer: Layer) => LayerRefusal | null,
): Refused | null {
  if (layers.length === 0) return NO_LAYER
  for (const layer of layers) {
    const refusal = rule(layer)
    if (refusal) return { refusal, layer }
  }
  return null
}

/** Duplicating and grouping: any layers, wherever they hang — one at least. */
const someLayers = (layers: readonly Layer[]): Refused | null =>
  layers.length > 0 ? null : NO_LAYER

/** `image.removeLayer`: never the last layer with pixels to paint on, however many go. */
function removeRefusal(
  state: Pick<CanvasState, 'layers'>,
  layers: readonly Layer[],
): Refused | null {
  if (layers.length === 0) return NO_LAYER
  return canRemoveLayers(state.layers, layers) ? null : { refusal: 'removeLast', layer: layers }
}

/**
 * `image.mergeDown`: one layer, into the one under it at its level, both shown, with pixels of
 * their own; several, the shown ones into one, each with pixels of its own, at least two shown —
 * then the merge's own rules, as its command reads them (`mergeRule`, `mergeRelooks`).
 */
function mergeRowRefusal(
  path: string,
  state: CanvasState,
  layers: readonly Layer[],
): Refused | null {
  const [layer, ...others] = layers
  if (layer && others.length === 0) {
    const below = layerBelow(state.layers, layer.id)
    if (!below) return { refusal: 'mergeNone', layer }
    if (!holdsPixels(layer) || !holdsPixels(below)) return { refusal: 'mergeNoPixels', layer }
    const relooks = mergeDownRelooks(state, layer.id)
    if (relooks === null) return { refusal: 'mergeHidden', layer: [below, layer] }
    if (relooks) return { refusal: 'mergeLook', layer: [below, layer] }
    return mergeRuled(path, state, below, [layer])
  }
  const kind = firstRefused(layers, one => (holdsPixels(one) ? null : 'mergeKind'))
  if (kind) return kind
  const ids = layers.map(one => one.id)
  const [bottom, ...above] = mergedOf(state, ids)
  if (!bottom || above.length === 0) return { refusal: 'mergeHidden', layer: layers }
  if (mergeRelooks(state, ids)) return { refusal: 'mergeLook', layer: layers }
  return mergeRuled(path, state, bottom, above)
}

/** What the merge's rule refuses of the lower layer alone, which it names, in the merge's words. */
const OF_BELOW: Partial<Record<PaintRefusal, LayerRefusal>> = {
  paintCrushed: 'mergeCrushed',
  paintLocked: 'mergeLocked',
  mergeBlend: 'mergeBlend',
}

/**
 * The merge's own rule (`mergeRule`) of the shown layers it draws, `below` the one the others are
 * drawn into: refused for what that one is — crushed, locked, in another blend —, it alone is
 * named.
 */
function mergeRuled(
  path: string,
  state: CanvasState,
  below: Layer,
  above: readonly Layer[],
): Refused | null {
  const ids = above.map(one => one.id)
  const refusal = mergeRule(state, below.id, ids, gradesPixelsAt(path))
  const ofBelow = refusal && OF_BELOW[refusal]
  return ofBelow ? { refusal: ofBelow, layer: below } : ruled(refusal, [below, ...above])
}

/** `image.groupLayers`: some layers, gathered where the topmost stands, none regraded. */
function groupRefusal(state: CanvasState, layers: readonly Layer[]): Refused | null {
  const some = someLayers(layers)
  if (some) return some
  const ids = layers.map(one => one.id)
  return groupRelooks(state, ids) ? { refusal: 'groupLook', layer: layers } : null
}

/**
 * A pure rule's refusal (`mergeRule`, `composedRule`, `gradeRefusal`) as a row's, naming the
 * layers that grade when grading is the reason, else `layers`.
 */
function ruled(refusal: PaintRefusal | null, layers: readonly Layer[]): Refused | null {
  if (!refusal) return null
  const named = refusal === 'gradeNoWebGL' ? layers.filter(runsGrading) : layers
  return { refusal, layer: named.length === 1 ? (named[0] ?? null) : named }
}

/**
 * `image.addMask`: a layer the engine masks (pixels, a caption, a shape — not a group nor an
 * adjustment layer), without one yet.
 */
function addMaskRefusal(layer: Layer | null): LayerRefusal | null {
  if (!layer) return 'noLayer'
  if (!holdsPixels(layer)) return 'maskless'
  return layer.mask ? 'maskTaken' : null
}

/** `image.addAdjustment`: a layer that draws, which its adjustment grades (`holdsAdjustments`). */
const addAdjustmentRefusal = (layer: Layer | null): LayerRefusal | null =>
  !layer ? 'noLayer' : holdsAdjustments(layer) ? null : 'adjustNone'

/** What a key or a button aimed at « the selected adjustment » needs: one picked in the panel. */
const pickedAdjustmentRefusal = (path: string, state: CanvasState): LayerRefusal | null =>
  pickedAdjustmentOf(useCanvasViews.getState(), path, state) ? null : 'noAdjustment'

/** What changes a mask — its switches, deleting it, showing it alone, painting it: needs one. */
export const maskRefusal = (layer: Layer | null): LayerRefusal | null =>
  !layer ? 'noLayer' : layer.mask ? null : 'noMask'

/** `image.setLayerStyle`: a layer with pixels of its own — a group or an adjustment wears none. */
export const styleRefusal = (layer: Layer | null): LayerRefusal | null =>
  !layer ? 'noLayer' : holdsPixels(layer) ? null : 'styleless'

/**
 * A style asked for with nothing else — Image › Layer styles: added, or switched on; where it is
 * drawn already there is nothing to do, and its row in the Layers panel is where it is set.
 */
const addStyleRefusal = (layer: Layer | null, kind: LayerStyleKind): LayerRefusal | null =>
  styleRefusal(layer) ?? (layer?.styles?.[kind]?.enabled ? 'styleOn' : null)

/**
 * `image.removeLayerStyle` and `image.selectLayerStyle`: the style named, or any one when none is
 * — styles a layer wears (`wearsStyles`), which its rows in the Layers panel list.
 */
export function unstyleRefusal(layer: Layer | null, kind?: LayerStyleKind): LayerRefusal | null {
  if (!layer) return 'noLayer'
  if (!wearsStyles(layer)) return 'unstyled'
  return kind === undefined || layer.styles?.[kind] ? null : 'styleMissing'
}

/** A move of layers, by `image.nudge` or the move tool: each one with its position free. */
export const moveRefusal = (layers: readonly Layer[]): Refused | null =>
  firstRefused(layers, layer => (layer.locked.position ? 'positionLocked' : null))

/**
 * The marquee an edit of the selection needs: `image.invertSelection`, `image.moveSelection`,
 * `image.modifySelection`, `image.growSelection`.
 */
export const selectionRefusal = (path: string): LayerRefusal | null =>
  selectionOf(useCanvasViews.getState(), path) ? null : 'noSelection'

/** The crop tool's frame, which `image.crop` without a rectangle and `image.cancelCrop` act on. */
const cropRefusal = (path: string): LayerRefusal | null =>
  cropFrameOf(useCanvasViews.getState(), path) ? null : 'noCropFrame'

/**
 * What an operation on a vector path needs of it — the active one, or the one named: a path at
 * all; an inside to fill or select (`inside`); a segment to stroke, shape or set words on
 * (`segment`).
 */
export function pathRefusal(
  path: VectorPath | null,
  needs: 'any' | 'inside' | 'segment',
): LayerRefusal | null {
  if (!path) return 'noPath'
  if (needs === 'inside') return enclosesSomething(path.subpaths) ? null : 'pathOpen'
  if (needs === 'segment')
    return path.subpaths.some(subpath => subpath.anchors.length > 1) ? null : 'pathPoint'
  return null
}

/** The active vector path of a held picture, which its operations act on. */
const activePath = (path: string, state: CanvasState): VectorPath | null => {
  const id = activeOf(useCanvasViews.getState(), path, 'paths', state)
  return state.paths.find(one => one.id === id) ?? null
}

/** `image.resizeImage`: a size a picture can have (1 to the largest side), other than its own. */
export function resizeRefusal(now: Size, size: Size): LayerRefusal | null {
  if (tooLarge(size) || Math.min(size.width, size.height) < 1) return 'sizeRange'
  return sameSize(size, now) ? 'sizeSame' : null
}

/** What the arrows move: the selection while a selection tool is armed over one, else null. */
export function nudgedSelection(path: string): CanvasSelection {
  const views = useCanvasViews.getState()
  const selection = selectionOf(views, path)
  return selectsWith(engineToolOf(toolOf(views, path).armed).tool) ? selection : null
}

/**
 * Whether a picture holds light in floats, past white — a `.hdr`, an `.exr` —, rather than bytes:
 * what its view's exposure and tone map, and a caption's or a shape's intensity, are for.
 */
export const holdsLight = (state: Pick<CanvasState, 'depth'>): boolean => state.depth !== undefined

/**
 * A layer drawn as a flat picture shows it: shown, opaque, normal, unmasked, unclipped, without an
 * adjustment, no style drawn, unmoved. What it is called, what it locks and the styles it keeps
 * switched off are not drawn — a save asks those apart (`needsLayers`).
 */
export const drawsPlain = (layer: Layer): boolean =>
  layer.kind === 'pixel' &&
  !hasStyles(layer) &&
  layer.visible &&
  layer.opacity === 1 &&
  layer.fillOpacity === 1 &&
  layer.blend === 'normal' &&
  !layer.mask &&
  !layer.clipped &&
  !carriesAdjustments(layer) &&
  sameValues(layer.transform, IDENTITY)

/**
 * A paint of the one layer — a fill, a filter applied or set: where a stroke may land
 * on the layer, or its mask while the tab paints it (`paintRefusal`) — and, `heightOnly` for a
 * filter that reads colour as height (`readsHeight`), never on a mask; `tones` for one that reads
 * tones under 1 (`filtersFloat`), never on a float picture's light — its mask, a coverage, takes it.
 */
const landingRule =
  (heightOnly = false, tones = false) =>
  ({ state, layer, surface }: Held): Refused | null =>
    naming(
      layer,
      paintRefusal(state, layer, surface === 'mask') ??
        (heightOnly && surface === 'mask' ? 'filterMask' : null) ??
        (tones && holdsLight(state) && surface === 'pixels' ? 'filterFloat' : null),
    )

/** Where `filter` may land: as its operation in the Filter menu says (`filterOperation`). */
const filterRule = (filter: PictureFilterId, held: Held): Refused | LayerRefusal | null =>
  pictureOperation(filterOperation(filter)).rule?.(held) ?? null

/** The filter being set, which ✓ applies and ✕ lets go. */
const settingRefusal = (path: string): LayerRefusal | null =>
  filteringOf(useCanvasViews.getState(), path) ? null : 'noFilterSet'

/** ✓ of a filter being set: one is, landing where it was set. */
function pendingRefusal(held: Held): Refused | LayerRefusal | null {
  const pending = filteringOf(useCanvasViews.getState(), held.path)
  return pending ? filterRule(pending.filter, held) : 'noFilterSet'
}

/** Last filter: one applied already, landing where it would land again. */
function repeatRefusal(held: Held): Refused | LayerRefusal | null {
  const last = useFilterMemory.getState().last
  return last ? filterRule(last.filter, held) : 'noLastFilter'
}

/** A flat export in bytes — PNG, JPEG, WebP, PSD: never of a float picture, cut at 1 there. */
const bytesRefusal = ({ state }: Held): LayerRefusal | null =>
  holdsLight(state) ? 'floatExport' : null

/** `image.flatten`: anything but the one plain layer it would leave. */
function flattenRefusal(state: Pick<CanvasState, 'layers'>): LayerRefusal | null {
  const [only, ...rest] = state.layers
  return only && rest.length === 0 && drawsPlain(only) ? 'flat' : null
}

/**
 * Ungroup's layers, as drawn: every group named, one inside another named too — each comes apart
 * — and a layer named inside a group named left to that group, which brings it out with the rest.
 * The Layers panel picks a group and what is in it alike; only a layer picked on its own must be
 * a group.
 */
function ungroupedOf(state: Pick<CanvasState, 'layers'>, ids: readonly string[]): Layer[] {
  const wanted = new Set(ids)
  const taken: Layer[] = []
  const walk = (layers: readonly Layer[], inNamed: boolean): void => {
    for (const layer of layers) {
      const named = wanted.has(layer.id)
      if (named && (isGroup(layer) || !inNamed)) taken.push(layer)
      if (isGroup(layer)) walk(layer.children, inNamed || named)
    }
  }
  walk(state.layers, false)
  return taken
}

/**
 * What a rule reads of a held picture: its stack, the one layer acted on (the active one unless
 * named), the layers acted on, taken as the operation takes them, and where a paint of the one
 * layer lands. The three are read only when a rule asks: `refusalAt` runs as a store snapshot on
 * every frame.
 */
type Held = {
  path: string
  state: CanvasState
  readonly layer: Layer | null
  readonly layers: readonly Layer[]
  /**
   * The active layer's mask while the tab paints it and no layer is named — as the engine aims a
   * bucket or a gradient by hand — else the layer's pixels.
   */
  readonly surface: PaintSurface
}

/** An operation on a picture: its action, what it always hands it, the rule it refuses by. */
type PictureOperation = {
  action: string
  input?: Readonly<Record<string, unknown>>
  /**
   * Which layers it acts on, of those named: by default each once, bottom first, one inside a
   * group named with it left to the group (`pickedInOrder`).
   */
  takes?: (state: Pick<CanvasState, 'layers'>, ids: readonly string[]) => Layer[]
  /** A bare refusal is the picture's; a layer's names it (`naming`). */
  rule?: (held: Held) => LayerRefusal | Refused | null
}

/**
 * The picture composed as the screen shows it, its gradings drawn in — a flatten, a flat export:
 * refused where the page cannot compile them (`composedRule`), naming the layers that grade.
 */
const composedRefusal = ({ path, state }: Held): Refused | null =>
  ruled(composedRule(state, gradesPixelsAt(path)), shownLayers(state.layers))

/** A style added to the active layer, or switched on — Image › Layer styles. */
const styling = (style: LayerStyleKind): PictureOperation => ({
  action: 'image.setLayerStyle',
  input: { style, enabled: true },
  rule: ({ layer }) => naming(layer, addStyleRefusal(layer, style)),
})

/** A flat export in bytes (PNG, JPEG, WebP): of a picture of bytes, as the screen composes it. */
const flatBytesRefusal = (held: Held): Refused | LayerRefusal | null =>
  bytesRefusal(held) ?? composedRefusal(held)

/**
 * What every use of a picture by a model reads: its pixels in bytes — the models take and give no
 * floats —, composed as the screen shows them (`composedRule`).
 */
const modelRefusal = (held: Held): Refused | LayerRefusal | null =>
  (holdsLight(held.state) ? 'floatAi' : null) ?? composedRefusal(held)

/** Whether an upscale has room to add pixels: none once the picture is at the largest side. */
const upscaleRefusal = ({ width, height }: Size): LayerRefusal | null =>
  Math.max(width, height) >= MAX_PICTURE_SIDE ? 'upscaleFull' : null

/** A model edit of the picture (`image.prepareAiEdit`): `edit` handed to its action. */
const aiEditing = (
  edit: AiEdit,
  rule: (held: Held) => Refused | LayerRefusal | null = modelRefusal,
): PictureOperation => ({ action: 'image.prepareAiEdit', input: { edit }, rule })

/**
 * The active layer alone handed to a model, as it shows: a layer with pixels of its own, its
 * adjustments graded where the page compiles them (`gradeRefusal`).
 */
function layerSentRefusal({ layer, path, state }: Held): Refused | LayerRefusal | null {
  if (!layer || !holdsPixels(layer)) return naming(layer, layer ? 'sendNoPixels' : 'noLayer')
  if (holdsLight(state)) return 'floatAi'
  return ruled(gradeRefusal([layer], gradesPixelsAt(path)), [layer])
}

/** Image size by a factor, refused as `image.resizeImage` refuses the size it would ask for. */
const scaling = (scale: number): PictureOperation => ({
  action: 'image.resizeImage',
  input: { scale },
  rule: ({ state }) => resizeRefusal(state, sizeWanted(state, { scale })),
})

/**
 * Each operation on a picture's stack, paired once with the layers it takes and the rule it
 * refuses by: its action reads both (`cleared`), and the Image menu, Édition's verbs on a picture,
 * the Layers panel's buttons and menus and Details' mask buttons grey from here (`refusalAt`), so
 * none offers what its action would refuse. One without a rule refuses nothing of its own; each
 * still waits for the picture.
 */
const PICTURE_OPERATIONS = {
  addLayer: { action: 'image.addLayer' },
  rotate: { action: 'image.rotate' },
  flipPicture: { action: 'image.flip' },
  flipLayers: {
    action: 'image.flip',
    input: { layers: true },
    rule: ({ layers }) => moveRefusal(layers),
  },
  scaleHalf: scaling(0.5),
  scaleDouble: scaling(2),
  selectLayers: { action: 'image.selectLayers' },
  selectAll: { action: 'image.selectAll' },
  deselect: { action: 'image.deselect' },
  duplicate: { action: 'image.duplicateLayer', rule: ({ layers }) => someLayers(layers) },
  remove: {
    action: 'image.removeLayer',
    rule: ({ state, layers }) => removeRefusal(state, layers),
  },
  group: { action: 'image.groupLayers', rule: ({ state, layers }) => groupRefusal(state, layers) },
  ungroup: {
    action: 'image.ungroupLayer',
    takes: ungroupedOf,
    rule: ({ state, layers }) =>
      firstRefused(layers, layer =>
        !isGroup(layer) ? 'notGroup' : ungroupRelooks(state, layer.id) ? 'ungroupLook' : null,
      ),
  },
  mergeDown: {
    action: 'image.mergeDown',
    rule: ({ path, state, layers }) => mergeRowRefusal(path, state, layers),
  },
  flatten: {
    action: 'image.flatten',
    rule: held => flattenRefusal(held.state) ?? composedRefusal(held),
  },
  exportPng: { action: 'image.exportPng', rule: flatBytesRefusal },
  exportJpeg: { action: 'image.exportJpeg', rule: flatBytesRefusal },
  exportWebp: { action: 'image.exportWebp', rule: flatBytesRefusal },
  // Each layer graded into its pixels; the picture, as the screen composes it.
  exportPsd: {
    action: 'image.exportPsd',
    rule: held => {
      const read = psdReads(held.state)
      return bytesRefusal(held) ?? ruled(gradeRefusal(read, gradesPixelsAt(held.path)), read)
    },
  },
  invertSelection: { action: 'image.invertSelection', rule: ({ path }) => selectionRefusal(path) },
  modifySelection: { action: 'image.modifySelection', rule: ({ path }) => selectionRefusal(path) },
  // Read off the active layer as it shows, unless the wand reads the picture as it is seen: through
  // its gradings either way, which compile on WebGL 2 alone.
  growSelection: {
    action: 'image.growSelection',
    rule: held => {
      const { path, state, layer } = held
      const { sampleAll } = toolOf(useCanvasViews.getState(), path)
      return (
        selectionRefusal(path) ??
        (sampleAll
          ? composedRefusal(held)
          : naming(layer, colourReadRule(state, layer, false, gradesPixelsAt(path))))
      )
    },
  },
  fill: { action: 'image.fill', rule: landingRule() },
  nudge: {
    action: 'image.nudge',
    rule: ({ path, layers }) => (nudgedSelection(path) ? null : moveRefusal(layers)),
  },
  crop: { action: 'image.crop', rule: ({ path }) => cropRefusal(path) },
  cancelCrop: { action: 'image.cancelCrop', rule: ({ path }) => cropRefusal(path) },
  clearGuides: {
    action: 'image.clearGuides',
    rule: ({ state }) => (state.guides.length > 0 ? null : 'noGuides'),
  },
  addMask: { action: 'image.addMask', rule: ({ layer }) => naming(layer, addMaskRefusal(layer)) },
  addMaskFromSelection: {
    action: 'image.addMask',
    input: { fill: 'selection' },
    rule: ({ path, layer }) => naming(layer, addMaskRefusal(layer) ?? selectionRefusal(path)),
  },
  invertMask: {
    action: 'image.invertMask',
    rule: ({ state, layer }) => naming(layer, paintRefusal(state, layer, true)),
  },
  // A mask, cut into pixels of the layer's own.
  applyMask: {
    action: 'image.applyMask',
    rule: ({ state, layer }) => naming(layer, maskRefusal(layer) ?? paintRefusal(state, layer)),
  },
  deleteMask: {
    action: 'image.deleteMask',
    rule: ({ layer }) => naming(layer, maskRefusal(layer)),
  },
  addAdjustment: {
    action: 'image.addAdjustment',
    rule: ({ layer }) => naming(layer, addAdjustmentRefusal(layer)),
  },
  // An adjustment that reads tones under 1 (`gradesFloat`): never on a float picture's light.
  addToneAdjustment: {
    action: 'image.addAdjustment',
    rule: ({ state, layer }) =>
      naming(layer, addAdjustmentRefusal(layer) ?? (holdsLight(state) ? 'floatGrade' : null)),
  },
  removeAdjustment: {
    action: 'image.removeAdjustment',
    rule: ({ path, state }) => pickedAdjustmentRefusal(path, state),
  },
  // The Filter menu: each filter applied, or set in Details — the normal map apart, as it reads
  // colour as height (`readsHeight`) — then the one being set applied or let go.
  filter: { action: 'image.applyFilter', rule: landingRule() },
  showFilter: { action: 'image.showFilter', rule: landingRule() },
  toneFilter: { action: 'image.applyFilter', rule: landingRule(false, true) },
  showToneFilter: { action: 'image.showFilter', rule: landingRule(false, true) },
  normalMap: { action: 'image.applyFilter', rule: landingRule(true, true) },
  showNormalMap: { action: 'image.showFilter', rule: landingRule(true, true) },
  repeatFilter: { action: 'image.repeatFilter', rule: repeatRefusal },
  applyPending: { action: 'image.applyFilter', rule: pendingRefusal },
  cancelFilter: { action: 'image.cancelFilter', rule: ({ path }) => settingRefusal(path) },
  styleDropShadow: styling('dropShadow'),
  styleInnerShadow: styling('innerShadow'),
  styleOuterGlow: styling('outerGlow'),
  styleInnerGlow: styling('innerGlow'),
  styleStroke: styling('stroke'),
  styleColorOverlay: styling('colorOverlay'),
  // The style picked in the Layers panel (Delete, the panel's bin), then every one (Image ›
  // Layer Styles).
  removeStyle: {
    action: 'image.removeLayerStyle',
    rule: ({ layer }) => naming(layer, unstyleRefusal(layer)),
  },
  clearStyles: {
    action: 'image.removeLayerStyle',
    input: { all: true },
    rule: ({ layer }) => naming(layer, unstyleRefusal(layer)),
  },
  placeImage: { action: 'image.placeImage' },
  // Image › AI: each edit a model makes of the picture, prepared in the Generator.
  aiRegenerate: aiEditing('regenerate', held => modelRefusal(held) ?? selectionRefusal(held.path)),
  aiExtend: aiEditing('extend'),
  aiCutout: aiEditing('cutout'),
  // Already at the largest side, it would gain no pixel: refused, greyed with the reason.
  aiUpscale: aiEditing('upscale', held => modelRefusal(held) ?? upscaleRefusal(held.state)),
  aiVectorize: aiEditing('vectorize'),
  // The Generator's « Open picture » row: what of it a generation is handed.
  sendPicture: { action: 'generator.usePicture', input: { from: 'picture' }, rule: modelRefusal },
  sendLayer: { action: 'generator.usePicture', input: { from: 'layer' }, rule: layerSentRefusal },
  addPath: { action: 'image.addPath' },
  // The active path's: what Details' Paths section acts on.
  removePath: {
    action: 'image.removePath',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'any'),
  },
  pathToSelection: {
    action: 'image.pathToSelection',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'inside'),
  },
  // Laid as the bucket and the brush lay: where they may land, on the layer or its mask.
  fillPath: {
    action: 'image.fillPath',
    rule: held => pathRefusal(activePath(held.path, held.state), 'inside') ?? landingRule()(held),
  },
  strokePath: {
    action: 'image.strokePath',
    rule: held => pathRefusal(activePath(held.path, held.state), 'segment') ?? landingRule()(held),
  },
  // The anchors the pen selected in the tab: Delete aims here only while there are (`deletionOf`).
  removeAnchors: { action: 'image.removeAnchors' },
  // The subpath the pen draws in the tab, which only the hand holds.
  endSubpath: {
    action: 'image.endSubpath',
    rule: ({ path }) => (canvasHost(path)?.penDrawing() ? null : 'noSubpath'),
  },
  pathToShape: {
    action: 'image.pathToShape',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'segment'),
  },
  removeSlice: {
    action: 'image.removeSlice',
    rule: ({ path, state }) =>
      activeOf(useCanvasViews.getState(), path, 'slices', state) ? null : 'noSlice',
  },
  // Read as the flat exports read the picture: refused where they are.
  // Each slice a PNG of bytes, cut from the picture as the screen composes it.
  exportSlices: {
    action: 'image.exportSlices',
    rule: held => (held.state.slices.length > 0 ? flatBytesRefusal(held) : 'noSlices'),
  },
} satisfies Record<string, PictureOperation>

export type PictureOperationId = keyof typeof PICTURE_OPERATIONS

/** The operation that adds each style, which its rows in the menu and in Details grey by. */
export const STYLE_OPERATIONS: Record<LayerStyleKind, PictureOperationId> = {
  dropShadow: 'styleDropShadow',
  innerShadow: 'styleInnerShadow',
  outerGlow: 'styleOuterGlow',
  innerGlow: 'styleInnerGlow',
  stroke: 'styleStroke',
  colorOverlay: 'styleColorOverlay',
}

export const pictureOperation = (id: PictureOperationId): PictureOperation => PICTURE_OPERATIONS[id]

/**
 * The operation of `filter` applied — or, `setting`, set in Details: the normal map apart, and the
 * filters that read tones under 1, which a float picture refuses (`filtersFloat`).
 */
export function filterOperation(filter: PictureFilterId, setting = false): PictureOperationId {
  if (readsHeight(filter)) return setting ? 'showNormalMap' : 'normalMap'
  if (!filtersFloat(filter)) return setting ? 'showToneFilter' : 'toneFilter'
  return setting ? 'showFilter' : 'filter'
}

/** The operation adding an adjustment of `kind`: a float picture refuses the tone ones. */
export const adjustmentOperation = (kind: AdjustmentKind): PictureOperationId =>
  gradesFloat(kind) ? 'addAdjustment' : 'addToneAdjustment'

/**
 * Why `layer` of `state` cannot take `blend`: a float picture's light past 1, which a blend of tones
 * under 1 would cut (`blendCutsFloat`).
 */
export const blendRefusal = (
  state: Pick<CanvasState, 'depth'>,
  blend: BlendMode,
): LayerRefusal | null => (blendCutsFloat(state.depth, blend) ? 'floatBlend' : null)

/** Whom an operation is asked of: the one layer named, and the layers named. */
type Named = { layer?: Layer | null; layers?: readonly Layer[] }

/**
 * The picture at `path` as operation `id` reads it: the one layer named (default the active one),
 * and of the layers named (default those picked in its Layers panel) those the operation takes —
 * each worked out once, and only when read.
 */
export function heldFor(
  id: PictureOperationId,
  path: string,
  state: CanvasState,
  named: Named = {},
): Held {
  const { takes = pickedInOrder } = pictureOperation(id)
  let layers: readonly Layer[] | undefined
  const active = () => layerById(state, state.activeLayerId)
  return {
    path,
    state,
    get layer() {
      return named.layer === undefined ? active() : named.layer
    },
    get surface() {
      const masked = named.layer === undefined && active()?.mask !== undefined
      return masked && toolOf(useCanvasViews.getState(), path).paintsMask ? 'mask' : 'pixels'
    },
    get layers() {
      layers ??= takes(
        state,
        named.layers?.map(layer => layer.id) ?? picksOf(useCanvasViews.getState(), path, state),
      )
      return layers
    },
  }
}

/** Why operation `id` cannot run on `held`, and whom that names; null when it can. */
export function refusedBy(id: PictureOperationId, held: Held): Refused | null {
  const refused = pictureOperation(id).rule?.(held) ?? null
  return typeof refused === 'string' ? { refusal: refused, layer: null } : refused
}

/**
 * The picture as operation `id`'s action acts on it — refused first, as its rows are greyed: the
 * same rule read off the same layers, thrown naming whom.
 */
export function cleared(
  id: PictureOperationId,
  path: string,
  state: CanvasState,
  named: Named = {},
): Held {
  const held = heldFor(id, path, state, named)
  throwRefused(refusedBy(id, held))
  return held
}
