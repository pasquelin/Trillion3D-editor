import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { framedWorld } from '@/testing/world-fixtures'
import { freeAfterFrame, freeWithWorld } from './afterFrame'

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

  // A node destroyed by the second's timer, the page hidden and no frame drawn, was still apart in
  // the engine's last frame: the next one walked it and stopped drawing.
  it('keeps what waits on a frame alone past the second, let go by a frame or the world going', () => {
    const { world, frame } = framedWorld()
    const node = vi.fn()
    const other = vi.fn()
    freeAfterFrame([{ dispose: node }], world, { deadline: false })

    vi.advanceTimersByTime(5000)
    expect(node).not.toHaveBeenCalled()
    frame()
    expect(node).toHaveBeenCalledOnce()

    freeAfterFrame([{ dispose: other }], world, { deadline: false })
    freeWithWorld(world, [])
    expect(other).toHaveBeenCalledOnce()
  })

  // The second's timer let the last batch go and took the frame hook with it: what waited on a
  // frame alone waited for the world's end.
  it('keeps its frame hook for what waits on a frame alone once the second freed the rest', () => {
    for (const nodeFirst of [true, false]) {
      const { world, frame } = framedWorld()
      const node = vi.fn()
      const texture = vi.fn()
      const handOver = [
        () => freeAfterFrame([{ dispose: node }], world, { deadline: false }),
        () => freeAfterFrame([{ dispose: texture }], world),
      ]
      for (const give of nodeFirst ? handOver : handOver.toReversed()) give()

      vi.advanceTimersByTime(1000)
      expect(texture).toHaveBeenCalledOnce()
      expect(node).not.toHaveBeenCalled()
      frame()
      expect(node).toHaveBeenCalledOnce()
    }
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
