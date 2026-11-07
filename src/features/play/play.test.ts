// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { useLevelStore } from '@/stores/level'
import { gameSettled, startPlay, stopPlay, untilSettled } from './play'

/** Whether `untilSettled` has answered by now. */
function waiting(ms: number) {
  const state = { answered: false }
  void untilSettled(ms).then(() => (state.answered = true))
  return state
}

beforeEach(() => {
  vi.useFakeTimers()
  useLevelStore.setState({ level: emptyLevel('Main') })
  startPlay()
})

afterEach(() => {
  stopPlay()
  vi.useRealTimers()
})

describe('waiting for a game to start', () => {
  it('answers once the game is ready', async () => {
    const wait = waiting(1000)
    await vi.advanceTimersByTimeAsync(10)
    expect(wait.answered).toBe(false)
    gameSettled(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(wait.answered).toBe(true)
  })

  it('answers at once for a game that has already failed to start', async () => {
    gameSettled(false)
    const wait = waiting(1000)
    await vi.advanceTimersByTimeAsync(0)
    expect(wait.answered).toBe(true)
  })

  it('answers once play stops, and at the end of its time', async () => {
    const stopped = waiting(1000)
    stopPlay()
    await vi.advanceTimersByTimeAsync(0)
    expect(stopped.answered).toBe(true)

    startPlay()
    const late = waiting(1000)
    await vi.advanceTimersByTimeAsync(999)
    expect(late.answered).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(late.answered).toBe(true)
  })
})
