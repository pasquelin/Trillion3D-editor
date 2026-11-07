import { describe, expect, it } from 'vitest'
import { groundFor } from './previewStage'

describe('the grid under a model', () => {
  it.each([
    ['a chest', 1.9, 1, 3],
    ['a house', 30, 10, 30],
    ['a cup', 0.15, 0.1, 0.30000000000000004],
    ['nothing measured', 0, 1, 3],
  ])('fits %s', (_case, longest, step, half) => {
    expect(groundFor(longest)).toEqual({ axes: false, step, half })
  })

  it('stays a few lines each way, whatever the size', () => {
    for (const longest of [0.003, 0.9, 7, 99, 4200]) {
      const { half, step } = groundFor(longest)
      expect(half / step).toBeLessThanOrEqual(10)
      expect(half).toBeGreaterThanOrEqual(longest / 2)
    }
  })
})
