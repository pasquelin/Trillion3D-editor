import { describe, expect, it } from 'vitest'
import type { Actor, Vec3 } from '@/model/level'
import { armOfSeat, beforeTheEyes, pivotHeightOf, seatedEye } from './character'
import { createActor, emptyLevel } from '@/model/factory'
import { worldTransformOf } from '@/model/playerGround'

const close = (actual: Vec3, expected: Vec3) =>
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 6))

describe('the camera through the eyes', () => {
  it('stands where its camera actor sits on the body: before the face, at its height', () => {
    // Seated 30 cm before the eye's axis and at 1.52 m, the engine's eye being at 1.7 m.
    close(seatedEye([2, 1.7, 5], 0, [0.1, 1.52, -0.3], 1.7), [2.1, 1.52, 4.7])
  })

  it('turns with the body’s yaw alone, so it stays before the face whichever way it looks', () => {
    // Facing −X (a quarter turn left), ahead is −X and the right is −Z.
    close(seatedEye([0, 1.7, 0], Math.PI / 2, [0.1, 1.52, -0.3], 1.7), [-0.3, 1.52, -0.1])
  })

  it('hangs from the head a camera before the face, never one standing back on a boom', () => {
    // The template's eyes: 30 cm before the eye's axis, at the eye's height.
    expect(beforeTheEyes([0, 1.52, -0.3], 1.52)).toBe(true)
    // A camera 4 m behind and above: the head's least turn would swing it the boom's length.
    expect(beforeTheEyes([0, 1.6, 4], 1.52)).toBe(false)
  })
})

describe('a camera at the end of a spring arm, in play', () => {
  /** A pawn at the origin: its arm `armAt` up, turned by `turn` (degrees), `length` long, its
   *  camera `camera` off the socket. */
  function seatOf(armAt: Vec3, length: number, camera: Vec3, turn: Vec3 = [0, 0, 0]): Vec3 {
    const arm: Actor = {
      ...createActor('group'),
      kind: 'springArm',
      id: 'arm',
      transform: { position: armAt, rotation: turn, scale: [1, 1, 1] },
      character: { armLength: length },
    }
    const lens: Actor = {
      ...createActor('camera'),
      id: 'cam',
      parentId: 'arm',
      transform: { position: camera, rotation: [0, 0, 0], scale: [1, 1, 1] },
    }
    // The seat is where the camera stands in the pawn's frame, as the rig reads it off the view.
    return worldTransformOf({ ...emptyLevel('Pawn'), actors: [arm, lens] }, lens).position
  }

  it('swings about the arm’s own origin: its height over the feet made the engine’s eye', () => {
    const pivot: Vec3 = [0, 2.6, 0]
    const eye = pivotHeightOf(pivot, false)
    expect(eye).toBe(2.6)
    // 4 m long, its camera 0.3 m aside and 0.5 m further back than its socket: kept at the end.
    const arm = armOfSeat('thirdPerson', seatOf(pivot, 4, [0.3, 0, 0.5]), eye ?? 0)
    expect(arm.armLength).toBeCloseTo(4.5, 6)
    close(arm.armOffset, [0.3, 0, 0])
  })

  it('folds an arm hung off the body’s axis into the end’s offset: the engine pivots on it', () => {
    const pivot: Vec3 = [0.5, 2, -1]
    const arm = armOfSeat(
      'thirdPerson',
      seatOf(pivot, 4, [0, 0, 0]),
      pivotHeightOf(pivot, false) ?? 0,
    )
    expect(arm.armLength).toBeCloseTo(3, 6)
    close(arm.armOffset, [0.5, 0, 0])
  })

  it('holds an arm that does not tilt with the look at the tilt it is turned by', () => {
    // Top down, or `inheritPitch: false`: 1.7 m up, turned 30° down, 8 m long.
    const pivot: Vec3 = [0, 1.7, 0]
    const arm = armOfSeat(
      'topDown',
      seatOf(pivot, 8, [0, 0, 0], [-30, 0, 0]),
      pivotHeightOf(pivot, false) ?? 0,
    )
    expect(arm.armPitch).toBeCloseTo(-Math.PI / 6, 6)
    expect(arm.armLength).toBeCloseTo(8, 6)
    close(arm.armOffset, [0, 0, 0])
  })

  it('keeps the body’s eye for a camera seen through the eyes, or with no spring arm', () => {
    expect(pivotHeightOf([0, 2.6, 0], true)).toBeNull()
    expect(pivotHeightOf(null, false)).toBeNull()
  })
})
