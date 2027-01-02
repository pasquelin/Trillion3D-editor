import { describe, expect, it } from 'vitest'
import {
  CUSTOM_LEFT_DRAGS,
  DEFAULT_CUSTOM,
  SCHEME_OF,
  schemeFor,
} from '@shared/domain/navigationPreset'
import { distance, normalize, rotate, sub, type V3 } from '@shared/vec3'
import {
  DOLLY_FLOOR,
  dollyTo,
  flightStep,
  gazeOf,
  gazeTargetOf,
  gestureOf,
  groundDistance,
  lookRotation,
  orbitAround,
  panBy,
  pictureAspect,
  PIVOT_AHEAD,
  pivotFor,
  walkBy,
} from './navigationMath'

const close = (a: V3, b: V3) => expect(distance(a, b)).toBeLessThan(1e-9)
const press = (button: number, held: { alt?: boolean; shift?: boolean; ctrl?: boolean } = {}) => ({
  button,
  altKey: held.alt ?? false,
  shiftKey: held.shift ?? false,
  ctrlKey: held.ctrl ?? false,
  buttons: 0,
})

describe('reading a gesture off a press', () => {
  it('walks on the bare left button by default and in the walk-and-fly scheme, the rectangle on Ctrl+Alt', () => {
    for (const scheme of [SCHEME_OF.studio, SCHEME_OF.walkFly]) {
      expect(gestureOf(press(0), scheme)).toBe('walk')
      expect(gestureOf(press(0, { ctrl: true }), scheme)).toBe('walk')
      expect(gestureOf(press(0, { ctrl: true, alt: true }), scheme)).toBe('marquee')
      // Shift adds to the selection: the rectangle still answers.
      expect(gestureOf(press(0, { ctrl: true, alt: true, shift: true }), scheme)).toBe('marquee')
      expect(gestureOf(press(0, { alt: true }), scheme)).toBe('orbit')
    }
  })

  it('draws the rectangle on the walk’s chord in a flat view', () => {
    expect(gestureOf(press(0), SCHEME_OF.studio, true)).toBe('marquee')
    expect(gestureOf(press(0, { alt: true }), SCHEME_OF.studio, true)).toBe('orbit')
  })

  it('leaves the bare left button to the rectangle under the three schemes that do not walk', () => {
    for (const scheme of [SCHEME_OF.selectFly, SCHEME_OF.middleOrbit, SCHEME_OF.keyFly]) {
      expect(gestureOf(press(0), scheme)).toBe('marquee')
      expect(gestureOf(press(0, { shift: true }), scheme)).toBe('marquee')
    }
    expect(gestureOf(press(0, { alt: true }), SCHEME_OF.selectFly)).toBe('orbit')
  })

  it('walks or selects on the left drag of one’s own scheme, as chosen', () => {
    const walks = schemeFor('custom', DEFAULT_CUSTOM)
    expect(gestureOf(press(0), walks)).toBe('walk')
    expect(gestureOf(press(0, { ctrl: true, alt: true }), walks)).toBe('marquee')
    const selects = schemeFor('custom', { ...DEFAULT_CUSTOM, leftDrag: 'select' })
    expect(gestureOf(press(0), selects)).toBe('marquee')
    expect(gestureOf(press(0, { alt: true }), selects)).toBe('orbit')
    // Nothing else on Alt+left: the rectangle takes it too, as any left press nothing claims.
    const middle = schemeFor('custom', { ...DEFAULT_CUSTOM, orbit: 'middle', leftDrag: 'select' })
    expect(gestureOf(press(0, { alt: true }), middle)).toBe('marquee')
  })

  it('keeps the rectangle within reach when one’s own orbit takes the left button', () => {
    for (const leftDrag of CUSTOM_LEFT_DRAGS) {
      const scheme = schemeFor('custom', { ...DEFAULT_CUSTOM, orbit: 'left', leftDrag })
      expect(gestureOf(press(0), scheme)).toBe('orbit')
      expect(gestureOf(press(0, { ctrl: true, alt: true }), scheme)).toBe('marquee')
    }
  })

  it('orbits on Alt and the left button, dollies on Alt and the right one, in the walk-and-fly scheme', () => {
    expect(gestureOf(press(0, { alt: true }), SCHEME_OF.walkFly)).toBe('orbit')
    expect(gestureOf(press(2, { alt: true }), SCHEME_OF.walkFly)).toBe('dolly')
    expect(gestureOf(press(1), SCHEME_OF.walkFly)).toBe('pan')
    // The bare right button flies, which is not a gesture of this table.
    expect(gestureOf(press(2), SCHEME_OF.walkFly)).toBeNull()
  })

  it('reads the middle-orbit scheme’s ⌃middle as a dolly before the middle orbit it extends', () => {
    expect(gestureOf(press(1), SCHEME_OF.middleOrbit)).toBe('orbit')
    expect(gestureOf(press(1, { shift: true }), SCHEME_OF.middleOrbit)).toBe('pan')
    expect(gestureOf(press(1, { ctrl: true }), SCHEME_OF.middleOrbit)).toBe('dolly')
  })

  it('reads a right button onto a left already held from `buttons`', () => {
    const scheme = schemeFor('custom', { ...DEFAULT_CUSTOM, dolly: 'rightOntoLeft' })
    expect(gestureOf({ ...press(2), buttons: 3 }, scheme)).toBe('dolly')
    expect(gestureOf({ ...press(2), buttons: 2 }, scheme)).toBeNull()
  })
})

describe('moving the camera', () => {
  const position = { x: 0, y: 2, z: 10 }
  const quaternion = lookRotation({ x: 0, y: 0, z: -1 })

  it('aims a camera down its own −z', () => {
    close(gazeOf(quaternion), { x: 0, y: 0, z: -1 })
    close(gazeOf(lookRotation(normalize({ x: 1, y: -1, z: 0 }))), normalize({ x: 1, y: -1, z: 0 }))
    // Straight down keeps a heading rather than a NaN.
    close(gazeOf(lookRotation({ x: 0, y: -1, z: 0 })), { x: 0, y: -1, z: 0 })
  })

  it('orbits as a rigid body: the pivot stays where it was in the view', () => {
    const pivot = { x: 1, y: 0, z: 0 }
    const before = rotate(sub(pivot, position), {
      ...quaternion,
      x: -quaternion.x,
      y: -quaternion.y,
      z: -quaternion.z,
    })
    const moved = orbitAround({ position, quaternion }, pivot, 120, 40, 800)
    const q = moved.quaternion
    const after = rotate(sub(pivot, moved.position), { x: -q.x, y: -q.y, z: -q.z, w: q.w })

    close(before, after)
    expect(distance(moved.position, pivot)).toBeCloseTo(distance(position, pivot), 9)
  })

  it('pans the pivot along, so a grabbed point stays under the pointer', () => {
    const pivot = { x: 0, y: 2, z: 0 }
    const moved = panBy({ position, quaternion }, pivot, 100, 0, 1000, 60)
    close(sub(moved.position, position), sub(moved.pivot, pivot))
    expect(moved.position.x).toBeLessThan(0)
  })

  it('walks forward along the ground when the mouse goes up, whatever the pitch', () => {
    const down = lookRotation(normalize({ x: 0, y: -1, z: -1 }))
    const pivot = { x: 0, y: 0, z: 8 }
    const walked = walkBy({ position, quaternion: down }, pivot, 0, -100, 4)
    expect(walked.pose.position.y).toBeCloseTo(position.y, 9)
    expect(walked.pose.position.z).toBeLessThan(position.z)
    // The view keeps its pitch, and what it looks at comes along.
    close(gazeOf(walked.pose.quaternion), gazeOf(down))
    close(sub(walked.pivot, pivot), sub(walked.pose.position, position))
  })

  it('turns the head to the right on a drag to the right, without moving', () => {
    const walked = walkBy({ position, quaternion }, { x: 0, y: 2, z: 0 }, 100, 0, 4)
    close(walked.pose.position, position)
    expect(gazeOf(walked.pose.quaternion).x).toBeGreaterThan(0)
    // The pivot turns with the head, at the same distance.
    expect(distance(walked.pivot, position)).toBeCloseTo(10, 9)
    expect(walked.pivot.x).toBeGreaterThan(0)
  })

  it('walks the way the top of the screen points when looking straight down', () => {
    const top = lookRotation({ x: 0, y: -1, z: 0 })
    const walked = walkBy({ position, quaternion: top }, { x: 0, y: 0, z: 10 }, 0, -100, 4)
    expect(walked.pose.position.y).toBeCloseTo(position.y, 9)
    expect(distance(walked.pose.position, position)).toBeGreaterThan(0)
  })

  it('keeps a floor on the dolly, so closing in never stalls', () => {
    const aimed = { x: 0, y: 2, z: 9.99 }
    const move = dollyTo(position, { x: 0, y: 0, z: -1 }, aimed, 1)
    expect(position.z - move.position.z).toBeCloseTo(DOLLY_FLOOR, 9)
    expect(move.crossed).toBe(true)
    expect(move.pivot).toBeNull()
  })

  it('flies along the gaze, and only by what is held', () => {
    const step = flightStep(new Set(['forward']), quaternion, 0.5, 4)
    close(step, { x: 0, y: 0, z: -2 })
    close(flightStep(new Set(['boost']), quaternion, 1, 4), { x: 0, y: 0, z: 0 })
  })
})

describe('framing a box', () => {
  it('fits the pane’s or the canvas’s shape, the engine’s square while not laid out', () => {
    expect(pictureAspect({ clientWidth: 1600, clientHeight: 800 })).toBe(2)
    expect(pictureAspect({ clientWidth: 0, clientHeight: 800 })).toBeUndefined()
    // The quad layout's first pane, not the whole canvas.
    const pane = { width: 600, height: 400 }
    expect(pictureAspect({ clientWidth: 1600, clientHeight: 800 }, pane)).toBe(1.5)
  })
})

describe('choosing the pivot', () => {
  const settled = { x: 0, y: 0, z: 0 }

  it('turns around the selection first, then what the pointer meets, then where it settled', () => {
    const selection = () => ({ x: 5, y: 0, z: 0 })
    const underCursor = () => ({ x: 0, y: 0, z: 5 })
    const both = { aroundSelection: true, underCursor: true }

    close(pivotFor({ selection, underCursor, settled }, both), { x: 5, y: 0, z: 0 })
    close(pivotFor({ selection: () => null, underCursor, settled }, both), { x: 0, y: 0, z: 5 })
    close(
      pivotFor({ selection, underCursor, settled }, { aroundSelection: false, underCursor: false }),
      settled,
    )
  })

  it('puts a pivot behind the camera back ahead of it', () => {
    const at = gazeTargetOf({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 3, y: 0, z: 4 })
    close(at, { x: 0, y: 0, z: -PIVOT_AHEAD })
  })

  it('meets the ground only ahead of the eye, never behind it', () => {
    const down = { x: 0, y: -1, z: 0 }
    expect(groundDistance({ origin: { x: 0, y: 4, z: 0 }, direction: down })).toBe(4)
    expect(groundDistance({ origin: { x: 0, y: -4, z: 0 }, direction: down })).toBeNull()
  })
})
