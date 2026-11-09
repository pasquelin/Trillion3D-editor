import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { whenIdle } from './idle'

describe('work put off until the page is idle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('hands the idle callback its limit, and cancels it', () => {
    const asked = vi.fn<(run: IdleRequestCallback, options?: IdleRequestOptions) => number>(() => 7)
    const cancelled = vi.fn()
    vi.stubGlobal('requestIdleCallback', asked)
    vi.stubGlobal('cancelIdleCallback', cancelled)

    whenIdle(vi.fn(), 500, 500)()

    expect(asked.mock.calls[0]?.[1]).toEqual({ timeout: 500 })
    expect(cancelled).toHaveBeenCalledWith(7)
  })

  // Safari has no idle callback: the work waits `late` instead, past what the page does at first.
  it('waits its limit where the page has no idle callback', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    const run = vi.fn()

    whenIdle(run, 500, 500)
    vi.advanceTimersByTime(499)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)

    expect(run).toHaveBeenCalledTimes(1)
  })

  it('runs nothing once cancelled', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    const run = vi.fn()

    whenIdle(run, 500, 500)()
    vi.advanceTimersByTime(1000)

    expect(run).not.toHaveBeenCalled()
  })
})
