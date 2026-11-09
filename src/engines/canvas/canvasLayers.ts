import type { BlendMode } from '@shared/domain/canvasBlend'
import type { PixelDepth } from '@shared/domain/floatPicture'
import type { ExrLayout } from '@shared/domain/openExr'
import type { FontRef } from '@shared/domain/font'
import type { Point, Size } from '../core/geometry'
import type { AdjustmentKind, AdjustmentParams } from './adjustmentParams'

/**
 * An image document, as plain data. It holds no Pixi object on purpose: an engine is rebuilt
 * from its serialized state, never from its DOM, and jsdom has no WebGL context to test against.
 *
 * Pixels are NOT here — they live in a GPU texture per layer, owned by `CanvasEngine` and keyed
 * by layer id. This is what a layer *is*, not what it shows.
 *
 * Apart from the constants and constructors that build it, in `canvasState`: the tree queries of
 * `canvasStateTree` read these same shapes, and a type each half re-imported from the other is
 * the cycle `import-cycles.test.ts` catches.
 */

/**
 * What each padlock holds. Three of them rather than one boolean: locking a layer's position
 * while still painting on it is the ordinary case, not an advanced one.
 */
export type LayerLocks = {
  pixels: boolean
  position: boolean
  alpha: boolean
}

export type Rect = { x: number; y: number; width: number; height: number }

/** Origin is a fraction of the bounding box, so a resize does not move the pivot. */
export type Transform = {
  x: number
  y: number
  scaleX: number
  scaleY: number
  /** Radians. */
  rotation: number
  skewX: number
  skewY: number
  originX: number
  originY: number
}

export type LayerBase = {
  id: string
  name: string
  visible: boolean
  locked: LayerLocks
  /** 0 to 1. */
  opacity: number
  /** Affects the pixels, not the effects drawn around them. 0 to 1. */
  fillOpacity: number
  blend: BlendMode
  /**
   * A blend mask: 8-bit, independent of the pixels, and owned by the engine like them. `linked`
   * is whether moving the layer moves the mask with it.
   */
  mask?: { enabled: boolean; linked: boolean }
  /** This layer is cut out by the one below it. */
  clipped: boolean
  transform: Transform
  /**
   * The adjustments it carries, bottom first as the stack is: each grades the layer as the ones
   * before it left it, before its mask cuts it, and nothing else of the picture. Absent, none;
   * only a layer that draws holds them (`holdsAdjustments`).
   */
  adjustments?: LayerAdjustment[]
  /**
   * Its adjustments folded in the Layers panel — a group's fold with its layers (`collapsed`). A
   * way of looking, out of the history (`collapseLayer`).
   */
  adjustmentsFolded?: boolean
}

/**
 * An adjustment: a grading the layer it belongs to carries, as an effect is — the settings of its
 * kind (`KIND_SETTINGS`), whether it shows, and how much of what it grades shows through.
 */
export type LayerAdjustment = {
  id: string
  kind: AdjustmentKind
  params: AdjustmentParams
  visible: boolean
  /** 0 to 1: how much of the graded layer is laid over the layer as it was. */
  opacity: number
}

export type PixelLayer = LayerBase & {
  kind: 'pixel'
  /**
   * Packed RGB painted edge to edge when the layer is born, and never again — this is what
   * gives a new document its white page. Absent leaves the layer transparent.
   */
  fill?: number
  /**
   * The asset whose picture the layer was born holding, drawn into its texture as soon as the
   * surface exists. In the state rather than pushed at the engine: pixels do not survive a
   * closed tab, an undo or a detached panel, and this is what brings them back.
   */
  source?: string
}

/** `pass-through` lets an adjustment inside the group reach what is under the group. */
export type GroupIsolation = 'pass-through' | 'isolate'

export type GroupLayer = LayerBase & {
  kind: 'group'
  children: Layer[]
  collapsed: boolean
  isolation: GroupIsolation
}

/** Declared beside the settings each kind reads; here too, the address callers know. */
export type { AdjustmentKind }

/**
 * A grading laid in the stack, over everything under it at its level — how adjustments were made
 * before they belonged to a layer. Kept for reading: a picture saved then still opens, draws, is
 * set and deleted as it was. Nothing in the editor makes one any more (`LayerAdjustment`).
 */
export type AdjustmentLayer = LayerBase & {
  kind: 'adjustment'
  adjustment: AdjustmentKind
  /**
   * Its settings (`adjustmentParams.ts`), the dials' included: the ones its kind reads
   * (`KIND_SETTINGS`), every other one neutral.
   */
  params: AdjustmentParams
}

/**
 * Words rather than pixels. Kept as text so it stays editable and stays sharp at any zoom — a
 * caption rasterized at the moment it was typed is a caption nobody can fix a typo in.
 */
export type TextAlign = 'left' | 'center' | 'right' | 'justify'

export type TextLayer = LayerBase & {
  kind: 'text'
  text: string
  /**
   * What it is set in. The same reference a 3D text stores, from the same list — see
   * `domain/font`: a studio where the two workspaces name their typefaces differently is a
   * studio where the same caption cannot be moved from one to the other.
   */
  font: FontRef
  /** Points at 1:1, before the layer's own scale. */
  size: number
  /** Packed RGB, the form Pixi takes. */
  color: number
  /**
   * What the words wrap inside, in document units — a PARAGRAPH caption. What outgrows it in
   * height is hidden rather than spilled, and the box says so; nothing is lost, and widening it
   * brings the rest back.
   *
   * `null` is the other kind, which a plain click opens: a POINT caption has no box at all. Its
   * line simply grows, only a typed return breaks it, and there is nothing for it to outgrow.
   */
  box: Size | null
  align: TextAlign
  /** A multiple of the size, so a caption keeps its leading when it is set bigger. */
  lineHeight: number
  /** Thousandths of an em, the unit a type panel shows — Photoshop's own. */
  tracking: number
}

/**
 * Which shape a shape layer holds. Declared here rather than beside the arithmetic that derives
 * it: `shapeGeometry` reads this file, and a stored layer must not depend on a Pixi-facing module.
 */
export type ShapeKind = 'rectangle' | 'line' | 'arrow' | 'ellipse' | 'polygon' | 'star'

export type ShapeStroke = { color: number; width: number }

/**
 * A shape kept as its two points rather than as pixels, so it stays editable: changing the fill
 * of a rectangle drawn an hour ago redraws it, where a rasterized one would have to be undone.
 */
export type ShapeLayer = LayerBase & {
  kind: 'shape'
  shape: ShapeKind
  /** The drag's two points, in the layer's own space — its origin is its box's top-left corner. */
  from: Point
  to: Point
  /** Vertex count for the polygon and point count for the star; the four others ignore it. */
  sides: number
  /** `null` leaves the inside empty, which is what an outlined rectangle is. */
  fill: number | null
  stroke: ShapeStroke | null
}

/** A shape without the layer around it: what the hand drew, before the stack names and places it. */
export type DrawnShape = Pick<ShapeLayer, 'shape' | 'from' | 'to' | 'sides' | 'fill' | 'stroke'>

export type Layer = PixelLayer | GroupLayer | AdjustmentLayer | TextLayer | ShapeLayer

export type LayerKind = Layer['kind']

export type Guide = {
  id: string
  axis: 'x' | 'y'
  /** Document coordinates, so a guide keeps its place through zoom and pan. */
  position: number
}

export type CanvasState = {
  width: number
  height: number
  /** Bottom first, so the last one is what the eye sees on top. */
  layers: Layer[]
  activeLayerId: string | null
  guides: Guide[]
  /**
   * Floats a channel, in linear light, values past 1 kept — a `.hdr` or `.exr` sky: half floats
   * (16 bits) or full ones (32). Absent, the bytes of an ordinary picture, in sRGB. Set by the file
   * a picture is read from, never changed by an edit.
   */
  depth?: PixelDepth
  /**
   * How the `.exr` a float picture was read from lays it out — its channels and their types, its
   * windows — which a save writes back (`ExrLayout`). Set with `depth`, never changed by an edit.
   */
  exr?: ExrLayout
}
