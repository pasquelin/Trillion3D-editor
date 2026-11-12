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

  it('holds several keys for one task, each counted with the others under way on it', async () => {
    const runs = keyedRuns()
    const first = heldTask()
    const second = heldTask()
    const one = runs.during(['a', 'b'], first.task)
    const two = runs.during('b', second.task)
    expect([runs.has('a'), runs.has('b')]).toEqual([true, true])

    first.land()
    await one
    expect([runs.has('a'), runs.has('b')]).toEqual([false, true])

    second.land()
    await two
    expect(runs.has('b')).toBe(false)
  })

  it('lets a key go when its task fails, and says the failure', async () => {
    const runs = keyedRuns()
    await expect(
      runs.during(['a', 'b'], () => Promise.reject(new Error('disk full'))),
    ).rejects.toThrow('disk full')
    expect([runs.has('a'), runs.has('b')]).toEqual([false, false])
  })

  it('counts the tasks ended without failing, none for a task that failed', async () => {
    const runs = keyedRuns()
    expect(runs.completed('a')).toBe(0)

    await runs.during(['a', 'b'], () => Promise.resolve())
    await expect(runs.during('a', () => Promise.reject(new Error('no')))).rejects.toThrow('no')

    expect([runs.completed('a'), runs.completed('b'), runs.completed('c')]).toEqual([1, 1, 0])
  })
})
