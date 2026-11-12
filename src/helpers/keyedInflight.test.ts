import { describe, expect, it, vi } from 'vitest'
import { keyedInflight } from './keyedInflight'

/** A read that settles when `land` or `fail` is called. */
function held() {
  let land = (_value: string) => {}
  let fail = (_error: Error) => {}
  const read = new Promise<string>((resolve, reject) => {
    land = resolve
    fail = reject
  })
  return { read, land, fail }
}

describe('keyedInflight', () => {
  it('shares the read under way, and starts another once it settled', async () => {
    const reads = keyedInflight<string>()
    const first = held()
    const start = vi.fn(() => first.read)

    const one = reads.share('a', start)
    const two = reads.share('a', start)
    expect(two).toBe(one)
    expect(start).toHaveBeenCalledOnce()
    expect(reads.get('a')).toBe(one)

    first.land('x')
    await one
    expect(reads.get('a')).toBeUndefined()
    await reads.share('a', () => Promise.resolve('y'))
  })

  it('lets go of a read that failed or hangs no longer than it lasts', async () => {
    const reads = keyedInflight<string>()
    const failing = held()
    const read = reads.share('a', () => failing.read)
    failing.fail(new Error('no'))
    await expect(read).rejects.toThrow('no')

    expect(reads.get('a')).toBeUndefined()
  })

  it('tells a read released that it stands nowhere, and keeps the next ask apart', async () => {
    const reads = keyedInflight<string>()
    const first = held()
    let current = () => true
    reads.share('a', stands => {
      current = stands
      return first.read
    })
    expect(current()).toBe(true)

    reads.release('a')
    expect(current()).toBe(false)
    const second = held()
    const next = reads.share('a', () => second.read)
    first.land('late')
    await first.read

    // The released read settling does not take the new one's place.
    expect(reads.get('a')).toBe(next)
    second.land('x')
    await next
  })
})
