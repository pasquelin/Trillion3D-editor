import { describe, expect, it } from 'vitest'
import type { Quat, V3 } from '@shared/vec3'
import { surfaceLift, surfaceRayFrom, surfaceTurn } from './surfaceSnap'

const UPRIGHT: Quat = { x: 0, y: 0, z: 0, w: 1 }

/** Where a turn sends the up axis. */
function upOf(q: Quat): V3 {
  // The second column of the rotation matrix.
  return {
    x: 2 * (q.x * q.y - q.w * q.z),
    y: 1 - 2 * (q.x * q.x + q.z * q.z),
    z: 2 * (q.y * q.z + q.w * q.x),
  }
}

describe('laying what is dragged on a surface', () => {
  it('casts from just above the top of the box, through its middle', () => {
    expect(surfaceRayFrom({ x: 0, y: 0, z: -2 }, { x: 2, y: 1, z: 2 })).toEqual({
      x: 1,
      y: 1.001,
      z: 0,
    })
  })

  it('lifts the lowest point onto the surface, the offset above it', () => {
    expect(surfaceLift(3, 0.5, 0)).toBe(-2.5)
    expect(surfaceLift(0, 0, 0.1)).toBeCloseTo(0.1)
  })

  it('leaves an upright object upright on a level floor', () => {
    const turn = surfaceTurn({ x: 0, y: 1, z: 0 }, UPRIGHT)
    expect(upOf(turn).y).toBeCloseTo(1)
  })

  it('lays the object’s up along the slope it meets', () => {
    const slope = { x: 0, y: Math.SQRT1_2, z: Math.SQRT1_2 }
    const up = upOf(surfaceTurn(slope, UPRIGHT))
    expect(up.y).toBeCloseTo(slope.y)
    expect(up.z).toBeCloseTo(slope.z)
  })
})
