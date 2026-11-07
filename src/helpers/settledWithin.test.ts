import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { settledWithin } from './settledWithin'

const useValue = create<{ value: number | undefined }>(() => ({ value: undefined }))
const wait = () =>
  settledWithin(
    100,
    listener => useValue.subscribe(listener),
    () => useValue.getState().value,
    () => -1,
  )

beforeEach(() => {
  vi.useFakeTimers()
  useValue.setState({ value: undefined })
})
afterEach(() => vi.useRealTimers())

describe('waiting on a store', () => {
  it('answers at once what is already there', async () => {
    useValue.setState({ value: 0 })

    await expect(wait()).resolves.toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('answers when the store comes to it, and stops listening and timing', async () => {
    const waited = wait()
    useValue.setState({ value: 7 })

    await expect(waited).resolves.toBe(7)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('answers what is late says once the time is up', async () => {
    const waited = wait()
    await vi.advanceTimersByTimeAsync(100)

    await expect(waited).resolves.toBe(-1)
    useValue.setState({ value: 7 })
    await expect(waited).resolves.toBe(-1)
  })

  it('rejects when late throws', async () => {
    const waited = settledWithin<number>(
      100,
      listener => useValue.subscribe(listener),
      () => undefined,
      () => {
        throw new Error('too late')
      },
    )
    const refused = expect(waited).rejects.toThrow('too late')
    await vi.advanceTimersByTimeAsync(100)

    await refused
  })
})
