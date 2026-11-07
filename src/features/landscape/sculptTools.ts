import { indexIn, sampleRect, type SampleRect } from '@/runtime/terrainGeometry'
import { centralTilt, sampleOfWorldY, worldY } from '@/shared/domain/relief'
import { clamp } from '@/shared/numeric'
import { falloffWeight, type FalloffShape } from './brushFalloff'
import { alphaWeight, patternWeight, type BrushMask } from './brushMask'
import type { SculptField } from './sculptField'
import { lowPass } from './lowPass'
import { gizmoFrame } from './pasteFrame'
import { landscapeNoise, noiseOf } from './sculptNoise'
import type { Clip, PasteGizmo } from './region'
import {
  EROSION_NOISE,
  type MirrorOperation,
  type PasteMode,
  type RampEnd,
  type SculptSettings,
} from './sculptSettings'

/**
 * What one dab of each height tool does to the armed edit layer. Sculpt, Smooth, Flatten and the
 * mask brush are AI Desktop Studio's (`reliefDisk.ts`): the same sums, so a stroke made here and
 * one made there leave the same deltas. Erase, Noise, Erosion, Hydro, Ramp, Mirror, the clay
 * brush and the flatten modes are the tools AI Desktop Studio does not have.
 *
 * Every tool reads a snapshot of the combined height under the dab first and writes after: a
 * smooth never averages a neighbour it has already moved. Scratch arrays are kept
 * between dabs, so a stroke allocates nothing per sample.
 */

export type Dab = {
  x: number
  z: number
  radius: number
  /** The panel's Intensity, times the pen's pressure. */
  amount: number
  falloff: number
  shape: FalloffShape
  /** The alpha, pattern or component brush; absent, the circle. */
  mask?: BrushMask
  /** Radians the alpha brush is turned by: its rotation, or the stroke's heading. */
  angle?: number
}

const scratch: Record<
  'heights' | 'weights' | 'before' | 'next' | 'water' | 'sediment' | 'listed',
  Float32Array
> = {
  heights: new Float32Array(0),
  before: new Float32Array(0),
  weights: new Float32Array(0),
  next: new Float32Array(0),
  water: new Float32Array(0),
  sediment: new Float32Array(0),
  listed: new Float32Array(0),
}
let table = new Float64Array(0)
let softness = new Float64Array(0)
let places = { xs: new Int32Array(0), zs: new Int32Array(0), ats: new Int32Array(0) }

/** A scratch array of at least `length`, its first `length` values zeroed. */
function buffer(name: keyof typeof scratch, length: number): Float32Array {
  if (scratch[name].length < length) scratch[name] = new Float32Array(Math.ceil(length * 1.5))
  const held = scratch[name]
  held.fill(0, 0, length)
  return held
}

/**
 * The samples a dab covers, widened by `margin`: the studio's `diskSamples` for a circle, the
 * turned square of an alpha brush, whole components for the component brush.
 */
function dabRect(field: SculptField, dab: Dab, margin = 0): SampleRect {
  const { samples, extent, step } = field
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  if (dab.mask?.kind === 'component') {
    const { grain } = field
    const half = (dab.mask.size - 1) / 2
    const column = Math.floor((dab.x - extent.origin.x) / step.x / grain)
    const row = Math.floor((dab.z - extent.origin.z) / step.z / grain)
    return {
      minX: clamp((column - Math.floor(half)) * grain - margin, 0, lastX),
      maxX: clamp((column + Math.ceil(half) + 1) * grain + margin, 0, lastX),
      minZ: clamp((row - Math.floor(half)) * grain - margin, 0, lastZ),
      maxZ: clamp((row + Math.ceil(half) + 1) * grain + margin, 0, lastZ),
    }
  }
  const reach = dab.mask?.kind === 'alpha' ? dab.radius * Math.SQRT2 : dab.radius
  return sampleRect(field, dab.x - reach, dab.x + reach, dab.z - reach, dab.z + reach, margin)
}

const widthOf = (rect: SampleRect) => rect.maxX - rect.minX + 1
const heightOf = (rect: SampleRect) => rect.maxZ - rect.minZ + 1

/**
 * The brush's weight over `rect`: the studio's distance and the falloff for the circle (times the
 * tiled image for a pattern), the turned image for an alpha brush, 1 over whole components.
 */
function weigh(field: SculptField, dab: Dab, rect: SampleRect): Float32Array {
  const { extent, step } = field
  const length = widthOf(rect) * heightOf(rect)
  const weights = buffer('weights', length)
  const mask = dab.mask
  if (mask?.kind === 'component') weights.fill(1, 0, length)
  const reach = dab.radius * dab.radius
  for (let sz = rect.minZ; sz <= rect.maxZ && mask?.kind !== 'component'; sz++) {
    const dz = extent.origin.z + sz * step.z - dab.z
    for (let sx = rect.minX; sx <= rect.maxX; sx++) {
      const dx = extent.origin.x + sx * step.x - dab.x
      const at = indexIn(rect, sx, sz)
      if (mask?.kind === 'alpha') {
        weights[at] = alphaWeight(mask.image, dab.radius, dab.angle ?? 0, dx, dz)
        continue
      }
      const d2 = dx * dx + dz * dz
      if (d2 > reach) continue
      const circle =
        dab.falloff <= 0 ? 1 : falloffWeight(Math.sqrt(d2), dab.radius, dab.falloff, dab.shape)
      weights[at] =
        mask?.kind === 'pattern' ? circle * patternWeight(mask.image, mask, sx, sz) : circle
    }
  }
  const region = field.region
  if (region)
    for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
      for (let sx = rect.minX; sx <= rect.maxX; sx++) {
        const at = indexIn(rect, sx, sz)
        weights[at] = (weights[at] ?? 0) * region(sx, sz)
      }
  return weights
}

/**
 * The samples of `rect` the brush weighs above 0, listed once: where each is (`xs`, `zs`), its
 * index in the arrays `weigh` and `snapshot` lay over `rect` (`ats`), its weight. Each tool walks
 * the list in its own loop: one visitor called per sample by a shared walk turned slow (by a
 * quarter) once a few tools had run, its call site seeing every tool's.
 */
type Weighted = {
  count: number
  xs: Int32Array
  zs: Int32Array
  ats: Int32Array
  weights: Float32Array
}

function brushSamples(field: SculptField, dab: Dab, rect: SampleRect): Weighted {
  const weights = weigh(field, dab, rect)
  const length = widthOf(rect) * heightOf(rect)
  if (places.xs.length < length) {
    const size = Math.ceil(length * 1.5)
    places = { xs: new Int32Array(size), zs: new Int32Array(size), ats: new Int32Array(size) }
  }
  const listed = buffer('listed', length)
  const { xs, zs, ats } = places
  let count = 0
  let at = 0
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
    for (let sx = rect.minX; sx <= rect.maxX; sx++, at++) {
      const weight = weights[at] ?? 0
      if (!(weight > 0)) continue
      xs[count] = sx
      zs[count] = sz
      ats[count] = at
      listed[count] = weight
      count++
    }
  return { count, xs, zs, ats, weights: listed }
}

/** The combined height over `rect`, sample space, read before the dab writes. */
function snapshot(field: SculptField, rect: SampleRect): Float32Array {
  const heights = buffer('heights', widthOf(rect) * heightOf(rect))
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
    for (let sx = rect.minX; sx <= rect.maxX; sx++)
      heights[indexIn(rect, sx, sz)] = field.read(sx, sz)
  return heights
}

/** Metres a unit of the heightmap's samples is worth; never 0, so a delta can be solved for. */
const spanOf = (field: SculptField) => field.extent.elevation.max - field.extent.elevation.min || 1

// --- AI Desktop Studio's tools -------------------------------------------------------------

/** Sculpt: adds `amount × weight` (sample space); `sign` -1 is Shift, which lowers. */
export function raiseDab(field: SculptField, dab: Dab, sign: 1 | -1): void {
  const rect = dabRect(field, dab)
  const amount = dab.amount * sign
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++)
    field.deltas.add(xs[k] ?? 0, zs[k] ?? 0, amount * (weights[k] ?? 0))
}

/**
 * Smooth: pulls each sample towards the mean of the `kernel` samples around it (the studio's 3 × 3
 * at 1, a box of that radius above), clipped at the terrain's edge.
 */
export function smoothDab(field: SculptField, dab: Dab, kernel: number): void {
  const rect = dabRect(field, dab)
  const window = dabRect(field, dab, kernel)
  const heights = snapshot(field, window)
  const mean = kernel === 1 ? studioMean(heights, window) : boxMean(heights, window, kernel)
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const here = heights[indexIn(window, sx, sz)] ?? 0
    field.deltas.add(sx, sz, (mean(sx, sz) - here) * dab.amount * (weights[k] ?? 0))
  }
}

/**
 * Detail smooth: the heights under the brush low-pass filtered (`lowPass.ts`), each
 * sample moved towards its filtered height by the brush's weight and strength. Large forms stay,
 * the grain goes; `detailScale` says how much of it.
 */
export function detailSmoothDab(field: SculptField, dab: Dab, detailScale: number): void {
  const rect = dabRect(field, dab)
  const heights = snapshot(field, rect)
  const filtered = lowPass(heights, widthOf(rect), heightOf(rect), detailScale)
  const { count, xs, zs, ats, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const at = ats[k] ?? 0
    const delta = ((filtered[at] ?? 0) - (heights[at] ?? 0)) * dab.amount * (weights[k] ?? 0)
    if (delta !== 0) field.deltas.add(xs[k] ?? 0, zs[k] ?? 0, delta)
  }
}

/** The studio's `neighbourMean`, summed in its order. */
function studioMean(heights: Float32Array, window: SampleRect) {
  return (sx: number, sz: number): number => {
    let sum = 0
    let count = 0
    for (let dz = -1; dz <= 1; dz += 1)
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = sx + dx
        const z = sz + dz
        if (x < window.minX || z < window.minZ || x > window.maxX || z > window.maxZ) continue
        sum += heights[indexIn(window, x, z)] ?? 0
        count += 1
      }
    return count === 0 ? 0 : sum / count
  }
}

/** A box mean of any radius from a summed-area table: one pass, then four reads a sample. */
function boxMean(heights: Float32Array, window: SampleRect, kernel: number) {
  const width = widthOf(window)
  const height = heightOf(window)
  const stride = width + 1
  if (table.length < stride * (height + 1)) table = new Float64Array(stride * (height + 1))
  table.fill(0, 0, stride * (height + 1))
  for (let z = 0; z < height; z++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += heights[z * width + x] ?? 0
      table[(z + 1) * stride + x + 1] = (table[z * stride + x + 1] ?? 0) + row
    }
  }
  const sumTo = (x: number, z: number) => table[z * stride + x] ?? 0
  return (sx: number, sz: number): number => {
    const x0 = Math.max(sx - kernel, window.minX) - window.minX
    const x1 = Math.min(sx + kernel, window.maxX) - window.minX + 1
    const z0 = Math.max(sz - kernel, window.minZ) - window.minZ
    const z1 = Math.min(sz + kernel, window.maxZ) - window.minZ + 1
    const count = (x1 - x0) * (z1 - z0)
    return (sumTo(x1, z1) - sumTo(x0, z1) - sumTo(x1, z0) + sumTo(x0, z0)) / count
  }
}

/** A plane, world: through (x0, y0, z0), its unit normal (nx, ny, nz). */
type Plane = { x0: number; y0: number; z0: number; nx: number; ny: number; nz: number }

/** The plane's height over world (x, z), a near-vertical one held at a steep slope. */
const planeY = (plane: Plane, x: number, z: number): number =>
  plane.y0 - (plane.nx * (x - plane.x0) + plane.nz * (z - plane.z0)) / Math.max(plane.ny, 1e-4)

/** What a flatten levels to, picked once per stroke (or per dab) under the brush. */
type FlattenGoal = {
  /** Sample space. */
  target: number
  /** The slope plane under the pick, followed with `flattenSlope`. */
  plane?: Plane
}

/**
 * The height under world (x, z) and the slope plane there: the nearest sample, as the studio's
 * flatten picks its target, and the plane its central differences give.
 */
export function flattenGoalAt(field: SculptField, x: number, z: number): FlattenGoal {
  const { samples, extent, step } = field
  const lastX = samples.width - 1
  const lastZ = samples.height - 1
  const sx = clamp(Math.round((x - extent.origin.x) / step.x), 0, lastX)
  const sz = clamp(Math.round((z - extent.origin.z) / step.z), 0, lastZ)
  const target = field.read(sx, sz)
  const at = (px: number, pz: number) =>
    worldY(field.read(clamp(px, 0, lastX), clamp(pz, 0, lastZ)), extent.elevation)
  const { nx, nz, length } = centralTilt(at, sx, sz, step)
  return {
    target,
    plane: {
      x0: extent.origin.x + sx * step.x,
      y0: worldY(target, extent.elevation),
      z0: extent.origin.z + sz * step.z,
      nx: nx / length,
      ny: 1 / length,
      nz: nz / length,
    },
  }
}

/**
 * Flatten: both, raise and lower are the studio's pull towards the target (raise and lower only
 * fill or only cut); interval snaps the target to the nearest step and terrace cuts steps into
 * what is there, the two terrace modes; with `flattenSlope`, the target is the plane under the
 * first dab.
 */
export function flattenDab(
  field: SculptField,
  dab: Dab,
  goal: FlattenGoal,
  settings: Pick<
    SculptSettings,
    'flattenMode' | 'flattenSlope' | 'flattenUseTarget' | 'terraceInterval' | 'terraceSmooth'
  >,
): void {
  const rect = dabRect(field, dab)
  const heights = snapshot(field, rect)
  const { extent, step } = field
  const span = spanOf(field)
  const mode = settings.flattenMode
  const interval = Math.max(settings.terraceInterval, 0.01)
  const plane = settings.flattenSlope && !settings.flattenUseTarget ? goal.plane : undefined
  const snapped = sampleOfWorldY(
    Math.round(worldY(goal.target, extent.elevation) / interval) * interval,
    extent.elevation,
  )
  const { count, xs, zs, ats, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const here = heights[ats[k] ?? 0] ?? 0
    let delta = 0
    if (mode === 'terrace') {
      const world = worldY(here, extent.elevation)
      delta = ((terraced(world, interval, settings.terraceSmooth) - world) / span) * dab.amount
    } else if (mode === 'interval') {
      // The brush alone weighs the snap here, not the tool's strength.
      delta = snapped - here
    } else {
      const target = plane
        ? sampleOfWorldY(
            planeY(plane, extent.origin.x + sx * step.x, extent.origin.z + sz * step.z),
            extent.elevation,
          )
        : goal.target
      if (mode === 'raise' && here >= target) continue
      if (mode === 'lower' && here <= target) continue
      delta = (target - here) * dab.amount
    }
    field.deltas.add(sx, sz, delta * (weights[k] ?? 0))
  }
}

/** The terrace curve: steps every `interval` metres, their edge as round as `smooth`. */
function terraced(height: number, interval: number, smooth: number): number {
  const sharpness = 1 / Math.max(smooth, 0.0001)
  const level = height / interval
  const phase = level - Math.floor(level)
  const half = clamp(Math.ceil(phase - 0.5), 0, 1)
  let curve = (phase + (1 - phase - phase) * half) * 2
  curve = Math.pow(curve, sharpness) * 0.5
  curve = (curve + (1 - curve - curve) * half) * interval
  return Math.floor(level) * interval + curve
}

/** The mask brush: each weight moves towards `amount` (0 with Shift, which erases), the studio's mix. */
export function paintMaskDab(field: SculptField, dab: Dab, erase: boolean): void {
  const rect = dabRect(field, dab)
  const goal = erase ? 0 : clamp(dab.amount, 0, 1)
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const held = field.deltas.at(sx, sz)
    field.deltas.set(sx, sz, held + (goal - held) * (weights[k] ?? 0))
  }
}

// --- The tools AI Desktop Studio lacks -----------------------------------------------------

/** Erase: takes the armed edit layer's own sculpt back towards nothing, the rest untouched. */
export function eraseDab(field: SculptField, dab: Dab): void {
  const rect = dabRect(field, dab)
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const held = field.deltas.at(sx, sz)
    if (held !== 0)
      field.deltas.set(sx, sz, held * (1 - clamp((weights[k] ?? 0) * dab.amount, 0, 1)))
  }
}

/**
 * The clay brush: raises (or lowers) towards the plane the brush covers, pushed out along its
 * normal by one dab's height, so a stroke builds a flat-topped mass instead of a mound.
 */
export function clayDab(field: SculptField, dab: Dab, sign: 1 | -1): void {
  const rect = dabRect(field, dab, 1)
  const heights = snapshot(field, rect)
  const inner = dabRect(field, dab)
  const { count, xs, zs, weights } = brushSamples(field, dab, inner)
  const { extent, step } = field
  const span = spanOf(field)
  const worldAt = (sx: number, sz: number) =>
    worldY(
      heights[indexIn(rect, clamp(sx, rect.minX, rect.maxX), clamp(sz, rect.minZ, rect.maxZ))] ?? 0,
      extent.elevation,
    )
  let total = 0
  const point = { x: 0, y: 0, z: 0 }
  const normal = { x: 0, y: 0, z: 0 }
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const weight = weights[k] ?? 0
    const { nx, nz, length: tilt } = centralTilt(worldAt, sx, sz, step)
    point.x += (extent.origin.x + sx * step.x) * weight
    point.y += worldAt(sx, sz) * weight
    point.z += (extent.origin.z + sz * step.z) * weight
    normal.x += (nx / tilt) * weight
    normal.y += (1 / tilt) * weight
    normal.z += (nz / tilt) * weight
    total += weight
  }
  if (total <= 0) return
  const length = Math.hypot(normal.x, normal.y, normal.z) || 1
  const n = { x: normal.x / length, y: normal.y / length, z: normal.z / length }
  const push = sign * dab.amount * span
  const plane: Plane = {
    x0: point.x / total + n.x * push,
    y0: point.y / total + n.y * push,
    z0: point.z / total + n.z * push,
    nx: n.x,
    ny: n.y,
    nz: n.z,
  }
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const here = worldAt(sx, sz)
    const onPlane = planeY(plane, extent.origin.x + sx * step.x, extent.origin.z + sz * step.z)
    const painted = here + (onPlane - here) * (weights[k] ?? 0)
    const next = sign > 0 ? Math.max(painted, here) : Math.min(painted, here)
    if (next !== here) field.deltas.add(sx, sz, (next - here) / span)
  }
}

/** A noise's height is capped until the brush's radius reaches this many metres. */
const NOISE_FULL_RADIUS = 100

/**
 * Noise: bumps drawn from the landscape noise, as tall as the brush is wide times its strength
 * (strength 1 = one hemisphere), and lower for a brush under 100 m.
 */
export function noiseDab(
  field: SculptField,
  dab: Dab,
  settings: Pick<SculptSettings, 'noiseMode' | 'noiseScale'>,
): void {
  const rect = dabRect(field, dab)
  const span = spanOf(field)
  const size = Math.min(1, dab.radius / NOISE_FULL_RADIUS)
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const amplitude = (weights[k] ?? 0) * dab.amount * dab.radius * size
    const sample = landscapeNoise(sx, sz, settings.noiseScale) * amplitude
    const metres = noiseOf(settings.noiseMode, amplitude, sample)
    if (metres !== 0) field.deltas.add(sx, sz, metres / span)
  }
}

/**
 * Heights in units of 1/128 of a sample spacing: the erosion thresholds and rain are counted in
 * them, so 64 keeps meaning half a spacing of drop per spacing, whatever the scale.
 */
const unitOf = (field: SculptField) => Math.min(field.step.x, field.step.z) / 128

/** Writes back what changed in a window of heights given in those units. */
function writeUnits(
  field: SculptField,
  rect: SampleRect,
  before: Float32Array,
  after: Float32Array,
) {
  const scale = unitOf(field) / spanOf(field)
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
    for (let sx = rect.minX; sx <= rect.maxX; sx++) {
      const at = indexIn(rect, sx, sz)
      const moved = (after[at] ?? 0) - (before[at] ?? 0)
      if (moved !== 0) field.deltas.add(sx, sz, moved * scale)
    }
}

/** The window in those units, read before the dab: `before` stays, `after` is worked on. */
function unitsOf(field: SculptField, rect: SampleRect) {
  const heights = snapshot(field, rect)
  const length = widthOf(rect) * heightOf(rect)
  const after = buffer('next', length)
  const span = spanOf(field)
  const unit = unitOf(field)
  const min = field.extent.elevation.min
  for (let at = 0; at < length; at++) after[at] = (min + (heights[at] ?? 0) * span) / unit
  const before = buffer('before', length)
  before.set(after.subarray(0, length))
  return { before, after }
}

/** A brush sample whose neighbours all lie in the window, so a transfer never leaves it. */
const inside = (rect: SampleRect, sx: number, sz: number) =>
  sx > rect.minX && sx < rect.maxX && sz > rect.minZ && sz < rect.maxZ

/**
 * Thermal erosion: soil on a slope steeper than the threshold slides to the lower neighbours,
 * `erosionIterations` times, then a little roughness is laid over it (the Erosion tool).
 * With `softnessAt` (Layer hardness), each sample gives only that share of its soil.
 */
export function erosionDab(
  field: SculptField,
  dab: Dab,
  settings: Pick<
    SculptSettings,
    'erosionThreshold' | 'erosionIterations' | 'erosionNoiseMode' | 'erosionNoiseScale'
  >,
  softnessAt?: (sx: number, sz: number) => number,
): void {
  const inner = dabRect(field, dab)
  const rect = dabRect(field, dab, 1)
  const { count, xs, zs, weights } = brushSamples(field, dab, inner)
  const { before, after: heights } = unitsOf(field, rect)
  const width = widthOf(rect)
  const threshold = settings.erosionThreshold
  const strength = dab.amount
  const neighbours = [-1, 1, -width, width]
  // Each sample's softness read once a dab, on its first slide, rather than once a pass: a
  // Layer hardness read builds the paint's weights, and 28 passes of it cost 65 ms a dab.
  if (softness.length < count) softness = new Float64Array(Math.ceil(count * 1.5))
  softness.fill(NaN, 0, count)
  const softAt = (k: number, sx: number, sz: number): number => {
    if (!softnessAt) return 1
    const held = softness[k] ?? NaN
    return Number.isNaN(held) ? (softness[k] = softnessAt(sx, sz)) : held
  }
  for (let pass = 0; pass < settings.erosionIterations; pass++) {
    let changed = false
    for (let k = 0; k < count; k++) {
      const sx = xs[k] ?? 0
      const sz = zs[k] ?? 0
      if (!inside(rect, sx, sz)) continue
      const weight = weights[k] ?? 0
      const centre = indexIn(rect, sx, sz)
      const here = heights[centre] ?? 0
      let slopeTotal = 0
      let slopeMax = threshold
      for (const offset of neighbours) {
        const slope = here - (heights[centre + offset] ?? 0)
        if (slope > 0 && slope * weight > threshold) {
          slopeTotal += slope
          if (slopeMax < slope) slopeMax = slope
        }
      }
      if (slopeTotal <= 0) continue
      const soft = softAt(k, sx, sz)
      if (soft <= 0) continue
      let moved = 0
      for (const offset of neighbours) {
        const slope = here - (heights[centre + offset] ?? 0)
        if (slope <= threshold) continue
        const share = soft * strength * (slope / slopeTotal) * weight
        const fall = (slopeMax - threshold) * share
        heights[centre + offset] = (heights[centre + offset] ?? 0) + fall
        moved += fall
      }
      heights[centre] = here - moved
      changed = true
    }
    if (!changed) break
  }
  const size = Math.min(1, dab.radius / NOISE_FULL_RADIUS)
  const mode = EROSION_NOISE[settings.erosionNoiseMode]
  for (let k = 0; k < count; k++) {
    const sx = xs[k] ?? 0
    const sz = zs[k] ?? 0
    const amplitude = (weights[k] ?? 0) * threshold * strength * size
    const sample = landscapeNoise(sx, sz, settings.erosionNoiseScale) * amplitude
    const at = indexIn(rect, sx, sz)
    heights[at] = (heights[at] ?? 0) + noiseOf(mode, amplitude, sample)
  }
  writeUnits(field, rect, before, heights)
}

const EVAPORATION = 0.5

/**
 * Hydraulic erosion: rain falls in patches (or everywhere), runs downhill to the eight
 * neighbours, dissolves soil where it flows and drops it where it slows (the Hydro erosion tool).
 */
export function hydroDab(
  field: SculptField,
  dab: Dab,
  settings: Pick<
    SculptSettings,
    | 'hydroRain'
    | 'hydroSediment'
    | 'hydroIterations'
    | 'hydroRainMode'
    | 'hydroRainScale'
    | 'hydroDetail'
    | 'hydroDetailScale'
  >,
): void {
  const inner = dabRect(field, dab)
  const rect = dabRect(field, dab, 1)
  const brush = brushSamples(field, dab, inner)
  const { before, after: heights } = unitsOf(field, rect)
  const width = widthOf(rect)
  const length = width * heightOf(rect)
  const water = buffer('water', length)
  const sediment = buffer('sediment', length)
  const strength = dab.amount
  const dissolving = 0.07 * strength
  const capacity = 0.1 * settings.hydroSediment
  const rainMode = settings.hydroRainMode === 'positive' ? 'add' : 'both'
  // Rain falls on the brush's full-strength core only.
  for (let n = 0; n < brush.count; n++) {
    if ((brush.weights[n] ?? 0) < 1) continue
    const sx = brush.xs[n] ?? 0
    const sz = brush.zs[n] ?? 0
    const sample = landscapeNoise(sx, sz, settings.hydroRainScale) * settings.hydroRain
    const rain = noiseOf(rainMode, settings.hydroRain, sample)
    if (rain > 0) water[indexIn(rect, sx, sz)] = rain
  }
  const neighbours = [-1, 1, -width, width, -width - 1, width + 1, -width + 1, width - 1]
  const drops = new Float64Array(neighbours.length)
  for (let pass = 0; pass < settings.hydroIterations; pass++) {
    let wet = false
    for (let n = 0; n < brush.count; n++) {
      const sx = brush.xs[n] ?? 0
      const sz = brush.zs[n] ?? 0
      if (!inside(rect, sx, sz)) continue
      const weight = brush.weights[n] ?? 0
      const centre = indexIn(rect, sx, sz)
      const dissolved = dissolving * (water[centre] ?? 0) * weight
      if (dissolved > 0) {
        heights[centre] = (heights[centre] ?? 0) - dissolved
        sediment[centre] = (sediment[centre] ?? 0) + dissolved
      }
      const ground = heights[centre] ?? 0
      const altitude = ground + (water[centre] ?? 0)
      let totalDrop = 0
      let lower = 0
      let average = 0
      let heightDrop = 0
      for (let k = 0; k < neighbours.length; k++) {
        const near = centre + (neighbours[k] ?? 0)
        const nearAltitude = (heights[near] ?? 0) + (water[near] ?? 0)
        const drop = altitude > nearAltitude ? altitude - nearAltitude : 0
        drops[k] = drop
        if (drop <= 0) continue
        totalDrop += drop
        lower++
        average += nearAltitude
        if (ground > (heights[near] ?? 0)) heightDrop += ground - (heights[near] ?? 0)
      }
      if (lower > 0) {
        average /= lower
        if (heightDrop > 0) average *= 1 - 0.1 * strength
        const transfer = Math.min(water[centre] ?? 0, altitude - average) * weight
        let movedWater = 0
        let movedSediment = 0
        for (let k = 0; k < neighbours.length; k++) {
          const drop = drops[k] ?? 0
          if (drop <= 0 || transfer <= 0) continue
          const near = centre + (neighbours[k] ?? 0)
          const share = (transfer * drop) / totalDrop
          const carried =
            (water[centre] ?? 0) > 0 ? ((sediment[centre] ?? 0) * share) / (water[centre] ?? 1) : 0
          water[near] = (water[near] ?? 0) + share
          sediment[near] = (sediment[near] ?? 0) + carried
          movedWater += share
          movedSediment += carried
        }
        water[centre] = (water[centre] ?? 0) - movedWater
        sediment[centre] = (sediment[centre] ?? 0) - movedSediment
      }
      if ((water[centre] ?? 0) > 0) {
        wet = true
        water[centre] = (water[centre] ?? 0) * (1 - EVAPORATION)
        const settle = (sediment[centre] ?? 0) - capacity * (water[centre] ?? 0)
        if (settle > 0) {
          sediment[centre] = (sediment[centre] ?? 0) - settle
          heights[centre] = (heights[centre] ?? 0) + settle
        }
      }
    }
    if (!wet) break
  }
  // The Hydro tool's Detail smooth, on by default: the gullies' grain filtered out over the
  // brush, at full strength where the brush is.
  if (settings.hydroDetail) {
    const innerWidth = widthOf(inner)
    const innerHeight = heightOf(inner)
    const window = new Float64Array(innerWidth * innerHeight)
    for (let sz = inner.minZ; sz <= inner.maxZ; sz++)
      for (let sx = inner.minX; sx <= inner.maxX; sx++)
        window[indexIn(inner, sx, sz)] = heights[indexIn(rect, sx, sz)] ?? 0
    const filtered = lowPass(window, innerWidth, innerHeight, settings.hydroDetailScale)
    for (let n = 0; n < brush.count; n++) {
      const at = indexIn(rect, brush.xs[n] ?? 0, brush.zs[n] ?? 0)
      const weight = Math.min(brush.weights[n] ?? 0, 1)
      heights[at] =
        (heights[at] ?? 0) + ((filtered[brush.ats[n] ?? 0] ?? 0) - (heights[at] ?? 0)) * weight
    }
  }
  writeUnits(field, rect, before, heights)
}

// --- Whole-terrain operations --------------------------------------------------------------

/**
 * Ramp: a straight slope from one end to the other, `width` metres across, its sides blended
 * into the ground over `sideFalloff` of the half-width (a cosine). Returns the samples moved.
 */
export function rampOn(
  field: SculptField,
  from: RampEnd,
  to: RampEnd,
  width: number,
  sideFalloff: number,
): number {
  const { extent, step } = field
  const half = width / 2
  const core = half * (1 - clamp(sideFalloff, 0, 1))
  const ax = to.x - from.x
  const az = to.z - from.z
  const long = ax * ax + az * az
  if (long <= 0 || half <= 0) return 0
  const along = Math.sqrt(long)
  const rect = sampleRect(
    field,
    Math.min(from.x, to.x) - half,
    Math.max(from.x, to.x) + half,
    Math.min(from.z, to.z) - half,
    Math.max(from.z, to.z) + half,
  )
  const heights = snapshot(field, rect)
  let moved = 0
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
    for (let sx = rect.minX; sx <= rect.maxX; sx++) {
      const px = extent.origin.x + sx * step.x - from.x
      const pz = extent.origin.z + sz * step.z - from.z
      const t = (px * ax + pz * az) / long
      if (t < 0 || t > 1) continue
      const side = Math.abs(px * az - pz * ax) / along
      if (side > half) continue
      const blend = side <= core ? 1 : (half - side) / (half - core)
      const alpha = blend >= 1 ? 1 : 0.5 - 0.5 * Math.cos(blend * Math.PI)
      const here = heights[indexIn(rect, sx, sz)] ?? 0
      const goal = sampleOfWorldY(from.y + (to.y - from.y) * t, extent.elevation)
      const delta = (goal - here) * alpha
      if (delta === 0) continue
      field.deltas.add(sx, sz, delta)
      moved++
    }
  return moved
}

/**
 * Mirror: one half copied onto the other across a line, flipped or turned half a turn, the seam
 * blended over `smoothing` samples each side with a cosine. Returns the samples moved.
 */
export function mirrorOn(
  field: SculptField,
  operation: MirrorOperation,
  line: number,
  smoothing: number,
): number {
  const { samples, extent, step } = field
  const alongX = operation.endsWith('X')
  const rotate = operation.startsWith('rotate')
  const forward = operation.replace('rotate', '').toLowerCase().startsWith('minus')
  const width = samples.width
  const height = samples.height
  const size = alongX ? width : height
  const origin = alongX ? extent.origin.x : extent.origin.z
  const pitch = alongX ? step.x : step.z
  const mirror = clamp(Math.round((line - origin) / pitch), 0, size - 1)
  const blend = Math.max(0, Math.round(smoothing))
  // Each sample's height before anything moves: the mirrored side reads the untouched one.
  const heights = new Float32Array(width * height)
  for (let sz = 0; sz < height; sz++)
    for (let sx = 0; sx < width; sx++) heights[sz * width + sx] = field.read(sx, sz)
  let moved = 0
  for (let sz = 0; sz < height; sz++)
    for (let sx = 0; sx < width; sx++) {
      const along = alongX ? sx : sz
      const signed = (along - mirror) * (forward ? 1 : -1)
      if (signed < -blend) continue
      const source = 2 * mirror - along
      if (source < 0 || source >= size) continue
      const across = alongX ? sz : sx
      const acrossSize = alongX ? height : width
      const turned = rotate ? acrossSize - 1 - across : across
      const fromX = alongX ? source : turned
      const fromZ = alongX ? turned : source
      const here = heights[sz * width + sx] ?? 0
      const there = heights[fromZ * width + fromX] ?? 0
      const alpha =
        signed > blend
          ? 1
          : 0.5 - 0.5 * Math.cos(((signed + blend + 1) / (2 * blend + 2)) * Math.PI)
      const delta = (there - here) * alpha
      if (delta === 0) continue
      field.deltas.add(sx, sz, delta)
      moved++
    }
  return moved
}

// --- The region and its copy -----------------------------------------------------------------

/** The Région brush: each sample's selection moves towards 1, or 0 with Shift, as the mask brush. */
export function regionDab(
  field: SculptField,
  dab: Dab,
  erase: boolean,
  region: Float32Array,
): void {
  const own = field.region
  // The region paints itself, never through itself.
  field.region = null
  const rect = dabRect(field, dab)
  const { count, xs, zs, weights } = brushSamples(field, dab, rect)
  field.region = own
  const goal = erase ? 0 : clamp(dab.amount, 0, 1)
  for (let k = 0; k < count; k++) {
    const at = (zs[k] ?? 0) * field.samples.width + (xs[k] ?? 0)
    const held = region[at] ?? 0
    region[at] = held + (goal - held) * (weights[k] ?? 0)
  }
}

/** The relief under the region's selected samples, world heights, cut to their bounds. */
export function copyOf(field: SculptField, region: Float32Array): Clip | null {
  const { width } = field.samples
  const height = field.samples.height
  let minX = width
  let maxX = -1
  let minZ = height
  let maxZ = -1
  for (let sz = 0; sz < height; sz++)
    for (let sx = 0; sx < width; sx++) {
      if ((region[sz * width + sx] ?? 0) <= 0) continue
      minX = Math.min(minX, sx)
      maxX = Math.max(maxX, sx)
      minZ = Math.min(minZ, sz)
      maxZ = Math.max(maxZ, sz)
    }
  if (maxX < 0) return null
  const clipWidth = maxX - minX + 1
  const clipHeight = maxZ - minZ + 1
  const heights = new Float32Array(clipWidth * clipHeight)
  const weights = new Float32Array(clipWidth * clipHeight)
  let low = Infinity
  for (let z = 0; z < clipHeight; z++)
    for (let x = 0; x < clipWidth; x++) {
      const height = worldY(field.read(minX + x, minZ + z), field.extent.elevation)
      const weight = region[(minZ + z) * width + minX + x] ?? 0
      heights[z * clipWidth + x] = height
      weights[z * clipWidth + x] = weight
      if (weight > 0 && height < low) low = height
    }
  const { origin } = field.extent
  const centre = {
    x: origin.x + ((minX + maxX) / 2) * field.step.x,
    z: origin.z + ((minZ + maxZ) / 2) * field.step.z,
  }
  return {
    width: clipWidth,
    height: clipHeight,
    step: { ...field.step },
    heights,
    weights,
    centre,
    low,
  }
}

/**
 * Paste: the clip laid where the gizmo stands, turned and stretched, read between its samples —
 * each of the four nearest blended from the ground towards its height by how much the region held
 * it, then mixed. Its heights stand above the gizmo's `y` by what they stood above the clip's
 * lowest, times `heightScale`. Both replaces, raise only fills, lower only cuts. Returns the
 * samples moved.
 */
export function pasteOn(
  field: SculptField,
  clip: Clip,
  gizmo: PasteGizmo,
  mode: PasteMode,
): number {
  const { extent, step } = field
  const span = spanOf(field)
  const frame = gizmoFrame(clip, gizmo)
  const corners = [
    frame.toWorld(0, 0),
    frame.toWorld(clip.width - 1, 0),
    frame.toWorld(0, clip.height - 1),
    frame.toWorld(clip.width - 1, clip.height - 1),
  ]
  const xs = corners.map(corner => corner.x)
  const zs = corners.map(corner => corner.z)
  const rect = sampleRect(field, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs))
  const goalOf = (at: number) => gizmo.y + ((clip.heights[at] ?? 0) - clip.low) * gizmo.heightScale
  let moved = 0
  for (let sz = rect.minZ; sz <= rect.maxZ; sz++)
    for (let sx = rect.minX; sx <= rect.maxX; sx++) {
      const { u, v } = frame.toClip(extent.origin.x + sx * step.x, extent.origin.z + sz * step.z)
      if (!(u > -1 && v > -1 && u < clip.width && v < clip.height)) continue
      const u0 = Math.floor(u)
      const v0 = Math.floor(v)
      const fu = u - u0
      const fv = v - v0
      const inClip = (cu: number, cv: number) =>
        cu >= 0 && cv >= 0 && cu < clip.width && cv < clip.height ? cv * clip.width + cu : -1
      const near = [inClip(u0, v0), inClip(u0 + 1, v0), inClip(u0, v0 + 1), inClip(u0 + 1, v0 + 1)]
      if (!near.some(at => at >= 0 && (clip.weights[at] ?? 0) > 0)) continue
      const here = worldY(field.read(sx, sz), extent.elevation)
      const [a, b, c, d] = near.map(at =>
        at < 0 ? here : here + (goalOf(at) - here) * Math.max(clip.weights[at] ?? 0, 0),
      )
      const goal =
        ((a ?? here) * (1 - fu) + (b ?? here) * fu) * (1 - fv) +
        ((c ?? here) * (1 - fu) + (d ?? here) * fu) * fv
      if (mode === 'raise' && goal <= here) continue
      if (mode === 'lower' && goal >= here) continue
      const delta = ((goal - here) * (field.region?.(sx, sz) ?? 1)) / span
      if (delta === 0) continue
      field.deltas.add(sx, sz, delta)
      moved++
    }
  return moved
}
