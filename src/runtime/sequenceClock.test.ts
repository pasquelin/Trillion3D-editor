import { describe, expect, it } from 'vitest'
import { createSequenceClock, runningTime } from './sequenceClock'

describe('a sequence’s clock', () => {
  it('goes on from where the head stood when the sound starts running, and when it stops', () => {
    let sound: number | null = null
    let page = 0
    const clock = createSequenceClock(
      () => sound,
      () => page,
    )

    clock.start(0)
    page = 500
    expect(clock.now()).toBe(500_000)

    sound = 100
    page = 600
    expect(clock.now()).toBe(600_000)

    // The sound's clock rules while it runs, whatever the page's says.
    sound = 100.5
    page = 700
    expect(clock.now()).toBe(1_100_000)

    sound = null
    page = 800
    expect(clock.now()).toBe(1_200_000)
  })
})

describe('a sound output’s time', () => {
  it('reads only while the output runs', () => {
    expect(runningTime({ state: 'running', currentTime: 3 })).toBe(3)
    expect(runningTime({ state: 'suspended', currentTime: 3 })).toBeNull()
    expect(runningTime(null)).toBeNull()
  })
})
