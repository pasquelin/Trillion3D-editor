import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { framedWorld } from '@/testing/world-fixtures'
import { freeAfterFrame } from './afterFrame'

describe("what waits on a world's next drawn frame", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  // One timer per world, set by the first: what came later went at the first one's second, while
  // a shader still compiling kept the frames held and the engine drew it — a black material.
  it('gives what is let go later its own second, however soon the first goes', () => {
    const { world, frame } = framedWorld()
    const first = vi.fn()
    const later = vi.fn()
    freeAfterFrame([{ dispose: first }], world)
    vi.advanceTimersByTime(900)
    freeAfterFrame([{ dispose: later }], world)

    vi.advanceTimersByTime(150)
    expect(first).toHaveBeenCalledOnce()
    expect(later).not.toHaveBeenCalled()
    frame('heldOnAnswer')
    expect(later).not.toHaveBeenCalled()
    vi.advanceTimersByTime(850)
    expect(later).toHaveBeenCalledOnce()
  })

  it('lets all of it go on a drawn frame, once, the timers asking nothing more', () => {
    const { world, frame } = framedWorld()
    const first = vi.fn()
    const later = vi.fn()
    freeAfterFrame([{ dispose: first }], world)
    vi.advanceTimersByTime(500)
    freeAfterFrame([{ dispose: later }], world)

    frame()
    expect(first).toHaveBeenCalledOnce()
    expect(later).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(2000)
    frame()
    expect(first).toHaveBeenCalledOnce()
    expect(later).toHaveBeenCalledOnce()
  })
})
