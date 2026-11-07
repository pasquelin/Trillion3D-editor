import { describe, expect, it } from 'vitest'
import {
  conjugate,
  cross,
  DEG,
  fromAxisAngle,
  multiply,
  normalize,
  rotate,
  TO_DEGREES,
} from './vec3'

const UP = { x: 0, y: 1, z: 0 }

describe('the vector and quaternion kit', () => {
  it('turns a vector a quarter about the up axis, and back by the conjugate', () => {
    const quarter = fromAxisAngle(UP, Math.PI / 2)
    const turned = rotate({ x: 1, y: 0, z: 0 }, quarter)
    expect(turned.x).toBeCloseTo(0)
    expect(turned.z).toBeCloseTo(-1)
    const back = rotate(turned, conjugate(quarter))
    expect(back.x).toBeCloseTo(1)
    expect(back.z).toBeCloseTo(0)
  })

  it('applies the right-hand turn first, as three.js multiplies', () => {
    const yaw = fromAxisAngle(UP, Math.PI / 2)
    const pitch = fromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI / 2)
    const both = rotate({ x: 0, y: 0, z: -1 }, multiply(yaw, pitch))
    // Pitched up first, the gaze points up; the yaw then leaves it there.
    expect(both.y).toBeCloseTo(1)
  })

  it('keeps a zero vector at zero and reads degrees both ways', () => {
    expect(normalize({ x: 0, y: 0, z: 0 })).toEqual({ x: 0, y: 0, z: 0 })
    expect(cross({ x: 1, y: 0, z: 0 }, UP)).toEqual({ x: 0, y: 0, z: 1 })
    expect(90 * DEG * TO_DEGREES).toBeCloseTo(90)
  })
})
