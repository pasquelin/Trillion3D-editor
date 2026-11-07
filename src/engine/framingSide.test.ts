import { describe, expect, it } from 'vitest'
import { testEngine as engine } from '@/testing/engine-fixtures'
import type { V3 } from '@shared/vec3'
import { framingSideOf } from './navigationMath'

/** The eye the engine frames a unit box on the floor from, for a camera at `eye` aiming at `aim`. */
function framedFrom(eye: V3, aim: V3) {
  const box = engine.math.box3()
  box.min.set(-0.5, 0, -0.5)
  box.max.set(0.5, 1, 0.5)
  const { position } = engine.pose.fromBounds(box, { direction: framingSideOf(eye, aim) })
  const [x, y, z] = Array.isArray(position) ? position.map(Number) : [NaN, NaN, NaN]
  return { x, y, z }
}

describe('framing an actor (key F, viewport.frame)', () => {
  const aim = { x: 0, y: 0.5, z: 0 }

  it('keeps the camera on the side it stood, never under the floor', () => {
    for (const eye of [
      { x: 4, y: 6, z: 4 },
      { x: -5, y: 3, z: 2 },
      { x: 0, y: 8, z: -6 },
    ]) {
      const framed = framedFrom(eye, aim)
      expect(framed.y).toBeGreaterThan(aim.y)
      const along = (framed.x - aim.x) * (eye.x - aim.x) + (framed.z - aim.z) * (eye.z - aim.z)
      expect(along).toBeGreaterThan(0)
    }
  })

  it('falls back to the default diagonal when the eye sits on its target', () => {
    const framed = framedFrom(aim, aim)
    expect(Number.isFinite(framed.x + framed.y + framed.z)).toBe(true)
  })
})
