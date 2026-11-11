import { describe, expect, it } from 'vitest'
import { keyedRuns } from './keyedRuns'

/** A task that settles when `land` is called. */
function heldTask() {
  let land = () => {}
  const landed = new Promise<void>(resolve => (land = resolve))
  return { land, task: () => landed }
}

describe('keyedRuns', () => {
  it('holds a key until the last of its tasks is done', async () => {
    const runs = keyedRuns()
    const first = heldTask()
    const second = heldTask()
    const one = runs.during('a', first.task)
    const two = runs.during('a', second.task)
    expect(runs.has('a')).toBe(true)
    expect(runs.has('b')).toBe(false)

    first.land()
    await one
    expect(runs.has('a')).toBe(true)

    second.land()
    await two
    expect(runs.has('a')).toBe(false)
  })

  it('lets a key go when its task fails, and says the failure', async () => {
    const runs = keyedRuns()
    await expect(runs.during('a', () => Promise.reject(new Error('disk full')))).rejects.toThrow(
      'disk full',
    )
    expect(runs.has('a')).toBe(false)
  })
})
