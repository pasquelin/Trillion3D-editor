import { describe, expect, it } from 'vitest'
import { ownBytes } from './bytes'

describe('ownBytes', () => {
  it('keeps bytes that fill a buffer of their own, never copied', () => {
    const whole = new Uint8Array([1, 2, 3])

    expect(ownBytes(whole).buffer).toBe(whole.buffer)
  })

  // A picture sliced out of a model's binary would keep the whole model in memory.
  it('copies a view into a larger buffer, and bytes off a shared one', () => {
    const view = new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4)
    const shared = new Uint8Array(new SharedArrayBuffer(3))
    shared.set([1, 2, 3])

    for (const bytes of [view, shared]) {
      const own = ownBytes(bytes)
      expect(own).toEqual(new Uint8Array([1, 2, 3]))
      expect(own.buffer).toBeInstanceOf(ArrayBuffer)
      expect(own.buffer.byteLength).toBe(3)
    }
  })
})
