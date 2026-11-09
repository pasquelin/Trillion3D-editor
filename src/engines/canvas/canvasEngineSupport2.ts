import {
  BufferImageSource,
  Container,
  type DestroyOptions,
  Rectangle,
  RenderTexture,
  type Filter,
  type Renderer,
  Sprite,
  Texture,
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
import type { CanvasTool, HealTool } from './canvasTool'
import type { BrushTarget, Reader } from './canvasEngineSupport1'
import type { CanvasSelection } from './canvasSelection'
import type { SelectionMode } from './selectionOps'
import type { Rework } from './retouchFilter'
import type { RetouchEffect } from './retouch'
import type { Heal } from './healFilter'
import type { BrushSettings } from './brush'
import type { StrokeBuffer } from './strokeBuffer'
import type { PenEdit } from './penEdits'
import { formatOf, BYTES, textureIn, textureLike } from './surfaceFormat'

/** The stencil that cuts a clipped layer out of the one below it, and what holds the pair. */
export type ClipProxy = { baseId: string; sprite: Sprite; host: Container }

/**
 * The disc a tip is drawn for: its radius, its spread, the map onto the surface's pixels, and
 * whether it paints whole pixels (`paintsWholePixels`).
 */
export type TipShape = {
  radius: number
  spread: number
  whole: boolean
  a: number
  b: number
  c: number
  d: number
}

/**
 * The dab a stroke stamps, drawn once for a shape and kept while it is among the last drawn
 * (`tipFor`): its texture, in surface pixels, the dab's centre at its middle, and the disc it was
 * drawn for.
 */
export type Tip = { texture: RenderTexture; shape: TipShape }

/** Whether a tip drawn for `drawn` serves `wanted`: the same numbers, one by one. */
export const sameTip = (drawn: TipShape, wanted: TipShape): boolean =>
  drawn.radius === wanted.radius &&
  drawn.spread === wanted.spread &&
  drawn.whole === wanted.whole &&
  drawn.a === wanted.a &&
  drawn.b === wanted.b &&
  drawn.c === wanted.c &&
  drawn.d === wanted.d

/** The tools whose stroke lays a dab where the hand goes: the ones `openStroke` opens. */
export type DabTool = Extract<
  CanvasTool,
  'brush' | 'pencil' | 'eraser' | 'clone' | 'heal' | 'spotHeal' | 'blur' | 'sharpen'
>

/**
 * The four that lay what they pile up (`StrokeBuffer`), where the blur and the sharpen rework and
 * the healing brushes heal.
 */
type LayingTool = Exclude<DabTool, RetouchEffect | HealTool>

/**
 * What a stroke lays with, held on it from its press — the hand's, or what a call names: its brush
 * and how hard the blur and the sharpen work. The hand's changes reach its stroke under way from
 * the next dab on (`setBrush`, `setStrength`).
 */
export type StrokeSettings = { brush: BrushSettings; strength: number }

/**
 * Sprites a stroke draws, one an item — its tip stamped at each dab of a move, the photographs
 * laid over a read — and the layer holding those drawn this time: made as they are first needed,
 * and kept for the stroke (`spriteAt`).
 */
export type Sprites = { layer: Container; sprites: Sprite[] }

/** A sprite showing nothing yet, laid in `blend`. */
export function spriteIn(blend: Sprite['blendMode']): Sprite {
  const sprite = new Sprite()
  sprite.blendMode = blend
  return sprite
}

/** The `at`-th sprite of `pool`, made the first time in `blend`, laid last in its layer. */
export function spriteAt(pool: Sprites, at: number, blend: Sprite['blendMode']): Sprite {
  let sprite = pool.sprites[at]
  if (!sprite) {
    sprite = spriteIn(blend)
    pool.sprites.push(sprite)
  }
  pool.layer.addChild(sprite)
  return sprite
}

/** `pool` let go, each node once, as `node` says — never what its sprites show. */
export function dropSprites(pool: Sprites, node: DestroyOptions): void {
  pool.layer.destroy(node)
  for (const sprite of pool.sprites) sprite.destroy(node)
}

/**
 * Where a stroke copies from — the clone stamp's and the healing brush's source: how far from the
 * hand (document pixels), and the point it read last, which the overlay marks.
 */
export type Source = { offset: Point; at: Point }

/**
 * The clone stamp's part of a stroke: where it reads from (`Source`), and its nodes, each over
 * what strokes read into (`Working`): what reads the surface (`reader`),
 * holding after its sprite the footprint that cuts the read to itself in the same pass (`cut`),
 * the pass laying the read into the copy where the footprint is — the footprint erased
 * (`erased`), the read added (`added`) — and the sprite laying the copy, cut to the coverage, over
 * the press (`shown`).
 */
export type Cloning = {
  source: Source
  reader: Reader
  cut: Sprite
  take: Container
  erased: Sprite
  added: Sprite
  shown: Sprite
}

/**
 * The blur's or the sharpen's part: its passes, the sprite drawn through them, and where that
 * sprite takes the pixels it reworks — read into a texture of their own first (`read`), the blur's
 * last pass needing them beside what the first made of them, or the surface itself (`surface`),
 * through a view: the sharpen's one pass reads the copy Pixi takes of its input before it binds
 * the surface it lays on.
 */
export type Reworking = {
  rework: Rework
  sample: Sprite
  source: { kind: 'read'; reader: Reader } | { kind: 'surface'; view: Texture }
}

/** A heal's first dab, and the stroke's way there: a unit vector of the surface, none yet. */
type HealedDab = { point: Point; along: Point | null }

/**
 * The healing brush's source, what reads the surface — for its dabs and for that source — and the
 * tiles the source's read reaches that the stroke has written already, laid over that read as the
 * press found them (`PixelPatches.before`), in a layer the reader draws after its own sprite.
 */
export type Sourcing = { source: Source; reader: Reader; pressed: Sprites }

/**
 * The healing brushes' part: their passes, kept from stroke to stroke (`Heal`); the healing
 * brush's source (`Sourcing`) — none for the spot healing brush, whose passes read the surface
 * themselves; then the first dab and the last dab's point: the way to a dab is the one from the
 * dab before, and the first is healed again as the stroke ends, its way known (`settleHeal`).
 */
export type Healing = {
  heal: Heal
  sourcing: Sourcing | null
  first: HealedDab | null
  last: Point | null
}

/**
 * A stroke under way, from its press to its release (`openStroke`): the surface it lays on, how
 * far along the next move its next dab lies (`dabsBetween`), and what it lays with.
 */
type StrokeBase = {
  target: BrushTarget
  toNext: number
  settings: StrokeSettings
}

/**
 * What its kind of stroke holds. The brush, the pencil, the eraser and the clone stamp pile their
 * dabs into a coverage laid over what the surface held at the press (`StrokeBuffer`), stamped by
 * the sprites in `stamps` when the tip is soft — and the clone stamp lays its copy rather than an
 * ink. The blur and the sharpen rework what lies under each dab, the healing brushes heal it.
 */
export type Stroke = StrokeBase &
  (
    | {
        kind: 'lay'
        tool: LayingTool
        buffer: StrokeBuffer
        stamps: Sprites
        clone: Cloning | null
      }
    | { kind: 'rework'; tool: RetouchEffect; rework: Reworking }
    | { kind: 'heal'; tool: HealTool; heal: Healing }
  )

/** Where `stroke` copies from: the clone stamp's or the healing brush's source; none else. */
export function sourceOf(stroke: Stroke): Source | null {
  if (stroke.kind === 'lay') return stroke.clone?.source ?? null
  return stroke.kind === 'heal' ? (stroke.heal.sourcing?.source ?? null) : null
}

/** What the pointer is doing, if anything: the gestures are exclusive by construction. */
export type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; from: Point }
  | { kind: 'guide'; id: string; axis: Axis }
  /** `from` is where the hand was last: the stroke itself holds what it lays on (`Stroke`). */
  | { kind: 'paint'; from: Point }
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
  /** A quick selection stroke, last at `from`: the selection grows dab by dab as it goes. */
  | { kind: 'quickSelect'; from: Point }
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
 * The tools that lay a disc down where the hand is. The fill floods a region rather than stamping
 * one, and the shapes are drawn corner to corner: neither says anything about the brush's footprint.
 */
const DAB_TOOLS: ReadonlySet<CanvasTool> = new Set<DabTool>([
  'brush',
  'pencil',
  'eraser',
  'clone',
  'heal',
  'spotHeal',
  'blur',
  'sharpen',
])

/** Whether `tool` lays dabs where the hand goes. */
export const isDabTool = (tool: CanvasTool): tool is DabTool => DAB_TOOLS.has(tool)

/**
 * Whether the ring stands for anything under `tool`: the dabs' footprint, and the quick
 * selection's — a brush too, though it selects rather than lays.
 */
export const isRinged = (tool: CanvasTool): boolean => isDabTool(tool) || tool === 'quickSelect'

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
  'heal',
  'spotHeal',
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

/**
 * Hangs `passes` on a node, written only when they change: Pixi copies and freezes the array on
 * every assignment, and this runs for every layer on every state handed in — sixty times a second
 * while one is dragged.
 */
export function hangPasses(node: Container, passes: readonly Filter[]): void {
  const now = node.filters ?? []
  if (now.length === passes.length && passes.every((pass, at) => now[at] === pass)) return
  node.filters = [...passes]
}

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

/**
 * `pixels`, already premultiplied, as a texture to draw with — a copy read off the card, a soft
 * selection's cells, a hard tip's coverage: multiplied again on its way up, a half-covered pixel
 * would lay a quarter. Its caller lets it go, source and all.
 */
export function premultipliedTexture(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Texture {
  const source = new BufferImageSource({
    resource: pixels,
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
  })
  return new Texture({ source })
}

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

/** A view of `texture`, its frame moved at each use (`frameTo`): `dynamic`, so sprites hear it. */
export const framedView = (texture: Texture): Texture =>
  new Texture({ source: texture.source, frame: new Rectangle(0, 0, 0, 0), dynamic: true })

/** `view` framed on `rect`, in the pixels of the texture it is a view of. */
export function frameTo(view: Texture, { x, y, width, height }: Rect): void {
  view.frame.x = x
  view.frame.y = y
  view.frame.width = width
  view.frame.height = height
  view.update()
}

/**
 * What a stroke reads into, again and again — the region under a dab, the clone stamp's copy and
 * the footprint it is cut to: grown when a use outgrows it and kept from stroke to stroke while it
 * is no larger than a tile (`CanvasStrokes.keptSmall`), so it is allocated a handful of times in
 * an engine's life; and `view`, the part of it the current use fills, which is all a sprite
 * showing it draws: past it lies what a larger, earlier use left.
 */
export type Working = { texture: RenderTexture; view: Texture }

/**
 * `held` made ready for a use of `size`, grown if it must be, its view framed on that size — in the
 * format of `like`, the surface whose pixels it holds (bytes, without one): made again in another,
 * a stroke on a float picture never reading through bytes.
 */
export function workingFor(held: Working | null, size: Size, like?: Texture): Working {
  const format = like ? formatOf(like) : BYTES
  // Grown from what it held, in its format; one of another format starts again.
  const kept = held && formatOf(held.texture) === format ? held : null
  let working = kept
  if (!working || working.texture.width < size.width || working.texture.height < size.height) {
    const texture = textureIn(
      {
        width: Math.max(size.width, kept?.texture.width ?? 0),
        height: Math.max(size.height, kept?.texture.height ?? 0),
      },
      format,
    )
    dropWorking(held)
    working = { texture, view: framedView(texture) }
  }
  frameTo(working.view, { x: 0, y: 0, width: size.width, height: size.height })
  return working
}

export function dropWorking(working: Working | null): void {
  working?.view.destroy()
  working?.texture.destroy(true)
}

/**
 * `region` of the texture `reader` reads, into the corner of `into`, in place of what `into` held
 * there: what a write reads of the surface it is about to change, a texture being unable to draw
 * into itself. `into` is a view (`Working.view`): its frame is the viewport, so nothing past the
 * region is drawn. Cleared first only when the region leaves the texture — the clone stamp's
 * source past an edge — where nothing would be drawn: a clear takes the whole texture, whatever
 * the view.
 */
export function readInto(
  renderer: Renderer,
  { holder, sprite }: Reader,
  region: Rect,
  into: Texture,
): void {
  const { width, height } = sprite.texture
  const inside =
    region.x >= 0 &&
    region.y >= 0 &&
    region.x + region.width <= width &&
    region.y + region.height <= height
  sprite.position.set(-region.x, -region.y)
  renderer.render({ container: holder, target: into, clear: !inside })
}

/**
 * A copy of a texture, at its size and in its format: what an undo pours back, or a pass reads
 * while it writes — drawn through what `setUp` hangs on it, should it be faded or graded on the
 * way (`pour`).
 */
export function copyOf(
  renderer: Renderer,
  texture: Texture,
  setUp?: (carried: Sprite) => void,
): RenderTexture {
  const copy = textureLike(texture)
  pour(renderer, texture, copy, setUp)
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
