import { describe, expect, it } from 'vitest'
import { attenuationOf } from '@/model/sound'
import { attenuationShapes, placed } from './soundAids'

/** The farthest any point of the segments lies from the origin. */
const reach = (segments: number[]) => {
  let far = 0
  for (let at = 0; at < segments.length; at += 3)
    far = Math.max(far, Math.hypot(segments[at] ?? 0, segments[at + 1] ?? 0, segments[at + 2] ?? 0))
  return far
}

describe('the attenuation visualizer', () => {
  it('draws the sphere at its radius, and the falloff’s end at the radius plus the falloff', () => {
    const { inner, outer } = attenuationShapes(attenuationOf({ radius: 4, falloffDistance: 36 }))
    expect(reach(inner)).toBeCloseTo(4)
    expect(reach(outer)).toBeCloseTo(40)
  })

  it('draws a box as twelve edges, grown by the falloff on every side', () => {
    const { inner, outer } = attenuationShapes(
      attenuationOf({ shape: 'box', extent: [1, 2, 3], falloffDistance: 1 }),
    )
    expect(inner).toHaveLength(12 * 6)
    expect(reach(inner)).toBeCloseTo(Math.hypot(1, 2, 3))
    expect(reach(outer)).toBeCloseTo(Math.hypot(2, 3, 4))
  })

  it('reaches a cone’s length from its apex, ahead of the actor', () => {
    const { inner } = attenuationShapes(
      attenuationOf({ shape: 'cone', radius: 5, coneAngle: 20, falloffDistance: 0 }),
    )
    expect(reach(inner)).toBeCloseTo(5)
    const zs = inner.filter((_, index) => index % 3 === 2)
    expect(Math.min(...zs)).toBeCloseTo(-5, 1)
    expect(Math.max(...zs)).toBeLessThanOrEqual(0)
  })

  it('places the shape where the sound stands', () => {
    const moved = placed([1, 0, 0], {
      position: [10, 0, 0],
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
    })
    expect(moved).toEqual([11, 0, 0])
  })
})
