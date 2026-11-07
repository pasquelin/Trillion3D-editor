import { describe, expect, it } from 'vitest'
import { onceByKey } from './onceByKey'

describe('one read per key', () => {
  it('reads a key once for every ask', async () => {
    let reads = 0
    const files = onceByKey(async (key: string) => {
      reads++
      return key.length
    })

    expect(await Promise.all([files.get('a.json'), files.get('a.json')])).toEqual([6, 6])
    expect(reads).toBe(1)
  })

  it('reads again after a failure, or once told to forget', async () => {
    let reads = 0
    const files = onceByKey(async (key: string) => {
      reads++
      if (reads === 1) throw new Error(`${key} is missing`)
      return reads
    })

    await expect(files.get('a.json')).rejects.toThrow('missing')
    expect(await files.get('a.json')).toBe(2)
    files.forget('a.json')
    expect(await files.get('a.json')).toBe(3)
  })

  it('answers a value it was handed without reading', async () => {
    let reads = 0
    const files = onceByKey(async () => ++reads)
    files.set('a.json', 7)

    expect(await files.get('a.json')).toBe(7)
    expect(reads).toBe(0)
  })
})
