import { clamp } from '@shared/numeric'
import type { Point } from '../core/geometry'
import type { CanvasTool } from './canvasTool'

/**
 * What the brush, the eraser and the shape stroke are set to. Session state, not document
 * state: it is held by React and pushed into the engine, which never reads it back.
 *
 * It lives here rather than beside the engine so that the toolbar can name it without pulling
 * Pixi into a test that only wanted a number.
 */
export type BrushSettings = {
  /** A diameter, in document pixels. */
  size: number
  /** 0 to 1. 1 is a hard edge, 0 a fully feathered one. */
  hardness: number
  opacity: number
  /** Packed RGB, the form Pixi takes. */
  color: number
}

/**
 * The colour is NOT one, and that is what this type says: it belongs to the DOCUMENT rather than
 * to the brush — offered whatever the armed tool, exactly as `ImageDocumentBrush` draws it.
 */
export type BrushSetting = Exclude<keyof BrushSettings, 'color'>

/**
 * Which of the three each tool actually reads. An empty row means it reads no BRUSH setting —
 * the bucket still paints in the colour, which is not one.
 *
 * **It is the source, not a description of one.** `spreadOf` asks it rather than testing the
 * tool itself, so the bar and the engine cannot disagree about the hardness: a control that
 * moves nothing is the defect this table exists to close, and a second spelling of the rule
 * would reopen it on the first edit.
 *
 * Exhaustive by the typecheck: a tool added to `CanvasTool` without a row here does not build.
 * A tool that reads nothing gets an empty row rather than being left out — "reads nothing" is
 * an answer, "not in the table" is an oversight.
 */
export const BRUSH_SETTINGS_BY_TOOL: Readonly<Record<CanvasTool, readonly BrushSetting[]>> = {
  brush: ['size', 'hardness', 'opacity'],
  // Hard by definition, and that is the whole of what tells it from the brush.
  pencil: ['size', 'opacity'],
  eraser: ['size', 'opacity'],
  // The brush's disc, laid over pixels copied from elsewhere rather than over a colour.
  clone: ['size', 'hardness', 'opacity'],
  // The brush's disc, each dab healed whole: the repair takes its tone from around it, so there
  // is no opacity to dose it with.
  heal: ['size', 'hardness'],
  spotHeal: ['size', 'hardness'],
  // The brush's disc again; how hard they work is their strength, a setting of their own.
  blur: ['size', 'hardness'],
  sharpen: ['size', 'hardness'],
  // `size` is the stroke's width here rather than a disc's diameter.
  shape: ['size', 'opacity'],
  fill: [],
  // Laid at the brush's opacity: a half-opaque gradient fades the layer under it.
  gradient: ['opacity'],
  // A caption's colour and size live on the layer and are edited in the inspector.
  text: [],
  select: [],
  // Its tolerance and contiguity are its own, not the brush's.
  wand: [],
  // A disc that selects rather than paints: only its width means anything.
  quickSelect: ['size'],
  move: [],
  hand: [],
  crop: [],
  picker: [],
  // What « Stroke the path » lays along it: the brush's disc, as Photoshop strokes a path.
  pen: ['size', 'hardness', 'opacity'],
  slice: [],
  textPath: [],
}

/**
 * One pixel to five hundred and twelve. The floor is the smallest dab that leaves a mark; the
 * ceiling is half a 1024 document, past which a brush stops being a brush and becomes a fill.
 */
export const BRUSH_SIZE = { min: 1, max: 512 }

export const DEFAULT_BRUSH: BrushSettings = {
  size: 24,
  hardness: 0.8,
  opacity: 1,
  color: 0x000000,
}

/**
 * How far a fully soft edge reaches, as a fraction of the radius. Half: the dab keeps a solid
 * core at every setting, where a full radius would leave a cloud with no mark in the middle —
 * softness is meant to feather an edge, not to dissolve the brush.
 */
const FEATHER = 0.5

/**
 * Under this, a blur costs a full filter pass and moves no pixel a user can see: half a pixel of
 * spread is below what the edge of a disc already owes to antialiasing.
 */
const LEAST_VISIBLE_BLUR = 0.5

/**
 * How far the edge of a dab is spread, in document pixels — zero for a hard edge, and zero as
 * well whenever the answer would be too small to show.
 *
 * Here rather than in the engine so it can be read without Pixi: the number decides both the
 * filter's strength and how far the stroke reaches, and those two must not be computed twice.
 */
function blurRadius(brush: BrushSettings): number {
  const spread = (1 - clamp(brush.hardness, 0, 1)) * (brush.size / 2) * FEATHER
  return spread < LEAST_VISIBLE_BLUR ? 0 : spread
}

/**
 * How far the edge of `tool`'s dab is spread with `brush`, in document pixels — zero for every tool
 * whose row reads no hardness (`BRUSH_SETTINGS_BY_TOOL`), which the bar reads too, so slider and
 * edge cannot drift. The pencil is hard by definition, and that is the whole of what tells it from
 * the brush. The eraser is hard because its row says so, and nothing else holds it there: its dabs
 * pile into the stroke's coverage like the brush's (`StrokeBuffer`).
 */
export function spreadOf(tool: CanvasTool, brush: BrushSettings): number {
  return paintsWholePixels(tool) ? 0 : blurRadius(brush)
}

/**
 * Whether `tool`'s dabs paint whole pixels, aliased, as Photoshop's pencil does: the tools whose
 * row reads no hardness (`BRUSH_SETTINGS_BY_TOOL`) — the pencil, and the eraser, hard by the same
 * row, so that it takes back exactly what the pencil laid. Whole pixels never meet the GPU's fill
 * rule, which paints neither row under a smooth disc of 1 centred on the line between them.
 */
export const paintsWholePixels = (tool: CanvasTool): boolean =>
  !BRUSH_SETTINGS_BY_TOOL[tool].includes('hardness')

/**
 * Forgives a coordinate the float error of a stroke's own arithmetic: 150 + 100 × 0.29 comes out a
 * hair short of 179, which counts as on it.
 */
const ON_THE_LINE = 1e-6

/**
 * `at` (surface pixels) moved onto the grid a whole-pixel dab `across` texels wide is laid on: the
 * centre of the texel under it when `across` is odd, the nearest corner when it is even — so the
 * dab's texels land on the surface's, and an odd one paints the texel under the point.
 */
export function onTexelGrid(at: number, across: number): number {
  return across % 2 === 1 ? Math.floor(at + ON_THE_LINE) + 0.5 : Math.round(at + ON_THE_LINE)
}

/** The linear part of a map onto a surface: `x' = a x + c y`, `y' = b x + d y`. */
type Linear = { a: number; b: number; c: number; d: number }

/**
 * A whole-pixel dab of `radius` (document pixels) on a surface `linear` maps the document onto:
 * the texels whose centre lies inside the disc mapped there — an ellipse on a stretched or turned
 * layer — as a box `width` × `height` around the dab's centre, at its middle, and the run of texels
 * each row paints. The box takes the disc's size in texels along each axis, rounded — whose parity
 * says where the centre sits (`onTexelGrid`) — and a texel of room on each side.
 */
export function wholeDisc(
  radius: number,
  { a, b, c, d }: Linear,
): { width: number; height: number; runs: { x: number; y: number; width: number }[] } {
  const width = Math.max(1, Math.round(2 * radius * Math.hypot(a, c))) + 2
  const height = Math.max(1, Math.round(2 * radius * Math.hypot(b, d))) + 2
  const det = a * d - b * c
  const runs: { x: number; y: number; width: number }[] = []
  if (det === 0) return { width, height, runs }
  // A texel's offset from the centre, taken back into the document, lies within the radius:
  // (d·dx − c·dy)² + (a·dy − b·dx)² ≤ (r·det)², a quadratic in dx for each row.
  const A = b * b + d * d
  const reach = (radius * det) ** 2
  for (let row = 0; row < height; row += 1) {
    const dy = row + 0.5 - height / 2
    const B = -2 * dy * (a * b + c * d)
    const C = (a * a + c * c) * dy * dy - reach
    const room = B * B - 4 * A * C
    if (room < 0) continue
    const lo = (-B - Math.sqrt(room)) / (2 * A) + width / 2 - 0.5
    const hi = (-B + Math.sqrt(room)) / (2 * A) + width / 2 - 0.5
    const first = Math.max(0, Math.ceil(lo - ON_THE_LINE))
    const last = Math.min(width - 1, Math.floor(hi + ON_THE_LINE))
    if (last >= first) runs.push({ x: first, y: row, width: last - first + 1 })
  }
  return { width, height, runs }
}

/**
 * A hard dab's tip of `radius` (document pixels) on a surface `linear` maps the document onto: each
 * texel's coverage of the disc mapped there — an ellipse on a stretched or turned layer — from its
 * centre's distance to the edge, counted in texels: whole half a texel inside, nothing half a texel
 * outside, a ramp of one texel between, as a smooth disc is drawn, whatever the layer's scale.
 * Premultiplied white, in a box `width` × `height` around the dab's centre at its middle, with a
 * texel of rim.
 */
export function smoothDisc(
  radius: number,
  { a, b, c, d }: Linear,
): { width: number; height: number; pixels: Uint8Array<ArrayBuffer> } {
  const width = Math.ceil(2 * (radius * Math.hypot(a, c) + 1))
  const height = Math.ceil(2 * (radius * Math.hypot(b, d) + 1))
  const pixels = new Uint8Array(width * height * 4)
  const det = a * d - b * c
  if (det === 0) return { width, height, pixels }
  for (let row = 0; row < height; row += 1) {
    const dy = row + 0.5 - height / 2
    for (let column = 0; column < width; column += 1) {
      const dx = column + 0.5 - width / 2
      // The texel's offset taken back into the document, and how fast that length grows per texel
      // there — its gradient — which turns a distance in the document into one in texels.
      const u = (d * dx - c * dy) / det
      const v = (a * dy - b * dx) / det
      const along = Math.hypot(u, v)
      const slope = Math.hypot(u * d - v * b, v * a - u * c) / (Math.abs(det) * along)
      const coverage = along === 0 ? 1 : 0.5 - (along - radius) / slope
      const value = Math.round(clamp(coverage, 0, 1) * 255)
      pixels.fill(value, (row * width + column) * 4, (row * width + column) * 4 + 4)
    }
  }
  return { width, height, pixels }
}

/**
 * A step of the scale, as a ratio rather than a count of pixels: a fixed step crawls at 400 px
 * and leaps at 4. Half an octave, which is what puts a handful of presses between the extremes.
 */
const STEP = Math.SQRT2

export function resizedBrush(brush: BrushSettings, towards: 'larger' | 'smaller'): BrushSettings {
  const from = clamp(brush.size, BRUSH_SIZE.min, BRUSH_SIZE.max)
  // At least a pixel either way: at the bottom of the scale the ratio rounds to a standstill,
  // and a key that does nothing reads as a broken key rather than as a floor.
  const stepped =
    towards === 'larger'
      ? Math.max(from + 1, Math.round(from * STEP))
      : Math.min(from - 1, Math.round(from / STEP))

  return { ...brush, size: clamp(stepped, BRUSH_SIZE.min, BRUSH_SIZE.max) }
}

/** How far apart a stroke lays its dabs, in document pixels: a quarter of the brush, at least 1. */
export function dabSpacing(size: number): number {
  return Math.max(1, size / 4)
}

/**
 * Where one move's dabs fall: how far along it the first lies — what the moves before left of the
 * step, and never past a step, or a brush made smaller mid-stroke would wait out the old one's —
 * how many there are, a step apart up to its end, and what the move leaves of the step for the
 * next. Said once for the stroke and its count (`dabsAlong`), so the two cannot disagree. What it
 * leaves is never below zero: a dab rounded off the very end lands at the next move's start.
 */
function dabsOver(distance: number, step: number, toNext: number) {
  const along = Math.min(toNext, step)
  const count = along > distance ? 0 : Math.floor((distance - along) / step) + 1
  return { along, count, toNext: Math.max(0, along + count * step - distance) }
}

/**
 * The dabs one move from `from` to `to` lays, a dab every `step`, the first `toNext` along it —
 * what the moves before left of the step — and what this one leaves. Carried from move to move, so the
 * spacing is the brush's whatever the pointer's speed: a move shorter than what is left lays
 * nothing, where a dab per move laid one every pixel of a slow drag.
 */
export function dabsBetween(
  from: Point,
  to: Point,
  step: number,
  toNext: number,
): { points: Point[]; toNext: number } {
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  const over = dabsOver(distance, step, toNext)
  const points: Point[] = []
  for (let at = 0; at < over.count; at += 1) {
    const ratio = distance === 0 ? 0 : (over.along + at * step) / distance
    points.push({ x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio })
  }
  return { points, toNext: over.toNext }
}

/**
 * How many dabs a stroke through `points` lays, spaced as `stroke` spaces them — one at the first
 * point, then one every step along the line: the work a stroke laid by call asks of the page,
 * counted before any of it is done, a move at a time without placing one. Past `cap` it stops
 * counting and answers what it reached, which is over the cap.
 */
export function dabsAlong(points: readonly Point[], size: number, cap = Infinity): number {
  const step = dabSpacing(size)
  let dabs = points.length > 0 ? 1 : 0
  let toNext = step
  for (let at = 1; at < points.length && dabs <= cap; at += 1) {
    const from = points[at - 1]
    const to = points[at]
    if (!from || !to) continue
    const over = dabsOver(Math.hypot(to.x - from.x, to.y - from.y), step, toNext)
    dabs += over.count
    toNext = over.toNext
  }
  return dabs
}
