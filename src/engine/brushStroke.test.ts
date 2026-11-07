import { describe, expect, it } from 'vitest'
import { strokeQueue, type XZ } from './brushStroke'

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('a stroke queue', () => {
  it('joins the dabs of the moves made while a batch waits, and keeps a step between batches', async () => {
    const queue = strokeQueue('test')
    const runs: string[] = []
    let release: () => void = () => {}
    const slow = new Promise<void>(resolve => (release = resolve))
    const run = async (dabs: readonly XZ[], share: number) => {
      runs.push(`${dabs.map(([x]) => x).join(',')}@${share}`)
      if (runs.length === 1) await slow
    }
    queue.dabs([[1, 0]], run)
    await settle()
    // The first batch is running: these wait, and join one another.
    queue.dabs([[2, 0]], run)
    queue.dabs([[3, 0]], run)
    queue.dabs([[4, 0]], run, 0.3)
    queue.push(() => void runs.push('end'))
    queue.dabs([[5, 0]], run)
    release()
    await settle()
    await settle()
    expect(runs).toEqual(['1@1', '2,3@1', '4@0.3', 'end', '5@1'])
  })
})
