import { describe, expect, it } from 'vitest'
import { gizmoSnap, kindSnap, masterSnap, type SnapState } from './snapping'

const ALL = { surface: true, translate: true, rotate: true, scale: true }
const NONE = { surface: false, translate: false, rotate: false, scale: false }
const STEPS = { translate: 0.5, rotate: 15, scale: 0.1 }

describe('the master snap switch', () => {
  it('gives back, when pressed again, exactly the snaps that were on', () => {
    const on: SnapState = { snapping: true, snaps: { ...NONE, rotate: true } }

    expect(masterSnap(masterSnap(on, false), true)).toEqual(on)
  })

  it('turns all three on when there is nothing to give back', () => {
    expect(masterSnap({ snapping: false, snaps: NONE }, true)).toEqual({
      snapping: true,
      snaps: ALL,
    })
  })
})

describe('one snap’s own switch', () => {
  /** The master being off means nothing snaps: the others must not wake with the one asked for. */
  it('is the only one on when turned on while the master is off', () => {
    expect(kindSnap({ snapping: false, snaps: ALL }, 'translate', true)).toEqual({
      snapping: true,
      snaps: { ...NONE, translate: true },
    })
  })

  it('puts the master out with the last snap it turns off', () => {
    const one: SnapState = { snapping: true, snaps: { ...NONE, scale: true } }

    expect(kindSnap(one, 'scale', false).snapping).toBe(false)
  })
})

describe('what the handles are rounded to', () => {
  it('holds the armed snaps alone, the angle in radians', () => {
    expect(gizmoSnap({ snapping: true, snaps: { ...ALL, scale: false } }, STEPS)).toEqual({
      translate: 0.5,
      rotate: Math.PI / 12,
    })
  })

  it('is nothing at all while the master is off', () => {
    expect(gizmoSnap({ snapping: false, snaps: ALL }, STEPS)).toEqual({})
  })
})
