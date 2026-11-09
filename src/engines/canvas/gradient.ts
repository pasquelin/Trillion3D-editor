import type { Rect } from './canvasState'
import type { Point } from '../core/geometry'

/** The two colours a gradient runs between, and how much of what is under it shows through. */
export type GradientInk = { from: number; to: number; opacity: number }

/**
 * How a sheet laying a linear gradient over `frame` is drawn: the gradient's two ends and the
 * rectangle in the sheet's own units, and whether the sheet is mirrored top to bottom to put them
 * back where the hand drew them.
 */
type GradientSheet = { start: Point; end: Point; rect: Rect; mirrored: boolean }

/**
 * The sheet a gradient from `from` to `to` is laid with, or null for a line of no length, which
 * has no direction to run in.
 *
 * Mirrored when the line climbs one axis while it descends the other. Pixi 8 holds a gradient flat
 * past its ends by swapping each axis it runs backwards on separately, which turns such a line
 * about its other diagonal: one from the bottom left to the top right came out from the top left
 * to the bottom right. Drawn upside down, the line runs the same way on both axes, which Pixi
 * swaps whole and gets right.
 */
export function gradientSheet(frame: Rect, from: Point, to: Point): GradientSheet | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return null
  if (dx * dy >= 0) return { start: from, end: to, rect: frame, mirrored: false }
  return {
    start: { x: from.x, y: -from.y },
    end: { x: to.x, y: -to.y },
    rect: { ...frame, y: -frame.y - frame.height },
    mirrored: true,
  }
}

/**
 * The five gradients Photoshop's tool lays, each from the foreground at `from` to the background
 * at `to`: along the line (linear), in rings about `from` (radial), swept round `from` (angle),
 * mirrored either side of `from` (reflected), in squares turned to the line (diamond).
 */
export type GradientKind = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond'

export const GRADIENT_KINDS: readonly GradientKind[] = [
  'linear',
  'radial',
  'angle',
  'reflected',
  'diamond',
]

/** What the gradient tool lays: its kind, and with `reverse` the background first. */
export type GradientStyle = { kind: GradientKind; reverse: boolean }

/** Photoshop's: linear, the foreground first. */
export const DEFAULT_GRADIENT: GradientStyle = { kind: 'linear', reverse: false }

/**
 * How far along a gradient the point `x`, `y` lies, the line from `from` running `run`: 0 where the
 * first colour stands, 1 where the second does, held at both past them. The angle sweeps
 * counterclockwise on screen from the line round to it again, as Photoshop's does; a line of no
 * length runs nowhere and holds the first colour. Worked out once per line: a picture of millions
 * of pixels reads it without building a point for each.
 */
function along(kind: GradientKind, from: Point, run: Point): (x: number, y: number) => number {
  const squared = run.x * run.x + run.y * run.y
  if (squared === 0) return () => 0
  return (x, y) => {
    const px = x - from.x
    const py = y - from.y
    // Along the line and across it, in lengths of the line.
    const ahead = (px * run.x + py * run.y) / squared
    const aside = (run.x * py - run.y * px) / squared
    if (kind === 'linear') return clamped(ahead)
    if (kind === 'reflected') return clamped(Math.abs(ahead))
    if (kind === 'radial') return clamped(Math.hypot(ahead, aside))
    if (kind === 'diamond') return clamped(Math.abs(ahead) + Math.abs(aside))
    // y grows down: a turn counterclockwise on screen is a negative one across the line.
    const turn = Math.atan2(-aside, ahead)
    return (turn < 0 ? turn + Math.PI * 2 : turn) / (Math.PI * 2)
  }
}

const clamped = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)

/**
 * A reflected gradient as a linear one, which Pixi lays: from the mirror of `to` through `from`
 * to `to`, its colour stops second, first, second.
 */
export const reflectedLine = (from: Point, to: Point): { from: Point; to: Point } => ({
  from: { x: 2 * from.x - to.x, y: 2 * from.y - to.y },
  to,
})

/** How finely a gradient's colours are told apart: four steps a level of an 8-bit channel. */
const RAMP_STEPS = 1024

/**
 * The opaque pixels, row by row, of a gradient Pixi has no fill for — radial, angle, diamond —
 * over `area` of the picture, `cells` across and down: each cell its centre's colour, the two
 * colours (`0xrrggbb`) mixed as a canvas gradient mixes them. Drawn stretched over `area`, the
 * cells being fewer than its pixels only past the selection cells' cap.
 */
export function gradientPixels(
  kind: GradientKind,
  line: { from: Point; to: Point },
  colours: { from: number; to: number },
  area: Rect,
  cells: { width: number; height: number },
): Uint8Array {
  const ramp = rampOf(colours.from, colours.to)
  const { width, height } = cells
  const pixels = new Uint8Array(width * height * 4)
  const words = new Uint32Array(pixels.buffer)
  const spanX = area.width / width
  const spanY = area.height / height
  const at = along(kind, line.from, { x: line.to.x - line.from.x, y: line.to.y - line.from.y })
  for (let row = 0; row < height; row += 1) {
    const y = area.y + (row + 0.5) * spanY
    for (let column = 0; column < width; column += 1) {
      const step = Math.round(at(area.x + (column + 0.5) * spanX, y) * (RAMP_STEPS - 1))
      words[row * width + column] = ramp[step]
    }
  }
  return pixels
}

/** Every step from one colour to the other, each a pixel's four bytes in memory order. */
function rampOf(from: number, to: number): Uint32Array {
  const ramp = new Uint32Array(RAMP_STEPS)
  const bytes = new Uint8Array(ramp.buffer)
  for (let step = 0; step < RAMP_STEPS; step += 1) {
    const t = step / (RAMP_STEPS - 1)
    for (let channel = 0; channel < 3; channel += 1) {
      const shift = 16 - channel * 8
      const one = (from >> shift) & 0xff
      const other = (to >> shift) & 0xff
      bytes[step * 4 + channel] = Math.round(one + (other - one) * t)
    }
    bytes[step * 4 + 3] = 255
  }
  return ramp
}
