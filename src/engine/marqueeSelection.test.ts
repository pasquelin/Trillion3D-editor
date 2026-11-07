import { describe, expect, it } from 'vitest'
import {
  bodiesOnScreen,
  boxBetween,
  boxesTouch,
  boxOnScreen,
  extendsSelection,
  idsTouching,
  onScreen,
  wasClick,
  type CameraView,
  type ScreenBody,
  type ScreenBox,
} from './marqueeSelection'

/** Ported from AI Desktop Studio's `marqueeSelection.test.ts`, plus the editor's projection. */

const around = (x: number, y: number, radius: number): ScreenBox => ({
  minX: x - radius,
  minY: y - radius,
  maxX: x + radius,
  maxY: y + radius,
})

/** Three bodies in a row, a unit apart and a fifth of a unit across — three cubes on a floor. */
const CUBES: readonly ScreenBody[] = [
  { id: 'left', box: around(-1, 0, 0.2) },
  { id: 'middle', box: around(0, 0, 0.2) },
  { id: 'right', box: around(1, 0, 0.2) },
]

describe('the box a drag carves out', () => {
  it('is the same whichever way the hand went', () => {
    const down = boxBetween({ x: 1, y: 2 }, { x: 4, y: 8 })

    expect(boxBetween({ x: 4, y: 8 }, { x: 1, y: 2 })).toEqual(down)
    expect(down).toEqual({ minX: 1, minY: 2, maxX: 4, maxY: 8 })
  })
})

describe('what a marquee takes', () => {
  it('takes the three bodies it was dragged across', () => {
    expect(idsTouching(boxBetween({ x: -2, y: -1 }, { x: 2, y: 1 }), CUBES)).toEqual([
      'left',
      'middle',
      'right',
    ])
  })

  it('takes only what it reaches', () => {
    expect(idsTouching(boxBetween({ x: -0.5, y: -1 }, { x: 0.5, y: 1 }), CUBES)).toEqual(['middle'])
  })

  it('takes nothing at all where it crossed nothing, which is how a sweep clears a selection', () => {
    expect(idsTouching(boxBetween({ x: 5, y: 5 }, { x: 6, y: 6 }), CUBES)).toEqual([])
  })

  /** TOUCHING takes: a rectangle that had to swallow a body whole would miss every floor. */
  it('takes a body it only clipped the edge of', () => {
    expect(idsTouching(boxBetween({ x: 0.75, y: -1 }, { x: 0.85, y: 1 }), CUBES)).toEqual(['right'])
  })

  it('holds two boxes apart on either axis', () => {
    const one = around(0, 0, 1)

    expect(boxesTouch(one, around(3, 0, 1))).toBe(false)
    expect(boxesTouch(one, around(0, 3, 1))).toBe(false)
  })
})

describe('a click and a drag', () => {
  it('reads a press that barely moved as a click, and a longer one as a drag', () => {
    expect(wasClick({ x: 10, y: 10 }, { x: 13, y: 12 })).toBe(true)
    expect(wasClick({ x: 10, y: 10 }, { x: 20, y: 10 })).toBe(false)
  })

  it('extends the selection with Shift, ⌘ or Ctrl', () => {
    expect(extendsSelection({ shiftKey: true, metaKey: false, ctrlKey: false })).toBe(true)
    expect(extendsSelection({ shiftKey: false, metaKey: false, ctrlKey: false })).toBe(false)
  })
})

/** A camera at 10 m on +z looking down −z, 90° tall, onto a 200 × 100 canvas. */
const VIEW: CameraView = {
  position: { x: 0, y: 0, z: 10 },
  quaternion: { x: 0, y: 0, z: 0, w: 1 },
  fov: 90,
  near: 0.1,
  width: 200,
  height: 100,
}

describe('where the world lands on the canvas', () => {
  it('puts what the camera looks at in the middle of the canvas', () => {
    expect(onScreen({ x: 0, y: 0, z: 0 }, VIEW)).toEqual({ x: 100, y: 50 })
  })

  it('puts a point above the line of sight higher on the canvas', () => {
    expect(onScreen({ x: 0, y: 5, z: 0 }, VIEW)?.y).toBeCloseTo(25)
  })

  // A side view of the quad layout: a point five metres up lands at the same height near and far.
  it('keeps sizes whatever the depth under an orthographic camera', () => {
    const flat: CameraView = { ...VIEW, orthographic: 20 }

    expect(onScreen({ x: 0, y: 5, z: 0 }, flat)?.y).toBeCloseTo(25)
    expect(onScreen({ x: 0, y: 5, z: -40 }, flat)?.y).toBeCloseTo(25)
  })

  it('places nothing behind the eye', () => {
    expect(onScreen({ x: 0, y: 0, z: 20 }, VIEW)).toBeNull()
    expect(boxOnScreen({ x: -1, y: -1, z: 9 }, { x: 1, y: 1, z: 11 }, VIEW)).toBeNull()
  })

  it('frames a box by its eight corners', () => {
    const box = boxOnScreen({ x: -1, y: -1, z: -1 }, { x: 1, y: 1, z: 1 }, VIEW)

    expect(box?.minX).toBeLessThan(100)
    expect(box?.maxX).toBeGreaterThan(100)
    // The near face, 9 m from the eye, spreads wider than the far one: the rectangle holds it.
    // Half the view is 9 m wide there, times the 2:1 aspect: 1 m is 200 / 36 px.
    expect((box?.maxX ?? 0) - 100).toBeCloseTo(200 / 36, 3)
  })
})

describe('a drag across the level', () => {
  const cube = (id: string, x: number) => ({
    id,
    bounds: { min: { x: x - 0.5, y: -0.5, z: -0.5 }, max: { x: x + 0.5, y: 0.5, z: 0.5 } },
    origin: { x, y: 0, z: 0 },
  })
  const ACTORS = [cube('left', -3), cube('middle', 0), cube('right', 3)]

  it('selects the two actors whose boxes it touches', () => {
    const bodies = bodiesOnScreen(ACTORS, VIEW)
    // From the middle of the canvas to its left edge: the middle cube and the left one.
    const swept = boxBetween({ x: 0, y: 40 }, { x: 100, y: 60 })

    expect(idsTouching(swept, bodies)).toEqual(['left', 'middle'])
  })

  it('reads a light or a group by its origin alone', () => {
    const bodies = bodiesOnScreen([{ id: 'sun', bounds: null, origin: { x: 0, y: 0, z: 0 } }], VIEW)

    expect(bodies).toEqual([{ id: 'sun', box: { minX: 100, minY: 50, maxX: 100, maxY: 50 } }])
  })
})
