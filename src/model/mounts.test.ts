import { describe, expect, it } from 'vitest'
import { patchedActor } from './edits'
import { at, createActor, emptyLevel, IDENTITY, rigCamera } from './factory'
import type { Actor, ActorOf } from './level'
import { hungTransform } from './mounts'
import { worldTransformOf } from './playerGround'
import { quatOf, rotated } from './transforms'

/** To the millimetre: the engine reads a length back to the parameter within a ten-thousandth. */
const close = (actual: readonly number[], expected: readonly number[]) =>
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 3))

/** A rail ten metres along X, through `points`, its mount `share` along it, and its camera. */
function railWithCamera(points: ActorOf<'cameraRail'>['points'], share: number, lock = false) {
  // `as`: the factory's rail, patched with its own fields.
  const rail = patchedActor(createActor('cameraRail'), {
    points,
    mountPosition: share,
    lockOrientation: lock,
    transform: at([10, 0, 0]),
  }) as ActorOf<'cameraRail'>
  const camera = rigCamera(rail)
  return { rail, camera, level: { ...emptyLevel('Rail'), actors: [rail, camera] as Actor[] } }
}

/** A crane ten metres along X, its arm as `arm` says, and its camera. */
function craneWithCamera(arm: Partial<ActorOf<'cameraCrane'>>) {
  // `as`: the factory's crane, patched with its own fields.
  const crane = patchedActor(createActor('cameraCrane'), {
    ...arm,
    transform: at([10, 0, 0]),
  }) as ActorOf<'cameraCrane'>
  const camera = rigCamera(crane)
  const level = { ...emptyLevel('Crane'), actors: [crane, camera] as Actor[] }
  return worldTransformOf(level, camera)
}

describe('what a rig hangs its children on', () => {
  it('hangs what an arm camera holds at its socket, exactly', () => {
    const arm = patchedActor(createActor('armCamera'), {
      character: { armLength: 4, armOffset: [0.5, 0.2, -1] },
    })
    expect(hungTransform(arm, IDENTITY).position).toEqual([0.5, 0.2, 3])
    expect(hungTransform(createActor('group'), IDENTITY)).toBe(IDENTITY)
  })

  it('stands a rail’s camera where its mount is, a share of the rail’s length', () => {
    // Two metres, then six: halfway along is two metres past the middle point.
    const { camera, level } = railWithCamera(
      [
        [0, 0, 0],
        [0, 0, -2],
        [0, 0, -8],
      ],
      0.5,
    )
    close(worldTransformOf(level, camera).position, [10, 1.6, -4])
    const end = railWithCamera(
      [
        [0, 0, 0],
        [0, 0, -2],
        [0, 0, -8],
      ],
      1,
    )
    close(worldTransformOf(end.level, end.camera).position, [10, 1.6, -8])
  })

  it('turns the camera the way the rail runs only while its orientation is locked', () => {
    // A rail running between −Z and +X: locked, the camera's −Z looks along it, turned 45° right.
    const points: ActorOf<'cameraRail'>['points'] = [
      [0, 0, 0],
      [4, 0, -4],
    ]
    const free = railWithCamera(points, 0.25)
    close(worldTransformOf(free.level, free.camera).rotation, [0, 0, 0])
    const locked = railWithCamera(points, 0.25, true)
    const placed = worldTransformOf(locked.level, locked.camera)
    close(placed.position, [11, 1.6, -1])
    close(placed.rotation, [0, -45, 0])
  })

  // The reference's crane: the pivot 0.7 m up, the mount 0.15 m under the arm's end.
  it('stands a crane’s camera under its arm’s end, level and facing ahead while unlocked', () => {
    const rest = craneWithCamera({})
    close(rest.position, [10, 0.55, -5])
    close(rest.rotation, [0, 0, 0])
    // Raised straight up, the arm holds the mount five metres over the pivot, the camera level.
    const raised = craneWithCamera({ armPitch: 90 })
    close(raised.position, [10, 5.7, -0.15])
    close(raised.rotation, [0, 0, 0])
    // Swung a quarter turn to the left, as an actor turns about Y, and shorter.
    const swung = craneWithCamera({ armYaw: 90, armLength: 3 })
    close(swung.position, [7, 0.55, 0])
    close(swung.rotation, [0, 0, 0])
  })

  it('turns the crane’s camera with the arm on each axis its mount is locked on', () => {
    const arm = { armPitch: 30, armYaw: 90 }
    close(craneWithCamera({ ...arm, lockMountPitch: true }).rotation, [30, 0, 0])
    close(craneWithCamera({ ...arm, lockMountYaw: true }).rotation, [0, 90, 0])
    // Both: it looks along the arm, swung left and raised 30°, kept upright.
    const both = craneWithCamera({ ...arm, lockMountPitch: true, lockMountYaw: true })
    close(rotated([0, 0, -1], quatOf(both.rotation)), [-Math.cos(Math.PI / 6), 0.5, 0])
    close(rotated([1, 0, 0], quatOf(both.rotation)), [0, 0, -1])
  })
})
