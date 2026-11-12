import { describe, expect, it } from 'vitest'
import {
  emptyGroundPaint,
  emptyGroundWeights,
  groundDabRect,
  joinPixelRects,
  paintLayersOf,
  settledWeightsAt,
  paintGroundChannelDisk,
  paintGroundDisk,
} from './groundPaint'

describe('ground paint', () => {
  it('paints the RGBA texels covered by a world-space dab', () => {
    const before = emptyGroundPaint(5, 5)
    const after = paintGroundDisk(
      before,
      { origin: { x: 10, z: 20 }, size: { x: 4, z: 4 }, elevation: { min: 0, max: 1 } },
      { x: 12, z: 22, radius: 1.1, amount: 1, falloff: 0, color: [20, 180, 40, 255] },
    )

    const pixel = (x: number, z: number) => [
      ...after.pixels.slice((z * 5 + x) * 4, (z * 5 + x) * 4 + 4),
    ]
    expect(pixel(2, 2)).toEqual([20, 180, 40, 255])
    expect(pixel(1, 2)).toEqual([20, 180, 40, 255])
    expect(pixel(0, 0)).toEqual([0, 0, 0, 0])
    expect(before.pixels.every(value => value === 0)).toBe(true)
  })

  it('starts splat weights with the legacy layer fully visible', () => {
    const paint = emptyGroundWeights(2, 2)

    expect([...paint.pixels]).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0])
  })

  it('paints only the armed material channel', () => {
    const before = emptyGroundWeights(3, 3)
    before.pixels[4] = 64
    const after = paintGroundChannelDisk(
      before,
      { origin: { x: 0, z: 0 }, size: { x: 2, z: 2 }, elevation: { min: 0, max: 1 } },
      { x: 1, z: 0, radius: 0, amount: 1, falloff: 0 },
      'g',
    )

    expect([...after.pixels.slice(4, 8)]).toEqual([64, 255, 0, 0])
    expect([...before.pixels.slice(4, 8)]).toEqual([64, 0, 0, 0])
  })

  it('bounds the pixels a dab reaches, none when it is off the picture', () => {
    const paint = emptyGroundPaint(5, 5)
    const extent = { origin: { x: 0, z: 0 }, size: { x: 4, z: 4 } }
    const dab = (x: number, z: number) => ({ x, z, radius: 1, amount: 1, falloff: 0 })
    expect(groundDabRect(paint, extent, dab(2, 2))).toEqual({ minX: 1, maxX: 3, minZ: 1, maxZ: 3 })
    expect(groundDabRect(paint, extent, dab(0, 0))).toEqual({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 })
    expect(groundDabRect(paint, extent, dab(-5, 2))).toBeNull()
    expect(groundDabRect(paint, extent, dab(9, 2))).toBeNull()
    const one = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 }
    const other = { minX: 3, maxX: 4, minZ: 2, maxZ: 3 }
    expect(joinPixelRects(null, one)).toBe(one)
    expect(joinPixelRects(one, other)).toEqual({ minX: 0, maxX: 4, minZ: 0, maxZ: 3 })
  })

  it('weighs layers as the engine’s blend does: height sharpened, alpha laid last', () => {
    const one = { origin: { x: 0, z: 0 }, size: { x: 1, z: 1 } }
    const pixel = (r: number, g: number) => ({
      width: 1,
      height: 1,
      pixels: new Uint8ClampedArray([r, g, 0, 0]),
    })
    // blendLayers: a height layer takes clamp(lerp(-1, 1, w) + 0.5, 0.0001, 1), then the weight
    // and height layers are divided by their sum.
    const height = paintLayersOf([
      { channel: 'r', blend: 'height' },
      { channel: 'g', blend: 'weight' },
    ])
    const sharp = [...settledWeightsAt(pixel(191, 64), one, height, 0.5, 0.5)]
    const r = 191 / 255
    const g = 64 / 255
    const heldR = Math.min(Math.max(2 * (r / (r + g)) - 0.5, 0.0001), 1)
    const heldG = g / (r + g)
    expect(sharp[0]).toBeCloseTo(heldR / (heldR + heldG), 5)
    expect(sharp[1]).toBeCloseTo(heldG / (heldR + heldG), 5)
    // An alpha layer is laid over the others by its own weight: they keep what it leaves.
    const alpha = paintLayersOf([
      { channel: 'r', blend: 'weight' },
      { channel: 'g', blend: 'alpha' },
    ])
    const over = [...settledWeightsAt(pixel(255, 128), one, alpha, 0.5, 0.5)]
    expect(over[1]).toBeCloseTo(128 / 255, 5)
    expect(over[0]).toBeCloseTo(1 - 128 / 255, 5)
  })
})
