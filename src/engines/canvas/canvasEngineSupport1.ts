import { Container, type RenderTexture, Sprite, type BLEND_MODES, type Texture } from 'pixi.js'
import { cachedOn } from '../core/cachedOn'
import type { BlendMode } from '@shared/domain/canvasBlend'
import {
  colourFromLinearRgb,
  colourOf,
  linearRgbOf,
  LUMA_WEIGHTS,
  packedColour,
} from '@shared/domain/color'
import { fontKey } from '@shared/domain/font'
import { type LayerGrading } from './layerFilters'
import { type FaceRegistrar } from './canvasFonts'
import {
  type DrawnShape,
  type Layer,
  type Rect,
  type ShapeLayer,
  WHITE,
  type Subpath,
  type TextAlign,
  type Transform,
} from './canvasState'
import { type CanvasSelection } from './canvasSelection'
import { type Affine } from './layerSpace'
import { type Axis } from './guides'
import { shapeGeometry, type ShapeGeometry } from './shapeGeometry'
import { contoursOf } from './vectorPath'
import type { Point, Size } from '../core/geometry'
import { type Viewport } from './viewport'
import { KEEPING_ALPHA, REPLACING } from './strokeBlends'
import type { PaintRefusal } from './paintRule'

/**
 * What the engine may do to the guides. It builds no id and runs no command: those belong to the
 * document's history, which lives on the React side.
 */
export type GuidePort = {
  /** Returns the id of the guide it created, so the engine can go on dragging it. */
  add: (axis: Axis, position: number) => string
  move: (id: string, position: number) => void
  remove: (id: string) => void
  /** Both ends of a drag: everything between them is one history entry. */
  beginDrag: () => void
  endDrag: () => void
}

/**
 * What the engine may do to the layer stack. Same shape and same reason as `GuidePort`: the
 * engine knows where the pointer went, the document's history knows what that means.
 */
export type LayerPort = {
  /** Absolute, not a step: the commands of one drag merge, and only the last one survives. */
  translate: (id: string, x: number, y: number) => void
  /** Same, for what a grip does: scale, rotation and place all move together. */
  transform: (id: string, transform: Transform) => void
  beginDrag: () => void
  endDrag: () => void
}

/**
 * What the pen may do to the picture's vector paths. Same line as `GuidePort`: the engine knows
 * where the hand went, the document's history knows what that means.
 */
export type PathPort = {
  /** A path the pen starts: named, held as the session's active path, and its id handed back. */
  create: () => string
  /** The path written whole, as a step of the drag open — made when none holds `id`. */
  write: (id: string, subpaths: readonly Subpath[]) => void
  /**
   * A shape layer's outline written whole, in the document's pixels, as a step of the drag open
   * (`setShapeOutline`): what the pen edits of a shape layer.
   */
  outline: (layerId: string, subpaths: readonly Subpath[]) => void
  /** Both ends of a press and its drag: everything between them is one history entry. */
  beginDrag: () => void
  endDrag: () => void
}

/** What the slice tool may do to the picture's slices — the same line as `PathPort`. */
export type SlicePort = {
  /** A slice the tool starts drawing, held as the session's active slice: its id. */
  create: () => string
  /** The slice's box written whole, whole pixels inside the picture — made when none holds `id`. */
  write: (id: string, rect: Rect) => void
  /** A slice the tool took hold of, now the session's active one. */
  select: (id: string) => void
  beginDrag: () => void
  endDrag: () => void
}

/**
 * What the eyedropper takes at a point (`pickAt`): a packed sRGB colour, and of a float picture
 * the light behind it — red, green, blue in linear light, past 1 kept, and alpha —, null for one
 * of bytes or for a mask.
 */
export type Picked = { color: number; light: readonly number[] | null }

/** Why a float picture is held in bytes: the page draws no float, or Pixi changed under us. */
export type NoFloat = 'page' | 'library'

export type CanvasEngineOptions = {
  /**
   * Reports what the eyedropper took under the pointer (`Picked`), so the picker can feed the
   * swatch back — the background colour's when ⌥ was held, the foreground's otherwise — and, of a
   * float picture, the light it holds there.
   */
  onPick: (picked: Picked, background: boolean) => void
  /**
   * A press on the picture that painted nothing, and why: the clone stamp or the healing brush
   * before ⌥-click gave it a source (`sourceUnset`), the healing brush's source off the layer's
   * pixels (`sourceOff`). The session says what to do first.
   */
  onPressRefused: (refusal: PaintRefusal) => void
  /**
   * Fires once a stroke is finished, with the id of the patch that can undo it — one history
   * entry per gesture, not per pixel.
   */
  onPixels: (patchId: string) => void
  /** The tiles of that patch have been thrown away: its history entry can no longer be replayed. */
  onPixelsDropped: (patchId: string) => void
  /** Pan and zoom are session state: the engine moves them, React stores them. */
  onViewport: (viewport: Viewport) => void
  /** So is the selection: the engine carves it out, React holds it. */
  onSelection: (selection: CanvasSelection) => void
  /**
   * The picture a pixel layer names (`PixelLayer.source`, a project path), decoded from one reading
   * of its file — reduced when it is past the largest side a picture has, never held whole on the
   * card. Injected: the engine knows no file system.
   */
  decode: (source: string) => Promise<ImageBitmap>
  /** A picture or a face that would not load: told, never thrown — the stack draws without it. */
  onProblem: (subject: string, error: unknown) => void
  /**
   * The page gave a renderer other than WebGL 2: the blends the strokes write with exist on WebGL
   * alone, and the canvas's passes are GLSL ES 3.00, which WebGL 1 does not compile
   * (`registerStrokeBlends`) — strokes, retouches and reads would not lay right.
   */
  onNoWebGL: () => void
  /**
   * The picture holds floats (`CanvasState.depth`) and none can be drawn — the page draws no float
   * colour buffer (`page`, `floatSupport`), or Pixi's pool is no longer the one its passes are kept
   * apart in (`library`, `poolHeld`): it is shown in bytes, and every write and save is refused
   * (`paintNoFloat`).
   */
  onNoFloat: (reason: NoFloat) => void
  /** The host's size, which the zoom commands need: they centre on a panel they cannot see. */
  onHost: (size: Size) => void
  /**
   * Small pictures of each layer's pixels and mask, as data URLs, for the Layers rows: sent once a
   * change has settled — after a stroke ends, never per dab. Left out, none are made.
   */
  onThumbnails?: (thumbnails: Readonly<Record<string, LayerThumbnails>>) => void
  /**
   * A caption the hand asked for: a layer already there to edit, or a fresh box to open one in.
   * The layer it becomes, and the editor it opens, are the stack's to make.
   */
  onText: (asked: { layerId: string } | { at: Point; box: Size | null }) => void
  /**
   * A caption's box, pulled by one of its grips: the new box, and where its top-left corner now
   * sits in the document — a north or west grip moves both at once.
   */
  onTextBox: (layerId: string, box: Size, at: Point) => void
  /** A shape the hand finished drawing, and where its box starts. Same split as `onText`. */
  onShape: (at: Point, drawn: DrawnShape) => void
  /**
   * The crop frame, in document units, or null when none is — told once a frame, as the
   * selection is: the engine draws it, the session holds it (Apply crops to what it holds) and
   * hands it back to an engine built afresh (`setCropFrame`).
   */
  onCropFrame: (frame: Rect | null) => void
  /**
   * A caption the text on path tool asked for, set along subpath `subpath` of path `pathId` from
   * `offset` along it: the layer it becomes, and the field it is typed in, are the stack's.
   */
  onTextAlong: (asked: { pathId: string; subpath: number; offset: number }) => void
  guides: GuidePort
  layers: LayerPort
  paths: PathPort
  slices: SlicePort
  /** Puts an embedded face in the page. Injected because jsdom has no `FontFace` to put it with. */
  addFace: FaceRegistrar
}

/**
 * Pixi's own name for each mode. Total on purpose: a mode added to `BlendMode` and forgotten here
 * must be a compile error, not a layer that quietly composites as `normal`.
 *
 * Only `normal`, `multiply` and `screen` are native GL blends; the rest come from
 * `pixi.js/advanced-blend-modes`, which `mount` imports, and `hue` from `hueBlend.ts`, which
 * Pixi's union does not name.
 */
export const BLEND_BY_MODE: Record<BlendMode, BLEND_MODES> = {
  normal: 'normal',
  darken: 'darken',
  multiply: 'multiply',
  'color-burn': 'color-burn',
  'linear-burn': 'linear-burn',
  lighten: 'lighten',
  screen: 'screen',
  'color-dodge': 'color-dodge',
  'linear-dodge': 'linear-dodge',
  overlay: 'overlay',
  'soft-light': 'soft-light',
  'hard-light': 'hard-light',
  'vivid-light': 'vivid-light',
  'linear-light': 'linear-light',
  'pin-light': 'pin-light',
  'hard-mix': 'hard-mix',
  difference: 'difference',
  exclusion: 'exclusion',
  subtract: 'subtract',
  divide: 'divide',
  // `as`: registered under this name by `hueBlend.ts`; Pixi's union predates it.
  hue: 'hue' as BLEND_MODES,
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
}

export type LayerSurface = {
  texture: RenderTexture
  sprite: Sprite
  /**
   * Whether the surface holds the layer's own pixels — filled by the document, or by its `source`
   * once drawn (`loadSource`), painted on since —, which makes it the authority over the layer's
   * `source`.
   *
   * `source` names where a pixel layer CAME FROM, and the engine reloads it when the surface is
   * born. That is right until the document carries the layer's own pixels — and ⌘S is what makes
   * the two diverge: it writes the flattened stack into that very asset, so a reload would fold
   * the whole picture back into the layer it came from and draw the upper layers over it a
   * second time, further at every open. A placed layer deleted and brought back had its picture
   * drawn again over every stroke laid on it.
   *
   * Held on the surface rather than in a set beside it, so it comes back with the surface on ⌘Z —
   * one undone before its picture landed is still unclaimed, and draws it then — and dies with the
   * texture: a layer that comes back with no surface left — one let go past the card's budget —
   * has its asset as the only picture to draw.
   */
  fromDocument: boolean
}

/**
 * A picture waiting for the surface it is poured into, and whether it carries its layer's claim
 * (`LayerSurface.fromDocument`): the layer's own pixels, its `source` never drawn over them.
 */
export type HeldPicture = { picture: RenderTexture; claimed: boolean }

/** A surface's saved pixels not in it yet: waiting for it, or `loading` on their way into it. */
export type IncomingBytes = { bytes: Uint8Array<ArrayBuffer>; loading: boolean }

/** The small pictures of one layer: its pixels and its mask, each when it has one. */
export type LayerThumbnails = { pixels?: string; mask?: string }

/** Which of a layer's two surfaces the brush writes on. */
export type PaintSurface = 'pixels' | 'mask'

/** What a mask is filled with as it is given: everything shown, everything hidden, or a region. */
export type MaskFill = 'reveal' | 'hide' | Exclude<CanvasSelection, null>

/**
 * What waits for a surface's pixels to be in (`afterPixels`): `run`, handed the history entry that
 * asked — null for none, or once that entry has left the history (`releaseSteps`).
 */
export type AwaitingPixels = { run: (owner: string | null) => void; owner: string | null }

/**
 * The grey a colour paints on a mask, which reads one channel: its luma, as image editors turn a
 * colour to grey — a red brush hides as much as a red that dark would. The weights the grading
 * passes read, so a mask painted with a colour and a Threshold over it agree on its grey.
 */
export function greyOf(color: number): number {
  const [red, green, blue] = LUMA_WEIGHTS
  const luma = Math.round(
    red * ((color >> 16) & 0xff) + green * ((color >> 8) & 0xff) + blue * (color & 0xff),
  )
  return (luma << 16) | (luma << 8) | luma
}

/**
 * What `color` paints on `surface` in bytes: itself on the pixels, its grey on a mask (`greyOf`), a
 * coverage, which no light is. A float picture's pixels take their light from `pixelInk`.
 */
export function inkOn(surface: PaintSurface, color: number): number {
  return surface === 'mask' ? greyOf(color) : color
}

/** Light in a float picture (linear, past 1 kept) as the swatch that shows it: sRGB, cut at 1. */
export const swatchOf = (light: readonly number[]): number =>
  packedColour(colourFromLinearRgb(light)) ?? 0

/**
 * A colour as a write lays it: packed RGB, and the blend it is laid in — on a float picture's
 * pixels, white, its light in floats beside it (`light`, linear, straight), which `inkPass` lays.
 */
export type Ink = { color: number; blend: BLEND_MODES; light: readonly number[] | null }

/**
 * What a stroke or a fill lays on `target`: `color` as `inkOn` has it, in the target's blend, and
 * `null` — what takes colour away — as is, unless a hole would be wrong, where Photoshop's eraser
 * lays the background colour instead: on a mask, which reads one channel and would hide as black
 * does, and on pixels whose transparency is locked. Taken away is white in `erase`: on a
 * transparent layer, white laid would just be white.
 */
export function laidOn(target: BrushTarget, color: number | null, background: number): Ink {
  const ink = color ?? (target.paints === 'mask' || target.keepsAlpha ? background : null)
  if (ink === null) return { color: WHITE, blend: 'erase', light: null }
  const blend = blendOf(target)
  if (target.paints === 'pixels') return pixelInk(ink, target.linear, blend)
  return { color: greyOf(ink), blend, light: null }
}

/**
 * `color` as it is laid on a picture's pixels, in `blend`: itself on bytes; on floats white, its
 * light beside it, times `stops` doublings — a caption's or a shape's intensity (`Intensity`).
 */
export function pixelInk(color: number, linear: boolean, blend: BLEND_MODES, stops = 0): Ink {
  if (!linear) return { color, blend, light: null }
  const scale = 2 ** stops
  return { color: WHITE, blend, light: linearRgbOf(colourOf(color)).map(value => value * scale) }
}

/**
 * One surface's pixels, on their way to a file or back — a PNG, as bytes.
 *
 * Never base64. A 2048² stack of ten layers is up to two hundred megabytes of text, held at the
 * same instant by the window that encoded it and the process that decodes it — and a data URL of
 * one would be kept for the session by the loader's cache, which is keyed on the whole string.
 */
export type LayerPixels = {
  layerId: string
  /** A layer keeps two surfaces: the picture, and the mask painted over it. */
  mask: boolean
  /**
   * Over an `ArrayBuffer` and not an `ArrayBufferLike`, which is what makes it a `BlobPart`:
   * spelt loosely, restoring a 2048² layer copied the whole of it only to narrow the type.
   */
  data: Uint8Array<ArrayBuffer>
}

/**
 * Where a stroke lands, and how to get there. `toSurface` maps the document onto the surface's
 * own pixels: the sprite that shows them carries the layer's transform, so artwork drawn where
 * the cursor is would otherwise be displaced by exactly that transform.
 *
 * Taken once when the gesture opens rather than per move: the layer cannot be transformed while
 * the pointer is captured, and re-deriving it per `pointermove` was also re-resolving the active
 * layer, which a stroke must not do.
 */
export type BrushTarget = {
  key: string
  surface: LayerSurface
  toSurface: Affine
  /** The way back, from the surface's pixels into the document: where a cut pass is drawn. */
  toDocument: Affine
  /** Which of the layer's two surfaces `surface` is. */
  paints: PaintSurface
  /** Whether the layer's transparency is locked — never on a mask, which has no lock. */
  keepsAlpha: boolean
  /**
   * Whether `surface` holds light rather than bytes in sRGB — a float picture's pixels, never its
   * mask: a colour is laid on it in linear light (`pixelInk`).
   */
  linear: boolean
}

/**
 * The blend every write on `target` lays colour in: atop on locked transparency (`KEEPING_ALPHA`),
 * each pixel's alpha kept as it was, `normal` otherwise.
 */
export const blendOf = (target: BrushTarget): BLEND_MODES =>
  target.keepsAlpha ? KEEPING_ALPHA : 'normal'

/**
 * How far a text drag has to reach before it counts as one, in document units. Below it the hand
 * meant a click, and a click opens the default box — a caption three pixels wide is nobody's ask.
 */
export const MIN_TEXT_DRAG = 8

export const sizeOf = (rect: Rect): Size => ({ width: rect.width, height: rect.height })

/** Where a block of words hangs in its box. `justify` fills the width, so it starts at the edge. */
export function alignedIn(align: TextAlign, box: number, block: number): number {
  if (align === 'center') return Math.max(0, (box - block) / 2)
  if (align === 'right') return Math.max(0, box - block)
  return 0
}

/**
 * The shape a layer holds, back as geometry — its two points, or its path, are already in its
 * own space.
 */
export function shapeOf(layer: ShapeLayer): ShapeGeometry {
  if (layer.shape === 'path') return { kind: 'path', contours: contoursOf(layer.subpaths ?? []) }
  return shapeGeometry(layer.shape, layer.from, layer.to, {
    sides: layer.sides,
    constrain: false,
  })
}

/** A number per object, the same while it lives (`identityOf`). */
const IDENTITIES = new WeakMap<object, number>()
let identities = 0

/**
 * A number standing for `value` in a key: the stack's data is never changed in place, so the same
 * object is the same content — keyed by identity, a path of thousands of anchors is not written
 * out as text at every reconcile. A copy of equal content (a file read again) costs one redraw.
 */
const identityOf = (value: object): number => cachedOn(IDENTITIES, value, () => (identities += 1))

/**
 * What a drawn layer's texture was last rasterized from — an unchanged key costs no redraw.
 * `null` for a layer that holds its own pixels, which no state can redraw.
 */
export function drawingKey(layer: Layer): string | null {
  if (layer.kind === 'text') {
    return [
      layer.text,
      layer.size,
      layer.color,
      fontKey(layer.font),
      layer.box?.width,
      layer.box?.height,
      layer.align,
      layer.lineHeight,
      layer.tracking,
      layer.intensity,
      layer.along && identityOf(layer.along),
    ].join('|')
  }
  if (layer.kind !== 'shape') return null

  return [
    layer.shape,
    layer.from.x,
    layer.from.y,
    layer.to.x,
    layer.to.y,
    layer.sides,
    layer.fill,
    layer.stroke?.color,
    layer.stroke?.width,
    layer.intensity,
    layer.subpaths && identityOf(layer.subpaths),
  ].join('|')
}

/** A grading pass: the container the filter runs over, and the filter itself. */
export type AdjustPass = Container & { filter: LayerGrading }

/**
 * What lays a texture in place of what is there — a read into a working texture
 * (`CanvasStrokes.readInto`), a tile an undo pours back (`PixelPatches`): a sprite in `REPLACING`,
 * and the container holding it. Pixi lays the node a render is handed in `normal`, whatever its
 * blend, so a sprite handed alone would lay its texture OVER what the target held. What else the
 * holder holds is laid after it, in the same pass.
 */
export type Reader = { holder: Container; sprite: Sprite }

/** A reader of `texture`, or of nothing yet: its sprite takes one before each render. */
export function readerOf(texture?: Texture): Reader {
  const sprite = new Sprite(texture)
  sprite.blendMode = REPLACING
  const holder = new Container()
  holder.addChild(sprite)
  return { holder, sprite }
}

/**
 * A reader let go: its holder and its sprite, never what else the holder holds — each its owner's —
 * nor a texture, which is the surface read or a patch's.
 */
export function dropReader({ holder, sprite }: Reader): void {
  const node = { children: false, texture: false, textureSource: false }
  holder.destroy(node)
  sprite.destroy(node)
}
