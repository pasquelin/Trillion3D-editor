import { describe, expect, it } from 'vitest'
import { compose, decompose, invertAffine, mmul, qnorm } from './quat'

describe('skeleton arithmetic', () => {
  const turn = qnorm([0.7071, 0, 0.3, 0.7071])
  const matrix = compose([1, 2, 3], turn, [0.01, 0.01, 0.01])

  it('inverts a turned, scaled and moved parent', () => {
    const product = mmul(matrix, invertAffine(matrix))
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    product.forEach((value, at) => expect(value).toBeCloseTo(identity[at] ?? 0, 9))
  })

  it("reads a node's matrix back as its pose", () => {
    const pose = decompose(matrix)
    expect(pose.t).toEqual([1, 2, 3])
    pose.s.forEach(value => expect(value).toBeCloseTo(0.01, 9))
    pose.q.forEach((value, at) => expect(value).toBeCloseTo(turn[at] ?? 0, 6))
  })
})
