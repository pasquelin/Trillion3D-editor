import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { SequenceChannel, SequenceKey } from '@/model/sequence'
import { newKey, settledKeys, readAt, valueAt } from './sequenceCurve'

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
    const linear = settledKeys([
      key(0, 0, { interpolation: 'linear' }),
      key(1, 10, { interpolation: 'linear' }),
    ])
    expect(valueAt(linear, 0.25 * SECOND)).toBeCloseTo(2.5)
    // A linear key before a cubic one is a cubic segment in the engine, so it is not straight.
    const promoted = settledKeys([key(0, 0, { interpolation: 'linear' }), key(1, 10)])
    expect(valueAt(promoted, 0.25 * SECOND)).not.toBeCloseTo(2.5, 2)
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

describe('a channel read as the engine reads it', () => {
  const ramp = [key(0, 0, { interpolation: 'linear' }), key(1, 10, { interpolation: 'linear' })]

  it('goes on past its keys as its extrapolations say', () => {
    expect(valueAt(ramp, 2.5 * SECOND)).toBe(10)
    expect(valueAt(ramp, 2.5 * SECOND, { postInfinity: 'none' })).toBeUndefined()
    expect(valueAt(ramp, 2.5 * SECOND, { postInfinity: 'linear' })).toBeCloseTo(25)
    expect(valueAt(ramp, 2.5 * SECOND, { postInfinity: 'cycle' })).toBeCloseTo(5)
    expect(valueAt(ramp, 2.5 * SECOND, { postInfinity: 'cycleWithOffset' })).toBeCloseTo(25)
    // The second lap of an oscillation runs back.
    expect(valueAt(ramp, 1.25 * SECOND, { postInfinity: 'oscillate' })).toBeCloseTo(7.5)
  })

  it('bends a segment whose handle carries a weight', () => {
    const plain = [key(0, 0, { tangentMode: 'user' }), key(1, 1, { tangentMode: 'user' })]
    const weighted = [
      key(0, 0, { tangentMode: 'user', weightMode: 'leave', leaveWeight: 0.9 }),
      key(1, 1, { tangentMode: 'user' }),
    ]
    const at = 0.5 * SECOND
    expect(valueAt(weighted, at)).not.toBeCloseTo(valueAt(plain, at) ?? 0, 3)
    expect(valueAt(weighted, 0)).toBe(0)
    expect(valueAt(weighted, SECOND)).toBe(1)
  })

  it('holds a weighted handle at its weight, none given being zero long', () => {
    const flat = [key(0, 0, { tangentMode: 'user' }), key(1, 1, { tangentMode: 'user' })]
    const none = [
      key(0, 0, { tangentMode: 'user', weightMode: 'leave' }),
      key(1, 1, { tangentMode: 'user' }),
    ]
    // A handle of no length leaves the curve to the other one alone.
    expect(valueAt(none, 0.25 * SECOND)).not.toBeCloseTo(valueAt(flat, 0.25 * SECOND) ?? 0, 3)
  })

  it('settles an auto key as the engine does: held under a slope and a half, not three', () => {
    // The reviewer's example: the slope through the neighbours is 9.09, the gentler side 1.5.
    const keys = settledKeys([key(0, 0), key(1, 1), key(1.1, 10)])
    expect(keys[1]?.leave).toBeCloseTo(1.5)
  })

  it('reads the end key’s own interpolation past it, and a constant end flat', () => {
    const line = [key(0, 0, { interpolation: 'linear' }), key(1, 10, { interpolation: 'constant' })]
    expect(valueAt(line, 2 * SECOND, { postInfinity: 'linear' })).toBe(10)
    const cubic = [
      key(0, 0, { tangentMode: 'user' }),
      key(1, 10, { tangentMode: 'user', leave: 4 }),
    ]
    expect(valueAt(cubic, 2 * SECOND, { postInfinity: 'linear' })).toBeCloseTo(14)
  })

  it('turns a linear key before a cubic one into a cubic segment', () => {
    const keys = [
      key(0, 0, { interpolation: 'linear' }),
      key(1, 1, { tangentMode: 'user', arrive: 0, leave: 0 }),
    ]
    const straight = [
      key(0, 0, { interpolation: 'linear' }),
      key(1, 1, { interpolation: 'linear' }),
    ]
    expect(valueAt(keys, 0.25 * SECOND)).not.toBeCloseTo(valueAt(straight, 0.25 * SECOND) ?? 0, 3)
  })

  it('lets a constant key keep its arriving weight for the cubic segment into it', () => {
    const into = (weighted: boolean) => {
      const weights: Partial<SequenceKey> = weighted
        ? { weightMode: 'arrive', arriveWeight: 0.2 }
        : {}
      return [
        key(0, 0, { tangentMode: 'user' }),
        key(1, 1, { interpolation: 'constant', ...weights }),
      ]
    }
    const at = 0.5 * SECOND
    expect(valueAt(into(true), at)).not.toBeCloseTo(valueAt(into(false), at) ?? 0, 3)
  })

  it('settles three smart auto keys in a row as the engine does, and settles them only once', () => {
    const smart = (seconds: number, value: number) =>
      key(seconds, value, { tangentMode: 'smartAuto' })
    const keys = settledKeys([smart(0, 0), smart(1, 1), smart(2, 3), smart(3, 4), smart(4, 8)])
    // Worked by hand from the engine's loop: each key reads the handle its neighbour just got.
    expect(keys.map(one => one.leave)).toEqual([0, 1.5, 1.5, 0.75, 0])
    expect(settledKeys(keys).map(one => one.leave)).toEqual(keys.map(one => one.leave))
  })

  describe('its slope, exact', () => {
    /** The slope by a small step either side, to hold the exact one against. */
    const stepped = (keys: SequenceKey[], at: number, edges = {}) => {
      const step = 100
      const high = valueAt(keys, at + step, edges) ?? 0
      const low = valueAt(keys, at - step, edges) ?? 0
      return ((high - low) * SECOND) / (2 * step)
    }
    const user = (
      seconds: number,
      value: number,
      slope: number,
      change: Partial<SequenceKey> = {},
    ) => key(seconds, value, { tangentMode: 'user', arrive: slope, leave: slope, ...change })

    it('is the derivative of the Hermite, the Bézier and the line the engine plays', () => {
      const hermite = [user(0, 0, 2), user(1, 1, 0.5)]
      const weighted = [user(0, 0, 2, { weightMode: 'leave', leaveWeight: 1.5 }), user(1, 1, 0.5)]
      const line = [key(0, 0, { interpolation: 'linear' }), key(1, 10, { interpolation: 'linear' })]
      for (const keys of [hermite, weighted, line])
        for (const at of [0.2, 0.5, 0.8])
          expect(readAt(keys, at * SECOND)?.slope ?? 0).toBeCloseTo(stepped(keys, at * SECOND), 3)
    })

    it('turns about on a lap run backwards, and is the line’s past the keys', () => {
      const keys = [user(0, 0, 2), user(1, 1, 0.5)]
      const swing: Partial<SequenceChannel> = { postInfinity: 'oscillate' }
      expect(readAt(keys, 1.25 * SECOND, swing)?.slope ?? 0).toBeCloseTo(
        stepped(keys, 1.25 * SECOND, swing),
        3,
      )
      expect(readAt(keys, 3 * SECOND, swing)?.slope ?? 0).toBeLessThan(
        readAt(keys, 2.75 * SECOND, swing)?.slope ?? 0,
      )
      expect(readAt(keys, 3 * SECOND, { postInfinity: 'linear' })?.slope).toBe(0.5)
      expect(readAt(keys, 3 * SECOND, { postInfinity: 'none' })?.slope).toBeUndefined()
    })
  })
})
