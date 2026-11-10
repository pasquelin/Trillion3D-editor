import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDragSequencer, type HeldDrag } from './dragSequencer'
import type { Gesture } from './navigationMath'

const LEFT = 0
const RIGHT = 2
/** The `buttons` bits: left 1, right 2. */
const LEFT_DOWN = 1
const BOTH_DOWN = 3

const dragOf = (kind: Gesture, button = LEFT, pointerId = 1): HeldDrag => ({
  kind,
  pointerId,
  button,
  x: 100,
  y: 100,
  moved: false,
})

const pointer = (clientX: number, clientY: number, buttons = LEFT_DOWN, pointerId = 1) => ({
  pointerId,
  button: -1,
  buttons,
  clientX,
  clientY,
})

const up = (button: number, buttons: number, pointerId = 1) => ({
  pointerId,
  button,
  buttons,
  clientX: 0,
  clientY: 0,
})

function sequencer(release: 'namingButton' | 'anyButton' = 'namingButton') {
  const steps: [number, number][] = []
  const settled: HeldDrag[] = []
  const wheelSettled = vi.fn()
  const captured: number[] = []
  const canvas = { setPointerCapture: (id: number) => void captured.push(id) }
  const drags = createDragSequencer({
    canvas,
    release,
    step: (_drag, deltaX, deltaY) => void steps.push([deltaX, deltaY]),
    settled: drag => void settled.push(drag),
    wheelSettled,
  })
  return { drags, steps, settled, wheelSettled, captured, canvas }
}

describe('a press', () => {
  it('holds the drag and captures its pointer', () => {
    const { drags, captured } = sequencer()
    drags.press(dragOf('orbit', LEFT, 7))
    expect(drags.drag?.pointerId).toBe(7)
    expect(captured).toEqual([7])
  })

  it('ends the drag before, settling it when it moved', () => {
    const { drags, settled } = sequencer()
    const first = dragOf('pan')
    drags.press(first)
    drags.move(pointer(110, 100))
    drags.press(dragOf('dolly'))
    expect(settled).toEqual([first])
    expect(drags.drag?.kind).toBe('dolly')
  })

  it('goes on when the pointer is already gone', () => {
    const { drags, canvas } = sequencer()
    canvas.setPointerCapture = () => {
      throw new Error('NotFoundError')
    }
    drags.press(dragOf('orbit'))
    expect(drags.drag?.kind).toBe('orbit')
  })
})

describe('a hold', () => {
  it('drops the drag before unsettled and captures nothing', () => {
    const { drags, settled, captured } = sequencer()
    drags.hold(dragOf('pan'))
    drags.move(pointer(110, 100))
    drags.hold(dragOf('orbit', LEFT, 2))
    expect(settled).toEqual([])
    expect(captured).toEqual([])
    expect(drags.drag?.pointerId).toBe(2)
  })
})

describe('a move', () => {
  it('steps by the pixels travelled since the last move', () => {
    const { drags, steps } = sequencer()
    drags.press(dragOf('orbit'))
    drags.move(pointer(103, 101))
    drags.move(pointer(105, 98))
    expect(steps).toEqual([
      [3, 1],
      [2, -3],
    ])
  })

  it('ignores another pointer and a move that goes nowhere', () => {
    const { drags, steps, settled } = sequencer()
    drags.press(dragOf('pan'))
    drags.move(pointer(150, 150, LEFT_DOWN, 2))
    drags.move(pointer(100, 100))
    drags.end()
    expect(steps).toEqual([])
    expect(settled).toEqual([])
  })

  it("ends the drag once its button's bit is gone, a release swallowed elsewhere", () => {
    const { drags, steps, settled } = sequencer()
    const held = dragOf('orbit', RIGHT)
    drags.press(held)
    drags.move(pointer(110, 100, 2))
    drags.move(pointer(120, 100, LEFT_DOWN))
    expect(drags.drag).toBeNull()
    expect(steps).toEqual([[10, 0]])
    expect(settled).toEqual([held])
  })

  it("lets a walk wait out a click's reach, then step the whole way from the press", () => {
    const { drags, steps } = sequencer()
    drags.press(dragOf('walk'))
    drags.move(pointer(103, 102))
    drags.move(pointer(104, 100))
    expect(steps).toEqual([])
    drags.move(pointer(103, 104))
    expect(steps).toEqual([[3, 4]])
    // Once it walks, the smallest move counts.
    drags.move(pointer(104, 104))
    expect(steps).toEqual([
      [3, 4],
      [1, 0],
    ])
  })

  it('steps any other gesture from the first pixel', () => {
    const { drags, steps } = sequencer()
    drags.press(dragOf('pan'))
    drags.move(pointer(101, 100))
    expect(steps).toEqual([[1, 0]])
  })
})

describe('an end', () => {
  it('settles a drag that moved, and only that one', () => {
    const { drags, settled } = sequencer()
    drags.press(dragOf('orbit'))
    drags.end()
    expect(settled).toEqual([])
    const moved = dragOf('orbit')
    drags.press(moved)
    drags.move(pointer(120, 100))
    drags.end()
    expect(settled).toEqual([moved])
    expect(drags.drag).toBeNull()
  })
})

describe('a release', () => {
  it('under namingButton, leaves the drag on while its own button stays down', () => {
    const { drags } = sequencer('namingButton')
    drags.press(dragOf('dolly', RIGHT))
    drags.release(up(LEFT, 2))
    expect(drags.drag?.kind).toBe('dolly')
    drags.release(up(RIGHT, LEFT_DOWN))
    expect(drags.drag).toBeNull()
  })

  it('under namingButton, ends it once no button is left down', () => {
    const { drags } = sequencer('namingButton')
    drags.press(dragOf('dolly', RIGHT))
    drags.release(up(LEFT, 0))
    expect(drags.drag).toBeNull()
  })

  it('under anyButton, ends it on the first button up', () => {
    const { drags } = sequencer('anyButton')
    drags.press(dragOf('pan', RIGHT))
    drags.release(up(LEFT, BOTH_DOWN))
    expect(drags.drag).toBeNull()
  })

  it("ignores another pointer's release", () => {
    const { drags } = sequencer('anyButton')
    drags.press(dragOf('pan'))
    drags.release(up(LEFT, 0, 2))
    expect(drags.drag?.kind).toBe('pan')
  })
})

describe('the wheel', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('settles a burst of notches once it rests 250 ms', () => {
    const { drags, wheelSettled } = sequencer()
    drags.wheeled()
    expect(drags.wheeling).toBe(true)
    vi.advanceTimersByTime(200)
    drags.wheeled()
    vi.advanceTimersByTime(249)
    expect(wheelSettled).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(wheelSettled).toHaveBeenCalledTimes(1)
    expect(drags.wheeling).toBe(false)
  })

  it('settles nothing once the view is taken down', () => {
    const { drags, wheelSettled } = sequencer()
    drags.wheeled()
    drags.dispose()
    vi.advanceTimersByTime(1000)
    expect(wheelSettled).not.toHaveBeenCalled()
  })
})
