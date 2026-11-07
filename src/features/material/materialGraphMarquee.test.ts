import { describe, expect, it } from 'vitest'
import { COMMENT_TITLE } from './materialGraphLayout'
import { marqueeBodies, marqueeModeOf, marqueePick } from './materialGraphMarquee'

const frame = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

/** Two nodes side by side, and a comment box below them. */
const BODIES = marqueeBodies(
  [
    ['a', frame(0, 0, 100, 50)],
    ['b', frame(200, 0, 100, 50)],
  ],
  [{ id: 'c1', frame: frame(0, 100, 400, 300) }],
)

const keys = (held: { shift?: boolean; meta?: boolean; ctrl?: boolean }) => ({
  shiftKey: held.shift ?? false,
  metaKey: held.meta ?? false,
  ctrlKey: held.ctrl ?? false,
})

describe('what a rectangle dragged over a material graph selects', () => {
  it('takes every node it touches, partly inside or not, in place of the selection', () => {
    expect(marqueePick(frame(50, 10, 100, 10), BODIES, ['b'], 'replace')).toEqual(['a'])
    expect(marqueePick(frame(90, 40, 120, 30), BODIES, [], 'replace')).toEqual(['a', 'b'])
    expect(marqueePick(frame(120, 10, 40, 10), BODIES, ['a'], 'replace')).toEqual([])
  })

  it('adds what it touches under Shift, without taking it twice', () => {
    expect(marqueePick(frame(50, 10, 200, 10), BODIES, ['z', 'a'], 'add')).toEqual(['z', 'a', 'b'])
  })

  it('takes what it touches away under ⌘ or Ctrl', () => {
    expect(marqueePick(frame(50, 10, 10, 10), BODIES, ['a', 'b', 'z'], 'remove')).toEqual([
      'b',
      'z',
    ])
  })

  it('takes a comment box by its title only, so nodes inside one are picked without it', () => {
    expect(marqueePick(frame(10, 200, 50, 50), BODIES, [], 'replace')).toEqual([])
    expect(marqueePick(frame(10, 100 + COMMENT_TITLE / 2, 50, 50), BODIES, [], 'replace')).toEqual([
      'c1',
    ])
  })

  it('reads ⌘ or Ctrl as taking away before Shift as adding, and no key as replacing', () => {
    expect(marqueeModeOf(keys({}))).toBe('replace')
    expect(marqueeModeOf(keys({ shift: true }))).toBe('add')
    expect(marqueeModeOf(keys({ meta: true }))).toBe('remove')
    expect(marqueeModeOf(keys({ ctrl: true }))).toBe('remove')
    expect(marqueeModeOf(keys({ shift: true, meta: true }))).toBe('remove')
  })
})
