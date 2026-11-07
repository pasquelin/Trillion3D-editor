import { describe, expect, it } from 'vitest'
import { reduceLinear } from './grading'
import { panoramaCube, panoramaSky } from './skyLight'

/** A panorama in floats, each pixel the light `paint` says of its direction. */
function painted(
  width: number,
  height: number,
  paint: (x: number, y: number, z: number) => number,
) {
  const pixels = new Float32Array(width * height * 4)
  for (let row = 0; row < height; row++) {
    const down = (row + 0.5) / height
    const elevation = (0.5 - down) * Math.PI
    for (let column = 0; column < width; column++) {
      // three's `equirectUv` read backwards: u = atan2(z, x) / 2π + 0.5.
      const turn = ((column + 0.5) / width - 0.5) * Math.PI * 2
      const value = paint(
        Math.cos(elevation) * Math.cos(turn),
        Math.sin(elevation),
        Math.cos(elevation) * Math.sin(turn),
      )
      pixels.fill(value, (row * width + column) * 4, (row * width + column) * 4 + 3)
      pixels[(row * width + column) * 4 + 3] = 1
    }
  }
  return { width, height, pixels }
}

/** The mean of one face of the cube, on its red channel. */
function faceMean({ size, texels }: { size: number; texels: Float32Array }, face: number) {
  let sum = 0
  const start = face * size * size * 3
  for (let texel = 0; texel < size * size; texel++) sum += texels[start + texel * 3]
  return sum / (size * size)
}

describe('the cube of a panorama', () => {
  it('holds the engine form: six faces of three linear numbers a texel', () => {
    const cube = panoramaCube(
      painted(16, 8, () => 0.5),
      4,
    )
    expect(cube.size).toBe(4)
    expect(cube.texels.length).toBe(6 * 4 * 4 * 3)
    expect(cube.texels[0]).toBeCloseTo(0.5, 5)
  })

  /**
   * The engine's cube is read in a frame whose third axis is up (`cubeToScene`): the light that
   * comes from above the scene is written on its +z face, measured on screen as well.
   */
  it('writes each direction of the scene on the face the engine reads it from', () => {
    const sky = panoramaCube(
      painted(128, 64, (_x, y) => (y > 0.7 ? 1 : 0)),
      16,
    )
    const scenePlusZ = panoramaCube(
      painted(128, 64, (_x, _y, z) => (z > 0.7 ? 1 : 0)),
      16,
    )
    const scenePlusX = panoramaCube(
      painted(128, 64, x => (x > 0.7 ? 1 : 0)),
      16,
    )

    // Faces in the order +x, −x, +y, −y, +z, −z of the cube's own frame.
    expect(faceMean(sky, 4)).toBeGreaterThan(0.5)
    expect(faceMean(sky, 2)).toBeLessThan(0.01)
    // Scene +z is the cube's −y.
    expect(faceMean(scenePlusZ, 3)).toBeGreaterThan(0.5)
    expect(faceMean(scenePlusZ, 4)).toBeLessThan(0.01)
    // The first axis is shared.
    expect(faceMean(scenePlusX, 0)).toBeGreaterThan(0.5)
  })

  it('reads a reduced panorama in linear light', () => {
    const small = reduceLinear(
      painted(64, 32, () => 2),
      16,
    )
    expect(panoramaCube(small, 4).texels[5]).toBeCloseTo(2, 5)
  })
})

describe('what the scene is told', () => {
  const cube = { size: 2, texels: new Float32Array(72) }

  it('switches off every part of the module but the light', () => {
    const sky = panoramaSky(cube, { intensity: 1, rotationY: 0 })
    expect(sky.atmosphere).toBe(false)
    expect(sky.sun).toBe(false)
    expect(sky.heightFog).toBe(false)
    expect(sky.clouds).toBe(false)
    expect(sky.skyLight.sourceType).toBe('specifiedCubemap')
    expect(sky.skyLight.realTimeCapture).toBe(false)
    expect(sky.skyLight.cubemap).toBe(cube)
  })

  it('carries the intensity, and turns against the dome, in degrees', () => {
    const sky = panoramaSky(cube, { intensity: 2.5, rotationY: Math.PI / 2 })
    expect(sky.skyLight.intensity).toBe(2.5)
    expect(sky.skyLight.sourceCubemapAngle).toBeCloseTo(-90, 5)
  })
})
