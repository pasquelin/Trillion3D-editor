import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { SequenceKey } from '@/model/sequence'
import { newKey, settledKeys, valueAt } from './sequenceCurve'

const key = (seconds: number, value: number, change: Partial<SequenceKey> = {}): SequenceKey => ({
  ...newKey(seconds * SECOND, value, 'cubic'),
  ...change,
})

describe('a channel read at a time', () => {
  it('has no value without keys, and holds before the first and after the last', () => {
    expect(valueAt([], 0)).toBeUndefined()
    const keys = settledKeys([key(1, 5), key(2, 9)])
    expect(valueAt(keys, 0)).toBe(5)
    expect(valueAt(keys, 3 * SECOND)).toBe(9)
  })

  it('holds a constant key until the next one, and goes straight on a linear one', () => {
    const constant = settledKeys([key(0, 0, { interpolation: 'constant' }), key(1, 10)])
    expect(valueAt(constant, 0.99 * SECOND)).toBe(0)
    const linear = settledKeys([key(0, 0, { interpolation: 'linear' }), key(1, 10)])
    expect(valueAt(linear, 0.25 * SECOND)).toBeCloseTo(2.5)
  })

  it('eases between two auto keys, flat at both ends', () => {
    const keys = settledKeys([key(0, 0), key(1, 10)])
    expect(keys.map(one => one.leave)).toEqual([0, 0])
    expect(valueAt(keys, 0.5 * SECOND)).toBeCloseTo(5)
    expect(valueAt(keys, 0.1 * SECOND)).toBeLessThan(1)
  })

  it('never overshoots a key with auto tangents, the default', () => {
    const keys = settledKeys([key(0, 0), key(1, 10), key(1.1, 10.5), key(2, 0)])
    for (let at = 0; at <= 2 * SECOND; at += SECOND / 50)
      expect(valueAt(keys, at)).toBeLessThanOrEqual(10.5 + 1e-9)
    // A peak is flat; a key on a slope is not.
    expect(keys[2]?.leave).toBe(0)
    expect(keys[1]?.leave).toBeGreaterThan(0)
  })

  it('follows a user slope through the key', () => {
    const keys = settledKeys([key(0, 0, { tangentMode: 'user', leave: 20, arrive: 20 }), key(1, 0)])
    expect(valueAt(keys, 0.1 * SECOND)).toBeGreaterThan(1)
  })

  it('keeps one key per instant, the later one winning', () => {
    const keys = settledKeys([key(1, 1), key(0, 0), key(1, 2)])
    expect(keys.map(one => [one.time, one.value])).toEqual([
      [0, 0],
      [SECOND, 2],
    ])
  })
})
