import { describe, expect, it } from 'vitest'
import type { HeightmapSamples } from './heightmap'
import { reliefReader } from './relief'
import { rayHitSurface, surfaceHeightAt, type ReliefSurfaceRead } from './reliefRay'

/** A 5×5 grid over 4 × 4 m whose height rises 1 m per metre along x. */
function ramp(): ReliefSurfaceRead {
  const samples: HeightmapSamples = {
    width: 5,
    height: 5,
    values: Float32Array.from({ length: 25 }, (_, at) => at % 5),
  }
  const extent = { origin: { x: 0, z: 0 }, size: { x: 4, z: 4 }, elevation: { min: 0, max: 1 } }
  return { samples, extent, read: reliefReader(samples, 64, [], extent), range: { min: 0, max: 4 } }
}

describe('surfaceHeightAt', () => {
  it('reads the samples bilinearly between texels', () => {
    expect(surfaceHeightAt(ramp(), 1.5, 2.25)).toBeCloseTo(1.5)
  })

  it('answers null off the terrain rather than clamping in', () => {
    expect(surfaceHeightAt(ramp(), -0.1, 2)).toBeNull()
    expect(surfaceHeightAt(ramp(), 2, 4.1)).toBeNull()
  })
})

describe('rayHitSurface', () => {
  it('lands a vertical ray on the surface under it', () => {
    const hit = rayHitSurface(ramp(), { x: 2.5, y: 10, z: 1 }, { x: 0, y: -1, z: 0 }, 100)
    expect(hit?.y).toBeCloseTo(2.5, 4)
    expect(hit?.distance).toBeCloseTo(7.5, 4)
  })

  it('meets the slope first along a slanted ray', () => {
    const hit = rayHitSurface(ramp(), { x: 0, y: 1, z: 2 }, { x: 1, y: 0, z: 0 }, 100)
    // Travelling +x at y = 1, the ground rises to meet it where x = 1.
    expect(hit?.x).toBeCloseTo(1, 3)
  })

  it('misses a ray that passes over, or stops short of, the terrain', () => {
    expect(rayHitSurface(ramp(), { x: -1, y: 10, z: 2 }, { x: 1, y: 0, z: 0 }, 100)).toBeNull()
    expect(rayHitSurface(ramp(), { x: 2, y: 10, z: 2 }, { x: 0, y: -1, z: 0 }, 5)).toBeNull()
  })
})
