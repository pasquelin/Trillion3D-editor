import type { LayerInfo } from '@/model/landscape'
import type { ReliefExtent } from './relief'
import type { GroundMaterialChannel } from '@/model/world'
import { groundMaterialChannelOffset } from './world'
import { clamp } from '../numeric'

export type GroundPaint = {
  width: number
  height: number
  pixels: Uint8ClampedArray
}

export type GroundPaintDisk = {
  x: number
  z: number
  radius: number
  amount: number
  falloff: number
  color: readonly [number, number, number, number]
}

export function emptyGroundPaint(width: number, height: number): GroundPaint {
  return { width, height, pixels: new Uint8ClampedArray(width * height * 4) }
}

export function emptyGroundWeights(width: number, height: number): GroundPaint {
  const paint = emptyGroundPaint(width, height)
  for (let offset = 0; offset < paint.pixels.length; offset += 4) paint.pixels[offset] = 255
  return paint
}

export function paintGroundChannelDisk(
  before: GroundPaint,
  extent: ReliefExtent,
  disk: Omit<GroundPaintDisk, 'color'>,
  channel: GroundMaterialChannel,
  reach?: PixelRect,
): GroundPaint {
  const offset = groundMaterialChannelOffset(channel)
  const color: [number, number, number, number] = [0, 0, 0, 0]
  color[offset] = 255
  return paintGroundDisk(before, extent, { ...disk, color }, offset, reach)
}

export function paintGroundDisk(
  before: GroundPaint,
  extent: ReliefExtent,
  disk: GroundPaintDisk,
  onlyChannel?: number,
  reach?: PixelRect,
): GroundPaint {
  const pixels = before.pixels.slice()
  eachDiskPixel(
    before,
    extent,
    disk,
    (x, z, strength) => paintPixel(pixels, before.width, x, z, disk.color, strength, onlyChannel),
    reach,
  )
  return { ...before, pixels }
}

/** Where a picture lies on the ground: its first pixel at `origin`, its last at the far corner. */
type PaintArea = Pick<ReliefExtent, 'origin' | 'size'>

/**
 * Each pixel of the disk, with the share of the brush it gets: `amount` faded to the edge. `reach`
 * is the pixels the disk can touch when the caller already found them (`groundDabRect`).
 */
export function eachDiskPixel(
  paint: GroundPaint,
  extent: PaintArea,
  disk: Omit<GroundPaintDisk, 'color'>,
  visit: (x: number, z: number, strength: number) => void,
  reach?: PixelRect,
): void {
  const stepX = extent.size.x / Math.max(1, paint.width - 1)
  const stepZ = extent.size.z / Math.max(1, paint.height - 1)
  const { minX, maxX, minZ, maxZ } = reach ?? cutTo(paint, rawBounds(extent, disk, stepX, stepZ))

  for (let z = minZ; z <= maxZ; z += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(
        extent.origin.x + x * stepX - disk.x,
        extent.origin.z + z * stepZ - disk.z,
      )
      if (distance > disk.radius) continue
      const edge = disk.radius === 0 ? 1 : 1 - distance / disk.radius
      visit(x, z, clamp(disk.amount * (disk.falloff === 0 ? 1 : edge ** disk.falloff), 0, 1))
    }
  }
}

/** How a layer takes part in the terrain's surface: one of the blends, or `mask`, a layer painted
 *  only for what reads it (a grass's layer or height layer), never drawn (`LayerInfo.mask`). */
export type LayerMix = LayerInfo['blend'] | 'mask'

/** How each layer of a terrain blends, in channel order; a missing entry blends by weight. */
type Blends = readonly (LayerMix | undefined)[]

/** Whether a layer stays out of the mix's sum: laid over it (`alpha`), or never drawn (`mask`). */
const outOfSum = (mix: LayerMix | undefined) => mix === 'alpha' || mix === 'mask'

/** Where world x falls on the picture along its width, in pixels, fractions kept. */
const pixelX = (paint: GroundPaint, extent: PaintArea, x: number): number =>
  clamp(((x - extent.origin.x) / extent.size.x) * (paint.width - 1), 0, paint.width - 1)

/** Where world z falls on the picture along its height, in pixels, fractions kept. */
const pixelZ = (paint: GroundPaint, extent: PaintArea, z: number): number =>
  clamp(((z - extent.origin.z) / extent.size.z) * (paint.height - 1), 0, paint.height - 1)

/**
 * `paint` read at pixel position (fx, fz) between its four nearest pixels, as a filtered texture
 * is, one value, 0 to 1, per byte `offsets` names, into `out`. The four pixels are found once.
 */
function readBilinear(
  paint: GroundPaint,
  fx: number,
  fz: number,
  offsets: readonly number[],
  out: Float32Array | number[],
): void {
  const x0 = Math.floor(fx)
  const z0 = Math.floor(fz)
  const x1 = Math.min(x0 + 1, paint.width - 1)
  const z1 = Math.min(z0 + 1, paint.height - 1)
  const tx = fx - x0
  const tz = fz - z0
  const a = (z0 * paint.width + x0) * 4
  const b = (z0 * paint.width + x1) * 4
  const c = (z1 * paint.width + x0) * 4
  const d = (z1 * paint.width + x1) * 4
  const { pixels } = paint
  for (let index = 0; index < offsets.length; index++) {
    const offset = offsets[index] ?? 0
    const top = ((pixels[a + offset] ?? 0) * (1 - tx) + (pixels[b + offset] ?? 0) * tx) / 255
    const bottom = ((pixels[c + offset] ?? 0) * (1 - tx) + (pixels[d + offset] ?? 0) * tx) / 255
    out[index] = top * (1 - tz) + bottom * tz
  }
}

/**
 * `weights` as the engine's blend reads them: the layers that mix by weight or by height summed to
 * 1 — the first of them alone where nothing is painted —, an alpha layer (laid over the rest by
 * its own weight) and a mask (never drawn) left as painted.
 */
function settleWeights(weights: Float32Array | number[], blends: Blends): void {
  let total = 0
  let first = -1
  for (let index = 0; index < weights.length; index++) {
    if (outOfSum(blends[index])) continue
    if (first < 0) first = index
    total += weights[index] ?? 0
  }
  if (first < 0) return
  if (total <= 0) {
    weights[first] = 1
    return
  }
  for (let index = 0; index < weights.length; index++)
    if (!outOfSum(blends[index])) weights[index] = (weights[index] ?? 0) / total
}

/**
 * The weights the engine's surface ends up giving each layer (`blendLayers`), from the settled
 * ones the terrain holds, in place. A `height` layer weighs `clamp(2w - 0.5, 0.0001, 1)` (no
 * height picture is read: the engine's 0.5) and every weight and height layer is divided by their
 * sum; an alpha layer is laid over everything before it by its own weight, which takes that much
 * from each of them. Without a height layer the weights stand as they are. A mask takes no part
 * and keeps its painted weight, which what names it reads.
 */
function blendedWeights(weights: Float32Array | number[], blends: Blends): void {
  const heightBlended = blends.includes('height')
  if (heightBlended) {
    let sum = 0
    for (let index = 0; index < weights.length; index++) {
      if (outOfSum(blends[index])) continue
      const weight = weights[index] ?? 0
      const held = blends[index] === 'height' ? clamp(2 * weight - 0.5, 0.0001, 1) : weight
      weights[index] = held
      sum += held
    }
    for (let index = 0; index < weights.length; index++)
      if (!outOfSum(blends[index])) weights[index] = (weights[index] ?? 0) / sum
  }
  // Alpha layers last, in order: each lerps the rest toward itself.
  for (let layer = 0; layer < weights.length; layer++) {
    if (blends[layer] !== 'alpha') continue
    const over = weights[layer] ?? 0
    for (let index = 0; index < layer; index++)
      if (blends[index] !== 'mask') weights[index] = (weights[index] ?? 0) * (1 - over)
  }
}

/**
 * The layers' weights at pixel position (fx, fz) as the drawing, the game and the actions read
 * them: between four pixels, then settled by each layer's blend. `out` is all zero without a
 * picture, and the first layer takes it.
 */
export function readSettled(
  paint: GroundPaint | null,
  fx: number,
  fz: number,
  offsets: readonly number[],
  blends: Blends,
  out: Float32Array | number[],
): void {
  out.fill(0)
  if (paint) readBilinear(paint, fx, fz, offsets, out)
  settleWeights(out, blends)
}

/** The byte of each channel in a pixel, as a list a read takes (shared, never changed). */
const CHANNEL_OFFSET: Record<GroundMaterialChannel, number[]> = {
  r: [groundMaterialChannelOffset('r')],
  g: [groundMaterialChannelOffset('g')],
  b: [groundMaterialChannelOffset('b')],
  a: [groundMaterialChannelOffset('a')],
}

/** Where a one-channel read lands: shared scratch, overwritten by the next call. */
const ONE = [0]

/** A channel's weight, 0 to 1, at world (x, z), read between the four nearest pixels. */
export function paintWeightAt(
  paint: GroundPaint,
  extent: PaintArea,
  channel: GroundMaterialChannel,
  x: number,
  z: number,
): number {
  readBilinear(
    paint,
    pixelX(paint, extent, x),
    pixelZ(paint, extent, z),
    CHANNEL_OFFSET[channel],
    ONE,
  )
  return ONE[0] ?? 0
}

/**
 * A terrain's paint layers in channel order, prepared once to be read many times: each one's
 * channel, its byte in a pixel, how it blends, and the buffer a read settles its weights in.
 */
export type PaintLayers = {
  channels: GroundMaterialChannel[]
  offsets: number[]
  blends: LayerMix[]
  /** The scratch every read of these layers writes its weights in: overwritten by the next. */
  out: number[]
}

/** `ordered` layers (channel order) prepared to be read (`PaintLayers`). */
export function paintLayersOf(
  ordered: readonly { channel: GroundMaterialChannel; blend: LayerMix }[],
): PaintLayers {
  return {
    channels: ordered.map(layer => layer.channel),
    offsets: ordered.map(layer => groundMaterialChannelOffset(layer.channel)),
    blends: ordered.map(layer => layer.blend),
    out: new Array<number>(ordered.length).fill(0),
  }
}

/**
 * All the layers' weights at world (x, z) as the drawing shows them, in `layers.out`, which is
 * returned: settled (`readSettled`), then blended as the engine's surface blends them
 * (`blendedWeights`). Without a picture the first layer takes the ground. The result is the
 * layers' scratch: the next call on them overwrites it.
 */
export function settledWeightsAt(
  paint: GroundPaint | null,
  extent: PaintArea,
  layers: PaintLayers,
  x: number,
  z: number,
): readonly number[] {
  readSettled(
    paint,
    paint ? pixelX(paint, extent, x) : 0,
    paint ? pixelZ(paint, extent, z) : 0,
    layers.offsets,
    layers.blends,
    layers.out,
  )
  blendedWeights(layers.out, layers.blends)
  return layers.out
}

/**
 * A channel's weight at world (x, z), settled among `layers`; the painted weight alone for a
 * channel that is none of them, 0 without a picture.
 */
export function settledWeightAt(
  paint: GroundPaint | null,
  extent: PaintArea,
  layers: PaintLayers,
  channel: GroundMaterialChannel,
  x: number,
  z: number,
): number {
  const at = layers.channels.indexOf(channel)
  if (at < 0) return paint ? paintWeightAt(paint, extent, channel, x, z) : 0
  return settledWeightsAt(paint, extent, layers, x, z)[at] ?? 0
}

/** A rectangle of pixels (or samples), both ends included. */
export type PixelRect = { minX: number; maxX: number; minZ: number; maxZ: number }

/** The pixels a disk's square reaches, before they are cut to the picture. */
function rawBounds(
  extent: PaintArea,
  disk: Omit<GroundPaintDisk, 'color'>,
  stepX: number,
  stepZ: number,
): PixelRect {
  return {
    minX: Math.floor((disk.x - disk.radius - extent.origin.x) / stepX),
    maxX: Math.ceil((disk.x + disk.radius - extent.origin.x) / stepX),
    minZ: Math.floor((disk.z - disk.radius - extent.origin.z) / stepZ),
    maxZ: Math.ceil((disk.z + disk.radius - extent.origin.z) / stepZ),
  }
}

/** `bounds` cut to the picture. */
function cutTo(paint: GroundPaint, bounds: PixelRect): PixelRect {
  return {
    minX: clamp(bounds.minX, 0, paint.width - 1),
    maxX: clamp(bounds.maxX, 0, paint.width - 1),
    minZ: clamp(bounds.minZ, 0, paint.height - 1),
    maxZ: clamp(bounds.maxZ, 0, paint.height - 1),
  }
}

/**
 * The pixels `disk` can touch, cut to the picture: null when it reaches none. Emptiness is judged
 * on the bounds before they are cut, so a dab off the picture reaches nothing rather than the
 * pixel at its edge.
 */
export function groundDabRect(
  paint: GroundPaint,
  extent: PaintArea,
  disk: Omit<GroundPaintDisk, 'color'>,
): PixelRect | null {
  const stepX = extent.size.x / Math.max(1, paint.width - 1)
  const stepZ = extent.size.z / Math.max(1, paint.height - 1)
  const bounds = rawBounds(extent, disk, stepX, stepZ)
  if (
    bounds.maxX < 0 ||
    bounds.minX > paint.width - 1 ||
    bounds.maxZ < 0 ||
    bounds.minZ > paint.height - 1
  )
    return null
  return cutTo(paint, bounds)
}

/** `rect` grown to hold `other`; `other` alone where there is no rect yet. */
export function joinPixelRects(rect: PixelRect | null, other: PixelRect): PixelRect {
  if (!rect) return other
  return {
    minX: Math.min(rect.minX, other.minX),
    maxX: Math.max(rect.maxX, other.maxX),
    minZ: Math.min(rect.minZ, other.minZ),
    maxZ: Math.max(rect.maxZ, other.maxZ),
  }
}

function paintPixel(
  pixels: Uint8ClampedArray,
  width: number,
  x: number,
  z: number,
  color: GroundPaintDisk['color'],
  strength: number,
  onlyChannel?: number,
): void {
  const offset = (z * width + x) * 4
  for (let channel = 0; channel < 4; channel += 1) {
    if (onlyChannel !== undefined && channel !== onlyChannel) continue
    pixels[offset + channel] = blend(pixels[offset + channel], color[channel] ?? 0, strength)
  }
}

function blend(before: number | undefined, after: number, strength: number): number {
  return Math.round((before ?? 0) * (1 - strength) + after * strength)
}
