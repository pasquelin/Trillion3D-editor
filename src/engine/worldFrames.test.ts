import { describe, expect, it, vi } from 'vitest'
import { framesDrawn } from './worldFrames'

describe('a world’s frames waited for', () => {
  it('stops waiting on a world that draws no frame', async () => {
    vi.useFakeTimers()
    const waiting = framesDrawn({ onFrame: () => () => undefined, invalidate: () => undefined }, 1)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(waiting).resolves.toBe(false)
    vi.useRealTimers()
  })
})
