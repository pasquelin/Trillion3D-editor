import {
  type ColorMatrixFilter,
  type Container,
  type Graphics,
  RenderTexture,
  type Renderer,
  Sprite,
  type Texture,
} from 'pixi.js'
import { token } from '../core/palette'
import { type Rect, type Subpath, type Transform } from './canvasState'
import { type Corners, type HandleHit, type HandleId } from './handles'
import { resizeCursor, rotateCursor, type Facing } from './cursors'
import { type OverlayColors } from './CanvasOverlay'
import { type Axis } from './guides'
import type { Affine } from './layerSpace'
import { PATCH_BUDGET } from './PixelPatches'
import type { Point, Size } from '../core/geometry'
import type { CanvasTool } from './canvasTool'
import type { BrushTarget } from './canvasEngineSupport1'
import type { CanvasSelection } from './canvasSelection'
import type { SelectionMode } from './selectionOps'
import type { Rework } from './retouchFilter'
import type { PenEdit } from './penEdits'

/** The stencil that cuts a clipped layer out of the one below it, and what holds the pair. */
export type ClipProxy = { baseId: string; sprite: Sprite; host: Container }

/**
 * A stroke that reads its own surface as it goes — the clone stamp's, the blur's, the sharpen's:
 * how far off it reads, the point read last, which the overlay marks for the clone, the pass it
 * draws what it read through (null for the clone, which lays it as it is), and what weighs a dab —
 * the brush's opacity, or the strength.
 *
 * Then what every dab lays, built at the press and reused, as the stamp is: a dab runs per
 * `pointermove`. `reader` draws the surface into `scratch`, the region under the dab only — a
 * texture drawn into itself is a feedback loop — and `cut` is the part of `scratch` that region
 * fills. `sample` draws `cut` under `mask`, which shows `disc`: the dab's soft disc as an alpha
 * mask, weighed. The clone lays that pair, `masked`, over the surface. A pass draws it into
 * `patch` instead, which `laid` adds where `eraser` — `disc` again — has taken the old pixels
 * away (`content`). Each texture is grown when a dab outgrows it, and never shrunk.
 */
export type Sampling = {
  offset: Point
  at: Point
  rework: Rework | null
  weight: number
  reader: Sprite
  scratch: RenderTexture | null
  cut: Texture | null
  sample: Sprite
  mask: Sprite
  masked: Container
  disc: RenderTexture | null
  patch: RenderTexture | null
  eraser: Sprite
  laid: Sprite
  content: Container
}

/**
 * What puts each pixel's alpha back after a write on a layer whose transparency is locked, kept
 * from one write of a gesture to the next as `Sampling` is. `reader` draws the surface's region
 * into `before`, ahead of the write, and into `after`, behind it. Then, in one pass, `hole` empties
 * the region and `colour` lays `after` back through `pass` — each pixel's colour at full coverage —
 * under `kept`, which shows `before` on its alpha: the colour written, at the alpha each pixel had.
 */
export type Locking = {
  reader: Sprite
  before: RenderTexture | null
  after: RenderTexture | null
  pass: ColorMatrixFilter
  hole: Graphics
  kept: Sprite
  colour: Sprite
  sheet: Container
}

/** What the pointer is doing, if anything: the gestures are exclusive by construction. */
export type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; from: Point }
  | { kind: 'guide'; id: string; axis: Axis }
  | { kind: 'paint'; from: Point; target: BrushTarget }
  /**
   * `origin` is where the layer stood when the drag began: every step is absolute from it. `level`
   * is what the groups holding the layer draw it by, here and in the three drags below: the hand
   * moves in the document, the layer's own transform is written under its groups.
   */
  | { kind: 'move'; id: string; from: Point; origin: Point; level: Affine }
  /**
   * Carving a region from `from`. `mode` is how it will meet the selection already there, read
   * once at the press; `squares` is false when Shift chose that mode, so the one key does not
   * also square the box.
   */
  | { kind: 'select'; from: Point; mode: SelectionMode; squares: boolean }
  /**
   * Dragging the selection itself. `origin` is where it stood at the press, so every step is
   * absolute from it; `moved` tells a drag from a click, which deselects as it does outside.
   */
  | {
      kind: 'selectMove'
      from: Point
      origin: Exclude<CanvasSelection, null>
      moved: boolean
    }
  /** Drawing a fresh crop frame from `from`; the frame itself lives on past the drag. */
  | { kind: 'crop'; from: Point }
  /** Pulling one grip of the placed crop frame. `origin` is the frame the drag started on. */
  | { kind: 'cropHandle'; handle: HandleId; origin: Rect }
  /**
   * The drag's two points, in document units. `to` is held rather than derived on release: it is
   * the point AFTER shift has been applied, and the layer must store the square that was drawn.
   */
  // `origin` is where the hand PRESSED, kept raw: the box grows away from the far end, so
  // which way it grows changes the moment a drag crosses back over its own anchor.
  | { kind: 'shape'; origin: Point; from: Point; to: Point }
  /**
   * The line a gradient runs along, in document units: the foreground at `from`, the background
   * at `to`. Laid on the release, never during the drag — one pass, one undo step.
   */
  | { kind: 'gradient'; from: Point; to: Point }
  /** Sizing a caption's box by its diagonal. A drag of nothing is a click, which opens one. */
  | { kind: 'text'; from: Point; to: Point }
  /** Pulling one grip of a caption's box. `box` and `origin` are what it stood at when taken. */
  | {
      kind: 'textBox'
      id: string
      handle: HandleId
      box: Size
      origin: Transform
      level: Affine
    }
  /** `origin` is the transform the layer had when the drag began: every step is absolute. */
  | {
      kind: 'handle'
      id: string
      handle: HandleId
      from: Point
      origin: Transform
      level: Affine
    }
  /** Turning by the zone outside a corner. `center` is the middle the layer pivots about. */
  | { kind: 'rotate'; id: string; center: Point; from: Point; origin: Transform; level: Affine }
  /**
   * A press of the pen on path `pathId` and its drag: `base` is the path as the press left it —
   * an anchor laid, one deleted, the subpath closed — and `edit` what the drag pulls; every step
   * is written whole from `base`, so a click and its drag are one step. `moved` tells a drag from
   * a click, which leaves the anchor a corner.
   */
  | { kind: 'pen'; pathId: string; base: Subpath[]; edit: PenEdit; from: Point; moved: boolean }
  /**
   * Drawing slice `id` from `from` (`origin` null), or pulling one: by a grip, or by its inside
   * (`move`), `origin` the box it had at the press.
   */
  | { kind: 'slice'; id: string; from: Point; origin: Rect | null; grip: HandleId | 'move' | null }

export const NO_GESTURE: Gesture = { kind: 'none' }

/**
 * The tools that lay a disc down where the hand is, and so the ones the ring stands for. The
 * fill floods a region rather than stamping one, and the shapes are drawn corner to corner:
 * neither says anything about the brush's footprint.
 */
export const RINGED_TOOLS: ReadonlySet<CanvasTool> = new Set([
  'brush',
  'pencil',
  'eraser',
  'clone',
  'blur',
  'sharpen',
])

/**
 * The tools that write on the armed layer's surface, and so the ones a layer can refuse. Neither
 * the text tool nor the shape tool is one: each lands a LAYER of its own rather than writing on
 * what is armed, so a padlock on the armed layer has nothing to say about them — and a cursor
 * that answers `not-allowed` over a gesture that works is worse than no cursor at all.
 * The eyedropper reads, and the selection tools carve out a region rather than a layer.
 */
export const WRITING_TOOLS: ReadonlySet<CanvasTool> = new Set([
  'brush',
  'pencil',
  'eraser',
  'clone',
  'blur',
  'sharpen',
  'fill',
  'gradient',
])

/**
 * Which gestures hold a layer open in the history, so releasing one closes its entry. `textBox`
 * calls `beginDrag` like the other three and was missing here, which left the entry open: the two
 * alignment clicks after a box pull carry one id, merged, and went back on a single ⌘Z.
 */
export const LAYER_DRAGS: ReadonlySet<Gesture['kind']> = new Set([
  'move',
  'handle',
  'rotate',
  'textBox',
])

/** Both arms carry `id`, so two hovers compare without pairing their kinds again. */
export function sameHit(one: HandleHit | null, other: HandleHit | null): boolean {
  if (!one || !other) return one === other
  return one.kind === other.kind && one.id === other.id
}

/** What a hover or a press may take hold of, and how the cursor over it should be turned. */
export type HoverBox = { corners: Corners; reach: number; facing: Facing }

/**
 * The layer's own rotation and mirroring turn the arrow, never the geometry of the box: a grip
 * pulls along its nominal direction, and the box's proportions have nothing to say about it.
 */
export function cursorFor(hit: HandleHit, facing: Facing): string {
  return hit.kind === 'rotate' ? rotateCursor(hit.id, facing) : resizeCursor(hit.id, facing)
}

/** Which token each part of the overlay is painted with. The values live in `index.css`. */
export const OVERLAY_TOKENS: Record<keyof OverlayColors, string> = {
  frame: '--color-border',
  guide: '--color-accent-soft',
  // A step above the chassis, not level with it: the bands sit on the darkest surface of the
  // studio, and at chassis they read as a continuation of it rather than as a scale to measure
  // against. The ticks come up with the background — `border` on `elevated` is barely a shade
  // apart, and graduations nobody can see are the same as no rulers at all.
  rulerBackground: '--color-elevated',
  rulerText: '--color-muted',
  rulerTick: '--color-muted',
  accent: '--color-accent',
  marqueeLight: '--color-marquee-light',
  marqueeDark: '--color-marquee-dark',
  gridCell: '--color-grid-cell',
  scrim: '--color-scrim',
}

/**
 * Legible on the studio's greys, and only ever used before a canvas exists to read from.
 *
 * Every value restates its token's DARK declaration, and a test pins the pair: `token()` answers
 * empty for a name `index.css` no longer declares, so a renamed token would quietly make this
 * table the real source of the overlay's colours instead of its last resort.
 */
export const FALLBACK_COLORS: OverlayColors = {
  frame: '#34363a',
  guide: 'rgba(52, 110, 242, 0.55)',
  rulerBackground: '#3c3f44',
  rulerText: '#91959b',
  rulerTick: '#91959b',
  accent: '#346ef2',
  marqueeLight: '#ffffff',
  marqueeDark: '#000000',
  gridCell: '#8080808c',
  scrim: '#00000099',
}

export const RULER_FAMILY = 'system-ui, sans-serif'

/** `--text-micro` at scale 1, for a canvas not yet in a document — as `FALLBACK_COLORS` is. */
export const RULER_FONT_SIZE = '9px'

export const FALLBACK_RULER_FONT = `${RULER_FONT_SIZE} ${RULER_FAMILY}`

export function readColors(element: HTMLElement): OverlayColors {
  const read = (part: keyof OverlayColors): string =>
    token(element, OVERLAY_TOKENS[part]!) || FALLBACK_COLORS[part]!

  return {
    frame: read('frame'),
    guide: read('guide'),
    rulerBackground: read('rulerBackground'),
    rulerText: read('rulerText'),
    rulerTick: read('rulerTick'),
    accent: read('accent'),
    marqueeLight: read('marqueeLight'),
    marqueeDark: read('marqueeDark'),
    gridCell: read('gridCell'),
    scrim: read('scrim'),
  }
}

export const bytesOf = (texture: RenderTexture): number => texture.width * texture.height * 4

/**
 * Draws `source` into `target`, cleared first — what copying a surface, pouring one back, recutting
 * it and shrinking it to a thumbnail all are. `setUp` places, turns or grades the sprite it is
 * carried by; the source is someone else's, so only that sprite goes afterwards.
 */
export function pour(
  renderer: Renderer,
  source: Texture,
  target: Texture,
  setUp?: (carried: Sprite) => void,
): void {
  const carried = new Sprite(source)
  setUp?.(carried)
  renderer.render({ container: carried, target, clear: true })
  carried.destroy({ texture: false, textureSource: false })
}

/**
 * `held` when it holds `size`, else a texture grown to it — never shrunk, so a stroke allocates
 * one a handful of times at most — and `held` let go.
 */
export function grownTo(held: RenderTexture | null, size: Size): RenderTexture {
  if (held && held.width >= size.width && held.height >= size.height) return held
  const grown = RenderTexture.create({
    width: Math.max(size.width, held?.width ?? 0),
    height: Math.max(size.height, held?.height ?? 0),
    resolution: 1,
  })
  held?.destroy(true)
  return grown
}

/**
 * `region` of the surface `reader` draws, into the corner of `into`, cleared first: what a write
 * reads of the surface it is about to change, a texture being unable to draw into itself.
 */
export function readInto(renderer: Renderer, reader: Sprite, region: Rect, into: Texture): void {
  reader.position.set(-region.x, -region.y)
  renderer.render({ container: reader, target: into, clear: true })
}

/** A copy of a texture, at its size: what an undo pours back, or a pass reads while it writes. */
export function copyOf(renderer: Renderer, texture: Texture): RenderTexture {
  const copy = RenderTexture.create({ width: texture.width, height: texture.height, resolution: 1 })
  pour(renderer, texture, copy)
  return copy
}

/**
 * What the surfaces of departed layers may hold on the card, and it is a SECOND pool beside the
 * undo tiles rather than a share of theirs — a quarter of their budget, so an image tab is
 * capped at `PATCH_BUDGET` + this + its live surfaces, not at twice the tiles.
 *
 * Sized for the gesture it exists for: merging or removing hands back one surface, and the undo
 * that wants it comes within a few steps. Holding a whole flatten of a large document is not
 * what this buys.
 */
export const DEPARTED_BUDGET = PATCH_BUDGET / 4

/**
 * How many engines of this window hold each asset URL.
 *
 * `Assets` is a singleton of the WINDOW, so an engine unloading on its own dispose took the
 * texture away from every other tab still drawing that same picture — the survivor then reloaded
 * and re-decoded it. Counted here because that is where the cache lives: at the module.
 */
const leases = new Map<string, number>()

export function lease(url: string): void {
  leases.set(url, (leases.get(url) ?? 0) + 1)
}

/** Whether that was the LAST holder — the only moment the window's cache may let it go. */
export function released(url: string): boolean {
  const held = (leases.get(url) ?? 1) - 1
  if (held > 0) {
    leases.set(url, held)
    return false
  }
  leases.delete(url)
  return true
}
