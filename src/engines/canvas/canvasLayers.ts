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

/** The effects Photoshop draws around and over a layer's pixels, without touching them. */
export type LayerStyleKind =
  'dropShadow' | 'innerShadow' | 'outerGlow' | 'innerGlow' | 'stroke' | 'colorOverlay'

/** Where a stroke runs: past the layer's edge, within it, or astride it. */
export type StrokePosition = 'outside' | 'inside' | 'center'

/** Where an inner glow starts from: the layer's edge, or its middle. */
export type GlowSource = 'edge' | 'center'

/**
 * One effect of a layer. Every kind carries every field, and reads only its own
 * (`STYLE_FIELDS`), as an adjustment layer's settings are kept: one shape for the actions, the
 * panel and the file, and a field another kind reads simply rests at its default.
 */
export type LayerStyle = {
  /** Off, it is kept with its settings and drawn nowhere. */
  enabled: boolean
  /** Packed RGB. */
  color: number
  /** 0 to 1. */
  opacity: number
  /** Degrees, where the light comes from: 90 lights from above and casts a shadow down. */
  angle: number
  /** Picture pixels the shadow is cast by. */
  distance: number
  /** 0 to 1: the share of `size` grown hard before the rest is blurred (a choke inside). */
  spread: number
  /** Picture pixels: how far a shadow or a glow reaches, how thick a stroke is. */
  size: number
  position: StrokePosition
  source: GlowSource
  blend: BlendMode
}

/** A layer's effects, each kind at most once. */
export type LayerStyles = Partial<Record<LayerStyleKind, LayerStyle>>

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
  /**
   * Its layer styles, drawn from its pixels and its mask, never into them. Only a layer with
   * pixels of its own wears them (`hasStyles`); absent is a layer with none.
   */
  styles?: LayerStyles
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
   * The rows under it folded in the Layers panel — its adjustments and its styles, as a group's
   * fold takes its layers (`collapsed`). Named after the first of them, as `.ora` files hold it. A
   * way of looking, out of the history (`collapseLayers`).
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
  /**
   * `false`: that picture is laid at its own size, centred, what passes the picture's edges cut
   * away. `'fill'`: stretched over the whole picture, whatever its size — a model's answer to the
   * picture it was handed (`aiLanding.ts`), which must cover it exactly. A rectangle: stretched
   * over it, in the picture's pixels — that answer landing on a picture whose frame changed since
   * it was handed, at the place and size it was handed from. Absent, one larger than the picture
   * is shrunk to fit inside it — Photoshop's Place.
   */
  fit?: false | 'fill' | Rect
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

/**
 * How bright a caption's or a shape's colours shine on a float picture (`CanvasState.depth`), in
 * stops — the intensity of an HDR colour picker: each colour's light times 2^intensity, so one
 * above 0 carries light past white, as a sun or a neon sign does. Absent, 0: the colour as its
 * swatch shows. A picture of bytes holds no light past white, and draws its colours as they are.
 */
export type Intensity = number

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
  /** How far past its colour its light goes on a float picture — see `Intensity`. */
  intensity?: Intensity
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
  /**
   * The path its words run along, as Photoshop's type on a path: a copy of it, so deleting the
   * path it was set on leaves the caption as it is. Absent, its lines run straight.
   */
  along?: TextAlong
}

/**
 * Which side of its path a caption stands on: `above` reads the way the path runs, its letters
 * standing on it; `below` is Photoshop's flip — the other side, read the other way.
 */
export type TextSide = 'above' | 'below'

export type TextAlong = {
  /** In the caption's own space, as its layer was born at the picture's origin. */
  subpath: Subpath
  /** How far along the path, in pixels, its first letter stands — from the end it reads from. */
  offset: number
  side: TextSide
}

/**
 * One anchor of a vector path, in picture pixels: where it stands and the two handles that bend
 * the curves either side of it — Photoshop's anchor and its direction points.
 */
export type PathAnchor = {
  x: number
  y: number
  /** The handle bending the segment that ARRIVES here; null: none, that end leaves straight. */
  in: Point | null
  /** The handle bending the segment that LEAVES here. */
  out: Point | null
  /**
   * A smooth point: its two handles stay in one line, so pulling one turns the other. A corner's
   * move apart — what ⌥ makes of a handle pulled.
   */
  smooth: boolean
}

/** One run of anchors in a path; closed, its last anchor joins its first. */
export type Subpath = { anchors: PathAnchor[]; closed: boolean }

/** A named vector path of a picture — a row of Photoshop's Paths panel. */
export type VectorPath = { id: string; name: string; subpaths: Subpath[] }

/** A named rectangle of a picture, cut out as its own picture on export — a sprite of a sheet. */
export type Slice = Rect & { id: string; name: string }

/**
 * Which shape a shape layer holds. Declared here rather than beside the arithmetic that derives
 * it: `shapeGeometry` reads this file, and a stored layer must not depend on a Pixi-facing module.
 */
export type ShapeKind = 'rectangle' | 'line' | 'arrow' | 'ellipse' | 'polygon' | 'star'

/** What a shape layer holds: one the shape tool draws, or a vector path made into a shape. */
export type LayerShape = ShapeKind | 'path'

export type ShapeStroke = { color: number; width: number }

/**
 * A shape kept as its two points rather than as pixels, so it stays editable: changing the fill
 * of a rectangle drawn an hour ago redraws it, where a rasterized one would have to be undone.
 */
export type ShapeLayer = LayerBase & {
  kind: 'shape'
  shape: LayerShape
  /** The drag's two points, in the layer's own space — its origin is its box's top-left corner. */
  from: Point
  to: Point
  /** Vertex count for the polygon and point count for the star; the four others ignore it. */
  sides: number
  /** `null` leaves the inside empty, which is what an outlined rectangle is. */
  fill: number | null
  stroke: ShapeStroke | null
  /** How far past its colours their light goes on a float picture — see `Intensity`. */
  intensity?: Intensity
  /** A path shape's outline, in the layer's own space; the drawn kinds have none. */
  subpaths?: Subpath[]
}

/** A shape without the layer around it: what the hand drew, before the stack names and places it. */
export type DrawnShape = Pick<
  ShapeLayer,
  'shape' | 'from' | 'to' | 'sides' | 'fill' | 'stroke' | 'subpaths'
>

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
  /** Its vector paths, in picture pixels: what the pen draws, what a selection or a shape takes. */
  paths: VectorPath[]
  /** Its slices, in picture pixels: what « Export slices » cuts it into. */
  slices: Slice[]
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
