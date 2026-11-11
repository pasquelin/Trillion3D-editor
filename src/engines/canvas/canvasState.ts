import { DEFAULT_FONT } from '@shared/domain/font'
import type { Point, Size } from '../core/geometry'
import { neutralParams } from './adjustmentParams'
import { isGroup } from './canvasStateTree'
import type {
  AdjustmentKind,
  CanvasState,
  DrawnShape,
  GroupLayer,
  Guide,
  Layer,
  LayerAdjustment,
  LayerBase,
  LayerLocks,
  LayerShape,
  PixelLayer,
  ShapeKind,
  ShapeLayer,
  TextAlign,
  TextSide,
  TextLayer,
  Transform,
} from './canvasLayers'

/**
 * What a document is made of: the defaults, the constructors, and the lists every panel reads.
 *
 * The shapes themselves are in `canvasLayers`, re-exported here so this stays the one address
 * callers know; the tree queries are in `canvasStateTree`, re-exported for the same reason.
 */
export * from './canvasLayers'

/** Declared beside the table of the passes each kind is drawn by; here too, the known address. */
export { isDialKind } from './adjustmentParams'

export const UNLOCKED: LayerLocks = { pixels: false, position: false, alpha: false }

/** The three, in the order every surface offers them — the panel's rows, and `layer.lock`. */
export const LOCK_KEYS: readonly (keyof LayerLocks)[] = ['pixels', 'position', 'alpha']

export const IDENTITY: Transform = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  skewX: 0,
  skewY: 0,
  originX: 0.5,
  originY: 0.5,
}

/** In the order image editors list their adjustments. */
export const ADJUSTMENT_KINDS: readonly AdjustmentKind[] = [
  'brightnessContrast',
  'levels',
  'curves',
  'exposure',
  'contrast',
  'hueSaturation',
  'saturation',
  'temperature',
  'blackWhite',
  'invert',
  'posterize',
  'threshold',
]

/** An adjustment of `kind` as it is added to a layer: shown, at full strength, settings neutral. */
export function layerAdjustment(id: string, kind: AdjustmentKind): LayerAdjustment {
  return { id, kind, params: neutralParams(), visible: true, opacity: 1 }
}

/**
 * Whether a layer carries adjustments: every one that draws — pixels, a caption, a shape, a group,
 * which they grade as one — never an adjustment layer of the old kind, a grading itself.
 */
export const holdsAdjustments = (layer: Layer): boolean => layer.kind !== 'adjustment'

const NO_ADJUSTMENTS: readonly LayerAdjustment[] = []

/** The adjustments a layer carries, bottom first: none when it holds none. */
export const adjustmentsOf = (layer: Layer): readonly LayerAdjustment[] =>
  layer.adjustments ?? NO_ADJUSTMENTS

/** Whether a layer carries adjustments at all, shown or not: rows under it in the Layers panel. */
export const carriesAdjustments = (layer: Layer): boolean => adjustmentsOf(layer).length > 0

/** Whether a layer's own adjustments grade it now: one of them at least shown. */
export const showsAdjustments = (layer: Layer): boolean =>
  adjustmentsOf(layer).some(one => one.visible)

/**
 * Whether a layer wears styles, which the Layers panel lists under it: one with pixels of its own
 * holding one at least, drawn or switched off.
 */
export const wearsStyles = (layer: Layer): boolean =>
  holdsPixels(layer) && Object.keys(layer.styles ?? {}).length > 0

/** What a layer carries of its adjustments: the list, and whether its rows are folded. */
export type CarriedAdjustments = Pick<LayerBase, 'adjustments' | 'adjustmentsFolded'>

/**
 * What a layer holds of `carried`: no list while it is empty, the fold only while there is a row
 * to fold — an adjustment, or a style it wears (`styled`). A fold of no row left would fold the
 * next one added out of sight, and the `.ora` would write both for nothing.
 */
export function adjustmentKeys(
  { adjustments, adjustmentsFolded }: CarriedAdjustments,
  styled = false,
): CarriedAdjustments {
  const listed = adjustments !== undefined && adjustments.length > 0
  const list = listed ? { adjustments } : {}
  return adjustmentsFolded && (listed || styled) ? { ...list, adjustmentsFolded } : list
}

/** `layer` carrying `carried` instead of what it did (`adjustmentKeys`). */
export function carrying(layer: Layer, carried: CarriedAdjustments): Layer {
  const { adjustments: _list, adjustmentsFolded: _fold, ...bare } = layer
  return { ...bare, ...adjustmentKeys(carried, wearsStyles(layer)) }
}

/**
 * What a merge keeps of the layer it draws into: pixels of its own, whatever it was — a caption
 * or a shape redrawn from its settings would wipe what was laid into it — where it shows, its look
 * baked into those pixels (`mergeInto`): its mask cut in, its adjustments graded, its opacity and
 * fill in their alpha, its styles drawn round them. So it keeps none of them — what is laid over it
 * would be cut or faded by them —, nor the fold of its adjustments: at full opacity, unmasked,
 * unstyled, it looks as it did. Every key
 * of `LayerBase` but those, and nothing of the kind it was. Its blend is normal: a merge into a
 * layer in another is refused (`mergeRule`).
 */
export function keptByMerge(layer: Layer): Layer {
  const { id, name, visible, locked, blend, clipped, transform } = layer
  const kept = { id, name, visible, locked, blend, clipped, transform, opacity: 1, fillOpacity: 1 }
  if (isRedrawn(layer)) return { ...kept, kind: 'pixel' }
  const { mask: _mask, styles: _styles, ...rest } = carrying(layer, {})
  return { ...rest, ...kept }
}

/**
 * Whether a layer has rows under it in the Layers panel to fold: a group's, or its adjustments and
 * its styles.
 */
export const folds = (layer: Layer): boolean =>
  isGroup(layer) || carriesAdjustments(layer) || wearsStyles(layer)

/** Whether those rows are folded away. */
export const folded = (layer: Layer): boolean =>
  isGroup(layer) ? layer.collapsed : layer.adjustmentsFolded === true

export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right', 'justify']

/** The two sides a caption on a path stands on — see `TextSide`. */
export const TEXT_SIDES: readonly TextSide[] = ['above', 'below']

export const DEFAULT_TEXT_SIZE = 48

export const DEFAULT_LINE_HEIGHT = 1.2

/**
 * How far a caption's leading (a multiple of its size) and tracking (thousandths of an em) swing:
 * what `image.setText` accepts and what the Text panel's fields offer.
 */
export const TEXT_RANGE = {
  lineHeight: { min: 0.5, max: 4 },
  tracking: { min: -400, max: 400 },
}

/**
 * How far a caption's or a shape's intensity swings, in stops (`Intensity`): 1024 times its
 * colour's light at the most — well inside what a half float holds, 65504 — and as far below.
 */
export const INTENSITY_RANGE = { min: -10, max: 10 }

/** A frame with no surface is not a frame. */
export function sided(value: number): number {
  return Math.max(1, Math.round(value))
}

/**
 * A text box as a layer stores one. The engine reads drags in floats, so one taken at 74% zoom
 * comes back as 471.5789473684211 — and the panel's fields keep every digit they are handed.
 */
export function wholeBox(box: Size): Size {
  return { width: sided(box.width), height: sided(box.height) }
}

/**
 * The box a caption gets when it becomes a paragraph with no drag to size it: the Text panel's
 * switch, and `image.setText` given one side of it.
 */
export const PARAGRAPH_BOX: Size = { width: 480, height: 120 }

/** `box` absent is a POINT caption, which is what a plain click opens — see `TextLayer.box`. */
export function textLayer(id: string, text: string, at: Point, box: Size | null = null): TextLayer {
  return {
    // Named after its words, and after the KIND while it has none: a nameless row in the stack
    // is a row nobody can find the caption back by.
    ...layerBase(id, text),
    kind: 'text',
    text,
    font: DEFAULT_FONT,
    size: DEFAULT_TEXT_SIZE,
    color: 0x000000,
    box: box && wholeBox(box),
    align: 'left',
    lineHeight: DEFAULT_LINE_HEIGHT,
    tracking: 0,
    transform: { ...IDENTITY, x: at.x, y: at.y },
  }
}

/** Figma's order, which is the order of the menu the user reads. */
export const SHAPE_KINDS: readonly ShapeKind[] = [
  'rectangle',
  'line',
  'arrow',
  'ellipse',
  'polygon',
  'star',
]

/** Every shape a layer holds: the shape tool's, then a vector path made a shape. */
export const LAYER_SHAPES: readonly LayerShape[] = [...SHAPE_KINDS, 'path']

export const DEFAULT_SHAPE_SIDES = 5

export function shapeLayer(id: string, name: string, at: Point, drawn: DrawnShape): ShapeLayer {
  return {
    ...layerBase(id, name),
    kind: 'shape',
    ...drawn,
    transform: { ...IDENTITY, x: at.x, y: at.y },
  }
}

export const GUIDE_AXES: readonly Guide['axis'][] = ['x', 'y']

export const WHITE = 0xffffff

/**
 * Every field a layer of any kind carries, at its default. Spelled once: a caller that forgets
 * one gets a layer the compositor treats differently for no visible reason.
 */
export function layerBase(id: string, name: string): Omit<LayerBase, never> {
  return {
    id,
    name,
    visible: true,
    locked: UNLOCKED,
    opacity: 1,
    fillOpacity: 1,
    blend: 'normal',
    clipped: false,
    transform: IDENTITY,
  }
}

export function pixelLayer(id: string, name: string, fill?: number): PixelLayer {
  return { ...layerBase(id, name), kind: 'pixel', fill }
}

export function groupLayer(id: string, name: string, children: Layer[]): GroupLayer {
  return {
    ...layerBase(id, name),
    kind: 'group',
    children,
    collapsed: false,
    isolation: 'pass-through',
  }
}

/**
 * The white page a new document opens on. It is a real layer, not a background colour: it can
 * be hidden, faded or deleted like any other, and the transparency checker shows through it.
 */
const BASE_LAYER: PixelLayer = pixelLayer('layer-1', 'Background', WHITE)

/** A new document opens with one layer, already active: a canvas you cannot paint on is a bug. */
export const DEFAULT_CANVAS: CanvasState = {
  width: 1024,
  height: 1024,
  layers: [BASE_LAYER],
  activeLayerId: BASE_LAYER.id,
  guides: [],
  paths: [],
  slices: [],
}

/**
 * Whether the layer's texture is rebuilt from its state rather than held as its pixels. A caption
 * and a shape are, so a document-wide turn cannot be left to their surfaces: the next redraw
 * would lay them out flat again, under a transform conjugated for pixels that turned.
 */
export function isRedrawn(layer: Layer): layer is TextLayer | ShapeLayer {
  return layer.kind === 'text' || layer.kind === 'shape'
}

/**
 * Whether the layer has pixels of its own, in a surface: a group holds layers and an adjustment
 * grades what is under it — what merges, takes a mask, and is a layer of a `.psd`.
 */
export function holdsPixels(layer: Layer): layer is PixelLayer | TextLayer | ShapeLayer {
  return layer.kind !== 'group' && layer.kind !== 'adjustment'
}

export {
  allLayers,
  canMoveLayer,
  canRemoveLayer,
  canRemoveLayers,
  clampOpacity,
  isGroup,
  layerBelow,
  layerById,
  levelHolding,
  mapLayer,
  mapLayers,
  parentIdOf,
  pickedInOrder,
  serializeCanvas,
  shownLayers,
  updateSiblings,
} from './canvasStateTree'
