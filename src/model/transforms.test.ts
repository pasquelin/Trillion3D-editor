import { describe, expect, it } from 'vitest'
import type { Transform, Vec3 } from './level'
import { composedTransform, placedPoints } from './transforms'

describe('placedPoints', () => {
  it('lands each point where composedTransform lands a child there, to the digit', () => {
    const parent: Transform = { position: [3, -1, 2], rotation: [30, 45, -60], scale: [2, 1, 0.5] }
    const points: Vec3[] = [
      [1, 0, 0],
      [-0.5, 2, 4],
      [0, 0, 0],
    ]
    const still: Pick<Transform, 'rotation' | 'scale'> = { rotation: [0, 0, 0], scale: [1, 1, 1] }

    expect(placedPoints(parent, points)).toEqual(
      points.map(position => composedTransform(parent, { position, ...still }).position),
    )
  })
})
