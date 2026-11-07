import { describe, expect, it } from 'vitest'
import { emptyHistory, markOf, run, type Command, type History } from './history'
import { cleared, jumpTo } from './historySteps'

const add = (n: number): Command<number> => ({
  id: `add:${n}`,
  apply: state => state + n,
  revert: state => state - n,
})

/** Three steps run, one of them undone: 1 + 2 applied, 4 waiting to be redone. */
function threeSteps(): [number, History<number>] {
  let state = 0
  let history = emptyHistory<number>()
  for (const n of [1, 2, 4]) [state, history] = run(state, history, add(n))
  return [state, history]
}

describe('the Undo History’s moves', () => {
  it('jumps back and forth to the number of steps asked, in one result', () => {
    const [state, history] = threeSteps()

    const [back, behind] = jumpTo(state, history, 1)
    expect(back).toBe(1)
    expect(behind.future).toHaveLength(2)

    expect(jumpTo(back, behind, 3)[0]).toBe(7)
  })

  it('stays put, the same history, when asked for where it stands or past either end', () => {
    const [state, history] = threeSteps()

    expect(jumpTo(state, history, 3)[1]).toBe(history)
    expect(jumpTo(state, history, 99)[1]).toBe(history)
    expect(jumpTo(state, history, -5)[0]).toBe(0)
  })

  // Discarding the steps must not make a modified document read as saved.
  it('discards every step and keeps the mark it stood on', () => {
    const [, history] = threeSteps()

    const discarded = cleared(history)

    expect(discarded.past).toEqual([])
    expect(discarded.future).toEqual([])
    expect(markOf(discarded)).toBe(markOf(history))
  })
})
