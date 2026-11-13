import { describe, expect, it } from 'vitest'
import { runEach, sameMembers } from './collections'

describe('two sets with the same members', () => {
  it('are the same whatever order the members came in', () => {
    expect(sameMembers(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true)
  })

  it('differ by one member, or by one more', () => {
    expect(sameMembers(new Set(['a', 'b']), new Set(['a', 'c']))).toBe(false)
    expect(sameMembers(new Set(['a']), new Set(['a', 'b']))).toBe(false)
  })
})

describe('every item run, though one throws', () => {
  it('runs the items after a failure, then throws the first failure', () => {
    const ran: string[] = []
    const run = (item: string) => {
      ran.push(item)
      if (item !== 'b') throw new Error(`${item} refused`)
    }

    expect(() => runEach(['a', 'b', 'c'], run)).toThrow('a refused')
    expect(ran).toEqual(['a', 'b', 'c'])
  })

  it('hands each failure to the one told, with its item, and throws none', () => {
    const failed: string[] = []
    const run = (item: string) => {
      if (item !== 'b') throw new Error(`${item} refused`)
    }

    runEach(['a', 'b', 'c'], run, (error, item) => {
      failed.push(`${item}: ${error instanceof Error ? error.message : ''}`)
    })
    expect(failed).toEqual(['a: a refused', 'c: c refused'])
  })
})
