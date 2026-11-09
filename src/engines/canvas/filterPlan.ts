import { clamp } from '@shared/numeric'
import { DEG } from '@shared/vec3'
import type { Point, Size } from '../core/geometry'
import { vectorBy, type Affine } from './layerSpace'
import { halved, halvingBlur } from './halvingBlur'
import type { PictureFilter } from './pictureFilter'

/**
 * What a filter of the Filter menu is on the GPU, as data: the passes it runs, in order, each one
 * shader of `filterPasses.ts` with its uniforms — worked out here, apart from Pixi, so the numbers a
 * setting turns into are tested without a GPU. Every pass reads whole textures and writes a texture
 * of its own; the last one holds the surface filtered, at the surface's size.
 */

/** The shaders a plan is made of (`filterPasses.ts`). */
export type PassName =
  | 'half'
  | 'gauss'
  | 'up'
  | 'comb'
  | 'detail'
  | 'noise'
  | 'median'
  | 'cells'
  | 'spread'
  | 'emboss'
  | 'edges'
  | 'offset'
  | 'clouds'
  | 'normal'
  | 'opaque'

/** The texture a plan starts from: the surface being filtered. */
export const SOURCE = 'source'

/** A uniform's value: a number, or the components of a vector. */
type Uniform = number | readonly number[]

export type PassStep = {
  pass: PassName
  /** What it reads as `uSource`: `SOURCE`, or the `into` of a step before it. */
  read: string
  /** The other textures it reads, by sampler name — the blurred picture an unsharp mask compares. */
  also?: Readonly<Record<string, string>>
  /** The texture it writes, named for the steps after it. */
  into: string
  /** The size of that texture, in pixels. */
  size: Size
  /** Whether it reads past an edge from the other side, as a tiling texture does. */
  wrap: boolean
  uniforms: Readonly<Record<string, Uniform>>
}

export type FilterPlan = { steps: readonly PassStep[]; result: string }

/**
 * Where a filter runs: the surface's size, and `axes`, the document mapped onto its pixels — a
 * layer scaled or turned filters in its own pixels, so lengths and directions are carried there.
 * `opaque`, on locked transparency: the result ends as its straight colour at full coverage, which
 * the write lays at each pixel's own alpha (`KEEPING_ALPHA`).
 */
type PlanContext = { size: Size; axes: Affine; opaque?: boolean }

/**
 * The widest deviation a blur pass weighs at full resolution, in its own pixels: past it the
 * picture is halved first, as many times as it takes. Its taps lie one pixel apart, never more —
 * spread further, 33 taps comb a large blur into stripes.
 */
export const SIGMA_LIMIT = 6

/**
 * The farthest tap the Gaussian pass weighs on each side, in its level's pixels — a little past the
 * three deviations of `SIGMA_LIMIT` (`gauss`, `filterPasses.ts`). The layer styles' mattes are
 * blurred by the same pass, within it (`blurPlan`).
 */
export const GAUSS_REACH = 3 * SIGMA_LIMIT + 2

/** The most taps one pass of a box or a motion blur takes; a longer one runs in stages. */
export const MAX_TAPS = 32

/** The widest square the median sorts whole, and the longest line it sorts past that. */
export const MEDIAN_SQUARE = 2
export const MEDIAN_LINE = 12

/** The widest mosaic cell, in surface pixels: what one pass averages along a row. */
export const MOSAIC_MOST = 256

/** How many octaves of noise a cloud sums at most, each half as wide as the one before. */
export const CLOUD_OCTAVES = 8

/** The side of a cloud's widest swirl, in document pixels: about Photoshop's. */
const CLOUD_CELL = 256

/** Sharpen, the filter with nothing to set: a mild unsharp mask one pixel wide. */
const SHARPEN_STEP: PictureFilter = { filter: 'unsharpMask', amount: 50, radius: 1, threshold: 0 }

/** How many surface pixels a document pixel spans: the root of the map's area. */
const scaleOf = ({ a, b, c, d }: Affine): number => Math.sqrt(Math.abs(a * d - b * c))

/** A direction `degrees` counter-clockwise from the right, `length` long — the y axis points down. */
function toward(degrees: number, length: number): Point {
  const turn = degrees * DEG
  return { x: Math.cos(turn) * length, y: -Math.sin(turn) * length }
}

/**
 * The stages a run of `length` pixels is averaged in, each at most `MAX_TAPS` taps: the first taps
 * at most a pixel apart, each next one spaced by the whole run of the one before, so together they
 * are one even run — and never a comb, a tap of a later stage landing where an earlier one's ended.
 */
function combStages(length: number): { count: number; spacing: number }[] {
  // The slack keeps an exact power — 32, 1024 — from rounding up a stage.
  const stages = Math.max(1, Math.ceil(Math.log(length) / Math.log(MAX_TAPS) - 1e-9))
  const count = Math.max(1, Math.ceil(length ** (1 / stages) - 1e-9))
  const unit = length / count ** stages
  return Array.from({ length: stages }, (_, stage) => ({ count, spacing: unit * count ** stage }))
}

/** The steps of a plan as they are added, each writing a texture of its own. */
class Steps {
  readonly steps: PassStep[] = []

  constructor(readonly size: Size) {}

  add(
    pass: PassName,
    read: string,
    uniforms: PassStep['uniforms'],
    options: { size?: Size; wrap?: boolean; also?: Readonly<Record<string, string>> } = {},
  ): string {
    const into = `t${this.steps.length + 1}`
    const { size = this.size, wrap = false, also } = options
    this.steps.push({ pass, read, into, size, wrap, uniforms, ...(also ? { also } : {}) })
    return into
  }

  /** A Gaussian blur of deviation `sigma` (surface pixels) of `from`, at the surface's size. */
  gaussian(from: string, sigma: number, wrap: boolean): string {
    const plan = halvingBlur(sigma, SIGMA_LIMIT)
    let read = from
    let size = this.size
    for (let level = 0; level < plan.level; level += 1) {
      size = halved(size)
      read = this.add('half', read, {}, { size, wrap })
    }
    const blur = { uSigma: plan.sigma, uReach: plan.reach }
    const across = this.add('gauss', read, { uAxis: [1, 0], ...blur }, { size, wrap })
    const down = this.add('gauss', across, { uAxis: [0, 1], ...blur }, { size, wrap })
    return plan.level === 0 ? down : this.add('up', down, { uFactor: 2 ** plan.level }, { wrap })
  }

  /** An even run of `length` pixels along `direction` (a unit vector), in stages. */
  run(from: string, direction: Point, length: number): string {
    let at = from
    for (const { count, spacing } of combStages(length)) {
      const step = [direction.x * spacing, direction.y * spacing]
      at = this.add('comb', at, { uStep: step, uCount: count })
    }
    return at
  }

  /** The detail `from` holds past its blur of `sigma`: `colour × keep + detail × gain + base`. */
  detail(sigma: number, tuning: { uKeep: number; uGain: number; uBase: number }, cut = 0): string {
    const blurred = this.gaussian(SOURCE, sigma, false)
    return this.add(
      'detail',
      SOURCE,
      { ...tuning, uThreshold: cut / 255 },
      { also: { uBlurred: blurred } },
    )
  }
}

/** A colour's three channels, from 0 to 1. */
const channels = (color: number): number[] => [
  ((color >> 16) & 0xff) / 255,
  ((color >> 8) & 0xff) / 255,
  (color & 0xff) / 255,
]

/** The plan of `filter` over a surface of `context`. */
export function filterPlan(filter: PictureFilter, context: PlanContext): FilterPlan {
  const steps = new Steps(context.size)
  const filtered = planned(steps, filter, context)
  const result = context.opaque ? steps.add('opaque', filtered, {}) : filtered
  return { steps: steps.steps, result }
}

function planned(steps: Steps, filter: PictureFilter, context: PlanContext): string {
  const { size, axes } = context
  const scale = scaleOf(axes)
  switch (filter.filter) {
    case 'gaussianBlur':
      return steps.gaussian(SOURCE, filter.radius * scale, false)
    case 'boxBlur': {
      // A box of `radius` either side of the pixel and the pixel itself, across then down.
      const width = 2 * filter.radius * scale + 1
      return steps.run(steps.run(SOURCE, { x: 1, y: 0 }, width), { x: 0, y: 1 }, width)
    }
    case 'motionBlur': {
      const along = vectorBy(axes, toward(filter.angle, filter.distance))
      const length = Math.hypot(along.x, along.y)
      const direction = { x: along.x / length, y: along.y / length }
      return steps.run(SOURCE, direction, Math.max(1, length))
    }
    case 'unsharpMask':
      return steps.detail(
        filter.radius * scale,
        { uKeep: 1, uGain: filter.amount / 100, uBase: 0 },
        filter.threshold,
      )
    case 'sharpen':
      return planned(steps, SHARPEN_STEP, context)
    case 'highPass':
      // The detail alone, over middle grey: what a high-pass layer in Overlay sharpens with.
      return steps.detail(filter.radius * scale, { uKeep: 0, uGain: 1, uBase: 0.5 })
    case 'addNoise':
      return steps.add('noise', SOURCE, {
        uAmount: filter.amount / 100,
        uGaussian: filter.distribution === 'gaussian' ? 1 : 0,
        uMono: filter.monochromatic ? 1 : 0,
        uSeed: filter.seed,
      })
    case 'median': {
      const radius = clamp(Math.round(filter.radius * scale), 1, MEDIAN_LINE)
      // The whole square while it is small; past it, a row then a column — the median of
      // medians, which keeps edges as the square does at a fraction of its sorting.
      if (radius <= MEDIAN_SQUARE)
        return steps.add('median', SOURCE, { uRadius: radius, uAxis: [0, 0] })
      const across = steps.add('median', SOURCE, { uRadius: radius, uAxis: [1, 0] })
      return steps.add('median', across, { uRadius: radius, uAxis: [0, 1] })
    }
    case 'mosaic': {
      const cell = clamp(Math.round(filter.cell * scale), 1, MOSAIC_MOST)
      const columns = Math.ceil(size.width / cell)
      const rows = Math.ceil(size.height / cell)
      // Each cell's average, a row of it then a column, at one texel a cell; then spread back.
      const across = steps.add(
        'cells',
        SOURCE,
        { uAxis: [1, 0], uCell: cell },
        { size: { width: columns, height: size.height } },
      )
      const cells = steps.add(
        'cells',
        across,
        { uAxis: [0, 1], uCell: cell },
        { size: { width: columns, height: rows } },
      )
      return steps.add('spread', cells, { uCell: cell })
    }
    case 'emboss': {
      const offset = vectorBy(axes, toward(filter.angle, filter.height))
      return steps.add('emboss', SOURCE, {
        uOffset: [offset.x, offset.y],
        uAmount: filter.amount / 100,
      })
    }
    case 'findEdges':
      return steps.add('edges', SOURCE, {})
    case 'offset': {
      const shift = vectorBy(axes, { x: filter.horizontal, y: filter.vertical })
      // Whole pixels: a shift between two would resample, and soften, every one of them.
      return steps.add(
        'offset',
        SOURCE,
        {
          uShift: [Math.round(shift.x), Math.round(shift.y)],
          uClear: filter.edges === 'transparent' ? 1 : 0,
        },
        { wrap: filter.edges === 'wrap' },
      )
    }
    case 'clouds': {
      const cell = CLOUD_CELL * scale
      // Whole cells across each side at every octave: the lattice wraps there, and so tiles.
      const across = Math.max(1, Math.round(size.width / cell))
      const down = Math.max(1, Math.round(size.height / cell))
      const smallest = Math.min(size.width / across, size.height / down)
      // Down to swirls two pixels wide, past which an octave adds nothing but aliasing.
      const octaves = clamp(Math.floor(Math.log2(smallest / 2)) + 1, 1, CLOUD_OCTAVES)
      return steps.add('clouds', SOURCE, {
        uCells: [across, down],
        uOctaves: octaves,
        uSeed: filter.seed,
        uFrom: channels(filter.foreground),
        uTo: channels(filter.background),
      })
    }
    case 'normalMap': {
      const heights =
        filter.blur > 0 ? steps.gaussian(SOURCE, filter.blur * scale, filter.wrap) : SOURCE
      return steps.add(
        'normal',
        heights,
        { uStrength: filter.strength * scale, uInvert: filter.invert ? 1 : 0 },
        { wrap: filter.wrap, also: { uOriginal: SOURCE } },
      )
    }
  }
}
