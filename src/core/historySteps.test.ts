import { afterEach, describe, expect, it } from 'vitest'
import {
  composed,
  discardLast,
  emptyHistory,
  markOf,
  run,
  redo,
  runCoalescing,
  undo,
  type Command,
  type History,
} from './history'
import { cleared, jumpTo, reached } from './historySteps'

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

/** Whether the steps made by `fragile` fail while it is up: their pixels gone, say. */
const failing = { apply: false, revert: false }

/**
 * `add(n)` that cannot be done while `failing.apply` is up, nor undone while `failing.revert` is,
 * the state then left as it was; `told` hears every move it makes.
 */
function fragile(n: number, told: string[] = []): Command<number> {
  let failed = false
  return {
    ...add(n),
    apply: state => (told.push(`apply ${n}`), (failed = failing.apply), failed ? state : state + n),
    revert: state => (
      told.push(`revert ${n}`),
      (failed = failing.revert),
      failed ? state : state - n
    ),
    failed: () => failed,
    discard: () => void told.push(`discard ${n}`),
    canRevert: () => !failing.revert,
  }
}

/** The steps run one after the other from 0. */
function ran(...steps: Command<number>[]): [number, History<number>] {
  let state = 0
  let history = emptyHistory<number>()
  for (const step of steps) [state, history] = run(state, history, step)
  return [state, history]
}

afterEach(() => {
  failing.apply = false
  failing.revert = false
})

describe('a step that cannot be done', () => {
  it('is never pushed, the history and the state as they were', () => {
    const [state, history] = ran(add(1))
    failing.apply = true

    expect(run(state, history, fragile(8))).toEqual([state, history])
  })

  // Stopped short, a jump read as done: the list emptied, nothing said.
  it('says whether a jump got to the step asked', () => {
    const [state, history] = ran(add(1), fragile(2), add(4))

    expect(reached(history, jumpTo(state, history, 1)[1], 1)).toBe(true)
    failing.revert = true
    expect(reached(history, jumpTo(state, history, 1)[1], 1)).toBe(false)
    expect(reached(history, jumpTo(state, history, 0)[1], 0)).toBe(false)
  })

  // Made on the state it no longer gives, a step after it would land on the wrong one.
  it('leaves at a redo with every step recorded after it, and stops a jump there', () => {
    const [state, history] = ran(add(1), fragile(2), add(4))
    const [back, behind] = jumpTo(state, history, 1)
    failing.apply = true

    const [at, steps] = jumpTo(back, behind, 3)

    expect(at).toBe(1)
    expect(steps.past.map(step => step.id)).toEqual(['add:1'])
    expect(steps.future).toEqual([])
  })
})

describe('a step that cannot be undone', () => {
  // Undone over pixels it no longer has, the older steps would come back on the wrong picture;
  // and once the past is gone, the loop the other way redid what the jump had just undone.
  it('stays done, leaves with every step under it, and stops a jump back short of its target', () => {
    const stuck = fragile(2)
    const [state, history] = ran(add(1), stuck, add(4), add(8))
    failing.revert = true

    const [at, steps] = jumpTo(state, history, 1)

    expect(at).toBe(3)
    expect(steps.past).toEqual([])
    expect(steps.dropped).toBe(stuck)
    expect(markOf(steps)).toBe(stuck)
    expect(steps.future.map(step => step.id)).toEqual(['add:4', 'add:8'])
  })

  // Thrown away as a step that changed nothing, it would read as undone while it stands.
  it('stays done when the step a gesture discards cannot be undone', () => {
    const stuck = fragile(2)
    const [state, history] = ran(add(1), stuck)
    failing.revert = true

    const [at, steps] = discardLast(state, history)

    expect(at).toBe(3)
    expect(markOf(steps)).toBe(stuck)
  })
})

describe('several steps as one', () => {
  // A part not done makes the whole not done: what the others did is undone, and what they hold
  // for an entry that will never stand let go.
  it('undoes and lets go of the parts done before one that fails', () => {
    const told: string[] = []
    const last = fragile(4, told)
    const whole = composed('all', [fragile(1, told), fragile(2, told), last])
    const failingLast: Command<number> = { ...last, failed: () => true }
    const failingWhole = composed('all', [fragile(1, told), fragile(2, told), failingLast])

    expect(run(10, emptyHistory<number>(), whole)[0]).toBe(17)
    told.length = 0
    expect(run(10, emptyHistory<number>(), failingWhole)).toEqual([10, emptyHistory<number>()])
    expect(told).toEqual([
      'apply 1',
      'apply 2',
      'apply 4',
      'revert 2',
      'discard 2',
      'revert 1',
      'discard 1',
    ])
  })

  // Asked first, a part that cannot be undone leaves the whole done: never half undone.
  it('undoes no part when one of them cannot be undone, and stays done', () => {
    const told: string[] = []
    const [done, history] = run(
      10,
      emptyHistory<number>(),
      composed('all', [fragile(1, told), add(2)]),
    )
    failing.revert = true
    told.length = 0

    const [at, steps] = undo(done, history)

    expect(at).toBe(13)
    expect(told).toEqual([])
    expect(steps.past).toEqual([])
    expect(steps.future).toEqual([])
  })

  it('is undone whole when every part can be', () => {
    const [done, history] = run(10, emptyHistory<number>(), composed('all', [fragile(1), add(2)]))

    expect(undo(done, history)[0]).toBe(10)
  })

  // What a part has just kept is there: one it cannot undo then is a broken step, not a case a
  // person meets.
  it('throws when a part just done cannot be undone as the step falls through', () => {
    const failingLast: Command<number> = { ...add(4), failed: () => true }
    failing.revert = true

    expect(() =>
      run(10, emptyHistory<number>(), composed('all', [fragile(1), failingLast])),
    ).toThrow('add:1 could not be undone just after it was done')
  })
})

describe('a gesture of several steps', () => {
  // Merged, a step that keeps anything lost it: the entry holds an apply and a revert, no more.
  it('merges while its parts are plain, never once a part keeps anything', () => {
    const plainPart = composed('drag', [add(1), add(2)])
    const keeping = composed('drag', [add(1), { ...add(2), discard: () => undefined }])
    let [state, history] = run(0, emptyHistory<number>(), plainPart)
    ;[state, history] = runCoalescing(state, history, composed('drag', [add(1), add(2)]))
    expect(history.past).toHaveLength(1)

    ;[state, history] = run(0, emptyHistory<number>(), keeping)
    ;[state, history] = runCoalescing(state, history, { ...keeping })
    expect(history.past).toHaveLength(2)
  })
})

describe('a step that moves by a step', () => {
  // A turn, a flip, an invert: merged, the entry undid one of two.
  it('is never merged into the one before it, gesture or not', () => {
    const turn: Command<number> = { ...add(1), id: 'turn', relative: true }
    let [state, history] = run(0, emptyHistory<number>(), turn)

    ;[state, history] = runCoalescing(state, history, { ...turn })

    expect(state).toBe(2)
    expect(history.past).toHaveLength(2)
    expect(composed('both', [add(1), turn]).relative).toBe(true)
  })
})

describe('a step whose undo depends on what it kept', () => {
  // Merged, it undid with the first tick's keep and redid with the last's: the undo after a redo
  // found nothing kept.
  it('is never merged into the one before it, gesture or not', () => {
    const kept: Command<number> = { ...add(1), id: 'field', canRevert: () => true }
    let [state, history] = run(0, emptyHistory<number>(), kept)

    ;[state, history] = runCoalescing(state, history, { ...kept })

    expect(state).toBe(2)
    expect(history.past).toHaveLength(2)
  })
})

describe('the steps of a gesture that may fail', () => {
  /**
   * A step setting `n`, whose undo cannot be done while `stuck.revert` and whose redo cannot while
   * `stuck.apply`: a shape's outline under a linked mask, its copy gone.
   */
  const stuck = { apply: false, revert: false }
  const set = (n: number): Command<number> => {
    let failing = false
    return {
      id: 'drag',
      apply: state => {
        failing = stuck.apply
        return failing ? state : n
      },
      revert: state => {
        failing = stuck.revert
        return failing ? state : 0
      },
      failed: () => failing,
    }
  }
  const drag = () => {
    stuck.apply = false
    stuck.revert = false
    let [state, history] = runCoalescing(0, emptyHistory<number>(), set(1))
    ;[state, history] = runCoalescing(state, history, set(2))
    return { state, history }
  }

  // Kept apart, a drag cost an undo a move.
  it('merge into one entry, the history stopping there when its undo cannot be done', () => {
    const { state, history } = drag()
    expect(history.past).toHaveLength(1)

    stuck.revert = true
    const [undone, after] = undo(state, history)

    expect(undone).toBe(2)
    expect(after).toMatchObject({ past: [], future: [], dropped: history.past[0] })
  })

  // Asked of the first step, which ran no apply since, the redo that failed read as done.
  it('ask the half that ran last whether it could be done', () => {
    const { state, history } = drag()
    const [undone, back] = undo(state, history)
    expect(undone).toBe(0)

    stuck.apply = true
    const [redone, after] = redo(undone, back)

    expect(redone).toBe(0)
    expect(after).toMatchObject({ past: [], future: [] })
  })
})
