import { describe, expect, it } from 'vitest'
import { heldAxesOf, withAxisLock, withoutLockedAxes, type AxisLock } from './axisLocks'
import { IDENTITY } from './factory'

/** Ported from AI Desktop Studio's `commands.test.ts` › « an axis held still ». */
describe('an axis held still', () => {
  const held: AxisLock[] = [{ actorId: 'a', channel: 'position', axis: 'y' }]

  it('keeps its value while its neighbours take the move', () => {
    const after = withoutLockedAxes(held, 'a', IDENTITY, { ...IDENTITY, position: [1, 9, 3] })

    expect(after.position).toEqual([1, 0, 3])
  })

  it('holds one channel without holding the others', () => {
    const after = withoutLockedAxes(held, 'a', IDENTITY, {
      position: [0, 9, 0],
      rotation: [0, 2, 0],
      scale: [4, 4, 4],
    })

    expect(after.rotation[1]).toBe(2)
    expect(after.scale[1]).toBe(4)
  })

  it('holds the actor it names and no other', () => {
    const after = withoutLockedAxes(held, 'b', IDENTITY, { ...IDENTITY, position: [0, 9, 0] })

    expect(after.position[1]).toBe(9)
  })
})

describe('the padlocks of an actor', () => {
  it('are put in once and taken out again', () => {
    const lock: AxisLock = { actorId: 'a', channel: 'scale', axis: 'x' }
    const twice = withAxisLock(withAxisLock([], lock, true), lock, true)

    expect(heldAxesOf(twice, 'a', 'scale')).toEqual(['x'])
    expect(withAxisLock(twice, lock, false)).toEqual([])
  })
})
