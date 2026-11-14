import { describe, expect, it } from 'vitest'
import { patchedActor } from './edits'
import { at, createActor, emptyLevel, IDENTITY, railCamera } from './factory'
import type { Actor, ActorOf } from './level'
import { hungTransform } from './mounts'
import { worldTransformOf } from './playerGround'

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
  const camera = railCamera(rail)
  return { rail, camera, level: { ...emptyLevel('Rail'), actors: [rail, camera] as Actor[] } }
}

describe('what a rig hangs its children on', () => {
  it('hangs what a spring arm holds at its socket, exactly', () => {
    const arm = patchedActor(createActor('springArm'), {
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
})
