import { describe, expect, it } from 'vitest'
import type { Point } from '../core/geometry'
import type { Subpath } from './canvasState'
import { penDrag, penMark, penPress, type PenEdit, type PenKeys } from './penEdits'
import { cornerAt, hitPath } from './vectorPath'

/** Photoshop's pen, as `penPress` and `penDrag` decide it, press by press. */

const NONE: PenKeys = { shiftKey: false, altKey: false, metaKey: false }
const ALT: PenKeys = { ...NONE, altKey: true }
const META: PenKeys = { ...NONE, metaKey: true }

const corners = (points: [number, number][], closed = false): Subpath => ({
  anchors: points.map(([x, y]) => cornerAt({ x, y })),
  closed,
})

/** A press at `point` on `subpaths`, what lies under it found as the engine finds it. */
function press(subpaths: Subpath[], point: Point, open: number | null, keys = NONE) {
  const pressed = penPress(subpaths, hitPath(subpaths, point, 4), open, point, keys)
  if (!pressed) throw new Error('the press did nothing')
  return pressed
}

/** A drag of the press to `to`, from where it was pressed. */
const drag = (base: Subpath[], edit: PenEdit, from: Point, to: Point, keys = NONE) =>
  penDrag(base, edit, from, to, keys)

describe('drawing with the pen', () => {
  it('starts a subpath with a corner, and goes on laying corners click after click', () => {
    const first = press([], { x: 10, y: 10 }, null)
    expect(first.subpaths).toEqual([{ anchors: [cornerAt({ x: 10, y: 10 })], closed: false }])
    expect(first.open).toBe(0)

    const second = press(first.subpaths, { x: 50, y: 10 }, first.open)
    expect(second.subpaths[0]?.anchors).toHaveLength(2)
    expect(second.open).toBe(0)
    expect(second.edit).toEqual({ kind: 'pull', subpath: 0, index: 1, held: null })
  })

  it('makes a smooth point of a drag, its handles mirrored about it', () => {
    const laid = press([corners([[0, 0]])], { x: 50, y: 0 }, 0)
    const { subpaths } = drag(laid.subpaths, laid.edit, { x: 50, y: 0 }, { x: 70, y: 10 })
    expect(subpaths[0]?.anchors[1]).toEqual({
      x: 50,
      y: 0,
      in: { x: 30, y: -10 },
      out: { x: 70, y: 10 },
      smooth: true,
    })
  })

  it('breaks the handles with ⌥ mid-drag, the one left behind frozen where it was', () => {
    const laid = press([corners([[0, 0]])], { x: 50, y: 0 }, 0)
    const first = drag(laid.subpaths, laid.edit, { x: 50, y: 0 }, { x: 70, y: 10 })
    const then = drag(laid.subpaths, first.edit, { x: 50, y: 0 }, { x: 60, y: 40 }, ALT)
    expect(then.subpaths[0]?.anchors[1]).toMatchObject({
      in: { x: 30, y: -10 },
      out: { x: 60, y: 40 },
      smooth: false,
    })
  })

  it('holds a new anchor to 45° from the last with ⇧', () => {
    const laid = press([corners([[0, 0]])], { x: 50, y: 4 }, 0, { ...NONE, shiftKey: true })
    expect(laid.subpaths[0]?.anchors[1]?.y).toBeCloseTo(0)
  })

  it('closes the subpath on its first anchor, and lets go of it', () => {
    const drawing = [
      corners([
        [0, 0],
        [50, 0],
        [50, 50],
      ]),
    ]
    const closed = press(drawing, { x: 1, y: 1 }, 0)
    expect(closed.subpaths[0]?.closed).toBe(true)
    expect(closed.open).toBeNull()
    expect(closed.edit).toMatchObject({ kind: 'pull', index: 0 })
  })

  it('starts another subpath of the same path once the last is let go', () => {
    const done = [
      corners(
        [
          [0, 0],
          [50, 0],
        ],
        true,
      ),
    ]
    const next = press(done, { x: 100, y: 100 }, null)
    expect(next.subpaths).toHaveLength(2)
    expect(next.open).toBe(1)
  })
})

describe('editing a path with the pen', () => {
  const line = [
    corners([
      [0, 0],
      [100, 0],
      [100, 100],
    ]),
  ]

  it('adds an anchor to a segment it presses, the subpath under way or not let go', () => {
    const added = press(line, { x: 50, y: 1 }, null)
    expect(added.subpaths[0]?.anchors.map(anchor => anchor.x)).toEqual([0, 50, 100, 100])
    expect(added.edit).toEqual({ kind: 'none' })
  })

  it('deletes an anchor it presses', () => {
    const removed = press(line, { x: 100, y: 1 }, null)
    expect(removed.subpaths[0]?.anchors).toHaveLength(2)
  })

  it('goes on drawing from the last anchor of an open subpath', () => {
    const resumed = press(line, { x: 100, y: 99 }, null)
    expect(resumed.subpaths).toBe(line)
    expect(resumed.open).toBe(0)
  })

  it('makes a corner of an anchor with ⌥, a drag then pulling fresh handles', () => {
    const smooth = [
      {
        anchors: [
          cornerAt({ x: 0, y: 0 }),
          { x: 50, y: 0, in: { x: 40, y: 0 }, out: { x: 60, y: 0 }, smooth: true },
        ],
        closed: false,
      },
    ]
    const converted = press(smooth, { x: 50, y: 1 }, null, ALT)
    expect(converted.subpaths[0]?.anchors[1]).toEqual(cornerAt({ x: 50, y: 0 }))
    const pulled = drag(converted.subpaths, converted.edit, { x: 50, y: 0 }, { x: 50, y: 30 })
    expect(pulled.subpaths[0]?.anchors[1]).toMatchObject({ out: { x: 50, y: 30 }, smooth: true })
  })

  it('drags an anchor and its handles with ⌘, and a handle alone with ⌘⌥', () => {
    const smooth = [
      {
        anchors: [{ x: 50, y: 50, in: { x: 40, y: 50 }, out: { x: 60, y: 50 }, smooth: true }],
        closed: false,
      },
    ]
    const taken = press(smooth, { x: 50, y: 50 }, null, META)
    const moved = drag(smooth, taken.edit, { x: 50, y: 50 }, { x: 55, y: 45 })
    expect(moved.subpaths[0]?.anchors[0]).toMatchObject({
      x: 55,
      y: 45,
      in: { x: 45, y: 45 },
      out: { x: 65, y: 45 },
    })

    const handle = press(smooth, { x: 60, y: 50 }, null, { ...META, altKey: true })
    const pulled = drag(smooth, handle.edit, { x: 60, y: 50 }, { x: 60, y: 70 })
    expect(pulled.subpaths[0]?.anchors[0]).toMatchObject({
      in: { x: 40, y: 50 },
      out: { x: 60, y: 70 },
      smooth: false,
    })
  })

  it('lets go of the subpath under way on a ⌘-press of nothing', () => {
    expect(press(line, { x: 300, y: 300 }, 0, META)).toEqual({
      subpaths: line,
      edit: { kind: 'none' },
      open: null,
      selected: [],
    })
  })
})

describe('the anchors the pen selects', () => {
  const line = [
    corners([
      [0, 0],
      [100, 0],
      [100, 100],
    ]),
  ]
  const at = (index: number) => ({ subpath: 0, index })
  const pressed = (point: Point, keys: PenKeys, selected = [at(0)]) => {
    const one = penPress(line, hitPath(line, point, 4), null, point, keys, selected)
    if (!one) throw new Error('the press did nothing')
    return one
  }

  it('selects the anchor it lays, as Photoshop fills the last one', () => {
    expect(press([], { x: 10, y: 10 }, null).selected).toEqual([at(0)])
    expect(press(line, { x: 300, y: 300 }, 0).selected).toEqual([at(3)])
    expect(press(line, { x: 50, y: 1 }, null).selected).toEqual([at(1)])
  })

  it('selects the anchor ⌘ presses alone, ⇧⌘ adding it or taking it out', () => {
    expect(pressed({ x: 100, y: 0 }, META).selected).toEqual([at(1)])
    expect(pressed({ x: 100, y: 0 }, { ...META, shiftKey: true }).selected).toEqual([at(0), at(1)])
    expect(pressed({ x: 0, y: 0 }, { ...META, shiftKey: true }).selected).toEqual([])
  })

  // Taken out of the selection, the pressed anchor is not held: dragging on moved the others.
  it('drags nothing after ⇧⌘ takes the pressed anchor out', () => {
    const taken = pressed({ x: 100, y: 0 }, { ...META, shiftKey: true }, [at(0), at(1)])

    expect(taken.selected).toEqual([at(0)])
    expect(taken.edit).toEqual({ kind: 'none' })
  })

  it('drags every selected anchor with ⌘ on one of them', () => {
    const taken = pressed({ x: 100, y: 0 }, META, [at(0), at(1)])
    expect(taken.selected).toEqual([at(0), at(1)])

    const moved = drag(line, taken.edit, { x: 100, y: 0 }, { x: 110, y: 5 })
    expect(moved.subpaths[0]?.anchors.map(({ x, y }) => [x, y])).toEqual([
      [10, 5],
      [110, 5],
      [100, 100],
    ])
  })
})

describe('what the pen’s cursor says', () => {
  const line = [
    corners([
      [0, 0],
      [100, 0],
      [100, 100],
    ]),
  ]
  const mark = (point: Point, open: number | null, keys = NONE) =>
    penMark(line, hitPath(line, point, 4), open, keys)

  it('says what a press would do, before it does it', () => {
    expect(mark({ x: 300, y: 300 }, null)).toBe('start')
    expect(mark({ x: 50, y: 1 }, null)).toBe('add')
    expect(mark({ x: 100, y: 1 }, null)).toBe('remove')
    expect(mark({ x: 100, y: 99 }, null)).toBe('resume')
    expect(mark({ x: 1, y: 1 }, 0)).toBe('close')
    expect(mark({ x: 50, y: 1 }, 0)).toBeNull()
    expect(mark({ x: 100, y: 1 }, null, ALT)).toBe('convert')
    expect(mark({ x: 300, y: 300 }, null, META)).toBe('direct')
  })
})
