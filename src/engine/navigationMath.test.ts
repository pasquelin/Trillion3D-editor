import { describe, expect, it } from 'vitest'
import { SCHEME_OF, schemeFor, DEFAULT_CUSTOM } from '@shared/domain/navigationPreset'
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
  PIVOT_AHEAD,
  pivotFor,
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
  it('leaves the bare left button to the selection under every preset', () => {
    for (const scheme of Object.values(SCHEME_OF)) expect(gestureOf(press(0), scheme)).toBeNull()
  })

  it('orbits on Alt and the left button, dollies on Alt and the right one, in the Unreal scheme', () => {
    expect(gestureOf(press(0, { alt: true }), SCHEME_OF.unreal)).toBe('orbit')
    expect(gestureOf(press(2, { alt: true }), SCHEME_OF.unreal)).toBe('dolly')
    expect(gestureOf(press(1), SCHEME_OF.unreal)).toBe('pan')
    // The bare right button flies, which is not a gesture of this table.
    expect(gestureOf(press(2), SCHEME_OF.unreal)).toBeNull()
  })

  it('reads Blender’s ⌃middle as a dolly before the middle orbit it extends', () => {
    expect(gestureOf(press(1), SCHEME_OF.blender)).toBe('orbit')
    expect(gestureOf(press(1, { shift: true }), SCHEME_OF.blender)).toBe('pan')
    expect(gestureOf(press(1, { ctrl: true }), SCHEME_OF.blender)).toBe('dolly')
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
