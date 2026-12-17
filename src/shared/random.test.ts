// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { createRandom } from './random'

const drawn = (seed: number, count: number): number[] => {
  const random = createRandom(seed)
  return Array.from({ length: count }, () => random.next())
}

describe('the generator a world draws from', () => {
  it('answers the same sequence for the same seed, and another for another', () => {
    expect(drawn(7, 5)).toEqual(drawn(7, 5))
    expect(drawn(7, 5)).not.toEqual(drawn(8, 5))
  })

  it('stays inside the unit interval', () => {
    const values = drawn(3, 500)

    expect(values.every(value => value >= 0 && value < 1)).toBe(true)
  })

  it('draws whole numbers under a bound, and nothing at all under none', () => {
    const random = createRandom(11)
    const values = Array.from({ length: 200 }, () => random.int(6))

    expect(values.every(value => Number.isInteger(value) && value >= 0 && value < 6)).toBe(true)
    expect(new Set(values).size).toBe(6)
    expect(createRandom(11).int(0)).toBe(0)
  })
})

/** The editor's own Mulberry32, as it was before the engine's took its place: the reference. */
function drawnBefore(seed: number, count: number): number[] {
  let state = seed >>> 0
  return Array.from({ length: count }, () => {
    state = (state + 0x6d2b79f5) >>> 0
    let drawn = Math.imul(state ^ (state >>> 15), 1 | state)
    drawn = (drawn + Math.imul(drawn ^ (drawn >>> 7), 61 | drawn)) ^ drawn
    return ((drawn ^ (drawn >>> 14)) >>> 0) / 4294967296
  })
}

describe('the engine generator behind it', () => {
  it('draws, for every seed, the numbers the editor drew before, to the bit', () => {
    const seeds = [0, 1, 2, 42, 0x5bd1e995, 2 ** 31, 2 ** 32 - 1, 2 ** 32, -1, -(2 ** 31), 1.5]
    seeds.push(NaN, Infinity, 2 ** 53, ...Array.from({ length: 2000 }, (_, at) => at * 2654435761))
    const differing = seeds.filter(
      seed => drawn(seed, 500).join() !== drawnBefore(seed, 500).join(),
    )
    expect(differing).toEqual([])
  })
})
