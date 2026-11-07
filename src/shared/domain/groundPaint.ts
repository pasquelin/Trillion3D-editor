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
): GroundPaint {
  const offset = groundMaterialChannelOffset(channel)
  const color: [number, number, number, number] = [0, 0, 0, 0]
  color[offset] = 255
  return paintGroundDisk(before, extent, { ...disk, color }, offset)
}

export function paintGroundDisk(
  before: GroundPaint,
  extent: ReliefExtent,
  disk: GroundPaintDisk,
  onlyChannel?: number,
): GroundPaint {
  const pixels = before.pixels.slice()
  eachDiskPixel(before, extent, disk, (x, z, strength) =>
    paintPixel(pixels, before.width, x, z, disk.color, strength, onlyChannel),
  )
  return { ...before, pixels }
}

/** Where a picture lies on the ground: its first pixel at `origin`, its last at the far corner. */
type PaintArea = Pick<ReliefExtent, 'origin' | 'size'>

/** Each pixel of the disk, with the share of the brush it gets: `amount` faded to the edge. */
export function eachDiskPixel(
  paint: GroundPaint,
  extent: PaintArea,
  disk: Omit<GroundPaintDisk, 'color'>,
  visit: (x: number, z: number, strength: number) => void,
): void {
  const stepX = extent.size.x / Math.max(1, paint.width - 1)
  const stepZ = extent.size.z / Math.max(1, paint.height - 1)
  const { minX, maxX, minZ, maxZ } = diskBounds(paint, extent, disk, stepX, stepZ)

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

/** The first byte of the pixel nearest world (x, z), the point held onto the picture. */
export function paintPixelAt(paint: GroundPaint, extent: PaintArea, x: number, z: number): number {
  const u = (x - extent.origin.x) / extent.size.x
  const v = (z - extent.origin.z) / extent.size.z
  const px = clamp(Math.round(u * (paint.width - 1)), 0, paint.width - 1)
  const pz = clamp(Math.round(v * (paint.height - 1)), 0, paint.height - 1)
  return (pz * paint.width + px) * 4
}

/** A channel's weight, 0 to 1, at the pixel nearest world (x, z). */
export function paintWeightAt(
  paint: GroundPaint,
  extent: PaintArea,
  channel: GroundMaterialChannel,
  x: number,
  z: number,
): number {
  const at = paintPixelAt(paint, extent, x, z) + groundMaterialChannelOffset(channel)
  return (paint.pixels[at] ?? 0) / 255
}

function diskBounds(
  paint: GroundPaint,
  extent: PaintArea,
  disk: Omit<GroundPaintDisk, 'color'>,
  stepX: number,
  stepZ: number,
) {
  return {
    minX: clamp(Math.floor((disk.x - disk.radius - extent.origin.x) / stepX), 0, paint.width),
    maxX: clamp(Math.ceil((disk.x + disk.radius - extent.origin.x) / stepX), 0, paint.width - 1),
    minZ: clamp(Math.floor((disk.z - disk.radius - extent.origin.z) / stepZ), 0, paint.height),
    maxZ: clamp(Math.ceil((disk.z + disk.radius - extent.origin.z) / stepZ), 0, paint.height - 1),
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
