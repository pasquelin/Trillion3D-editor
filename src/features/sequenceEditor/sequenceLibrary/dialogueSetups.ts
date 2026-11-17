import type { Actor, ActorOf, Vec3 } from '@/model/level'
import { distance } from '@/runtime/animation/quat'
import type { Draft, Recipe } from './draft'
import { aimedPose, shotOf, zoom, type Recipes, cue } from './moves'
import { flatDirection, mix, plus, type Pose, UP } from './pose'

/**
 * Coverage of people talking. Every camera stays on one side of the line between them, as a crew
 * does, so that they keep looking at each other across the cuts.
 */

const talk = (seconds: number, fill: (draft: Draft) => void): Recipe =>
  cue(seconds, fill, { template: 'dialogue' })

/** Where a face is: above the middle of what the actor measures. */
const eyeOf = (draft: Draft, actor: Actor): Vec3 =>
  plus(draft.focusOf(actor), UP, draft.radiusOf(actor) * 0.5)

type Staging = {
  a: Vec3
  b: Vec3
  /** On the ground, square to the line: the cameras' side of it. */
  side: Vec3
  /** Metres between them. */
  gap: number
}

function staged(draft: Draft, one: Actor, other: Actor): Staging {
  const a = eyeOf(draft, one)
  const b = eyeOf(draft, other)
  const along = flatDirection(a, b, [1, 0, 0])
  const square: Vec3 = [-along[2], 0, along[0]]
  const [cx, , cz] = draft.poseOf(draft.camera()).position
  const [mx, , mz] = mix(a, b, 0.5)
  const facing = square[0] * (cx - mx) + square[2] * (cz - mz)
  return {
    a,
    b,
    side: facing >= 0 ? square : [-square[0], 0, -square[2]],
    gap: Math.max(1, distance(a, b)),
  }
}

const pairOf = (draft: Draft): Staging => {
  const [partner] = draft.partners(1)
  return staged(draft, draft.subject(), partner ?? draft.subject())
}

/** The face of `target`, seen from the side of `other`: the shot of a shot and reverse shot. */
const crossShot = ({ side, gap }: Staging, target: Vec3, other: Vec3): Pose =>
  aimedPose(plus(mix(target, other, 0.7), side, Math.max(gap * 0.6, 0.9)), target)

/** The face of `target` past the shoulder of `other`: behind them on the line, a little aside. */
const overShoulder = ({ side }: Staging, target: Vec3, other: Vec3): Pose => {
  const behind = plus(other, flatDirection(target, other, [1, 0, 0]), 0.7)
  return aimedPose(plus(plus(behind, side, 0.35), UP, 0.12), target)
}

/** Both of them from the cameras' side, far enough back to hold them. */
const twoShotPose = ({ a, b, side, gap }: Staging): Pose => {
  const middle = mix(a, b, 0.5)
  return aimedPose(plus(plus(middle, side, gap * 1.6 + 1.5), UP, 0.15), middle)
}

/** The camera on its framing the whole time, creeping in by a few percent. */
function holds(draft: Draft, camera: ActorOf<'camera'>, pose: Pose, target: Vec3, creep = 0.05) {
  draft.pose(camera, 0, pose)
  draft.pose(camera, draft.end, aimedPose(mix(pose.position, target, creep), target))
}

/** The cuts in turn, each one lasting what the list says. */
function cutsOf(draft: Draft, list: readonly (readonly [ActorOf<'camera'>, number])[]) {
  let at = 0
  for (const [camera, seconds] of list) {
    draft.cut(camera, at)
    at += seconds
  }
}

const shotAndReverse = (draft: Draft, poses: (set: Staging) => readonly [Pose, Pose]) => {
  const set = pairOf(draft)
  const [one, other] = [draft.camera(0), draft.camera(1)]
  const [first, second] = poses(set)
  holds(draft, one, first, set.a)
  holds(draft, other, second, set.b)
  const rounds = Math.round(draft.end / 3)
  cutsOf(
    draft,
    Array.from({ length: rounds }, (_, turn): [ActorOf<'camera'>, number] => [
      turn % 2 === 0 ? one : other,
      3,
    ]),
  )
}

export const DIALOGUE_SETUPS = {
  twoShot: talk(10, draft => {
    const set = pairOf(draft)
    const camera = draft.camera()
    const pose = twoShotPose(set)
    holds(draft, camera, pose, mix(set.a, set.b, 0.5), 0.08)
    draft.cut(camera, 0)
  }),
  shotReverseShot: talk(12, draft =>
    shotAndReverse(draft, set => [crossShot(set, set.a, set.b), crossShot(set, set.b, set.a)]),
  ),
  overTheShoulder: talk(12, draft =>
    shotAndReverse(draft, set => [
      overShoulder(set, set.a, set.b),
      overShoulder(set, set.b, set.a),
    ]),
  ),
  threeWay: talk(15, draft => {
    const lead = draft.subject()
    const [second, third] = draft.partners(2)
    const people = [lead, second ?? lead, third ?? lead]
    const eyes = people.map(person => eyeOf(draft, person))
    const [ax, ay, az] = eyes[0] ?? [0, 0, 0]
    const [bx, by, bz] = eyes[1] ?? [0, 0, 0]
    const [cx, cy, cz] = eyes[2] ?? [0, 0, 0]
    const centre: Vec3 = [(ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3]
    const cameras = eyes.map((eye, index) => {
      const camera = draft.camera(index)
      // From the middle of the group, each face seen from among the others.
      const from = flatDirection(eye, centre, [0, 0, 1])
      holds(draft, camera, aimedPose(plus(eye, from, 2.2), eye), eye)
      return camera
    })
    const [one, two, three] = cameras
    if (!one || !two || !three) return
    cutsOf(draft, [
      [one, 3],
      [two, 2.5],
      [three, 2.5],
      [one, 2],
      [three, 2.5],
      [two, 2.5],
    ])
  }),
  interview: talk(16, draft => {
    const lead = draft.subject()
    const eye = eyeOf(draft, lead)
    const shot = shotOf(draft, draft.camera(0))
    const radius = draft.radiusOf(lead)
    const away = flatDirection(eye, shot.start.position, [0, 0, 1])
    const aside: Vec3 = [-away[2], 0, away[0]]
    const threeQuarter = plus(plus(eye, away, radius * 2 + 1.8), aside, radius + 0.6)
    const close = plus(plus(eye, aside, -(radius + 0.5)), away, radius + 0.8)
    const other = draft.camera(1)
    holds(draft, shot.camera, aimedPose(threeQuarter, eye), eye)
    holds(draft, other, aimedPose(close, eye), eye)
    cutsOf(draft, [
      [shot.camera, 5],
      [other, 4],
      [shot.camera, 4],
      [other, 3],
    ])
  }),
  monologuePushIn: talk(15, draft => {
    const lead = draft.subject()
    const eye = eyeOf(draft, lead)
    const shot = shotOf(draft, draft.camera())
    const radius = draft.radiusOf(lead)
    const away = flatDirection(eye, shot.start.position, [0, 0, 1])
    const aside: Vec3 = [-away[2], 0, away[0]]
    const far = plus(plus(eye, away, radius * 4 + 2.5), aside, 0.5)
    const near = plus(plus(eye, away, radius * 2 + 0.8), aside, 0.2)
    draft.sweep(0, draft.end, 8, (share, at) => {
      draft.pose(shot.camera, at, aimedPose(mix(far, near, share), eye), 'linear')
    })
    zoom(shot, 0.92)
    draft.cut(shot.camera, 0)
  }),
  walkAndTalk: talk(10, draft => {
    const lead = draft.subject()
    const [partner] = draft.partners(1)
    const set = staged(draft, lead, partner ?? lead)
    const camera = draft.camera()
    const walked = 10
    const middle = mix(set.a, set.b, 0.5)
    // They come towards the camera, which backs away ahead of them at their pace.
    const walkers = partner ? [lead, partner] : [lead]
    for (const actor of walkers) {
      const { position } = draft.poseOf(actor)
      draft.place(actor, 0, position, 'linear')
      draft.place(actor, draft.end, plus(position, set.side, walked), 'linear')
    }
    const ahead = plus(plus(middle, set.side, 3.2), UP, 0.1)
    const look = aimedPose(ahead, middle).look
    draft.pose(camera, 0, { position: ahead, look }, 'linear')
    draft.pose(camera, draft.end, { position: plus(ahead, set.side, walked), look }, 'linear')
    draft.cut(camera, 0)
  }),
  masterAndCloseUps: talk(14, draft => {
    const set = pairOf(draft)
    const [wide, one, other] = [draft.camera(0), draft.camera(1), draft.camera(2)]
    holds(draft, wide, twoShotPose(set), mix(set.a, set.b, 0.5))
    holds(draft, one, crossShot(set, set.a, set.b), set.a)
    holds(draft, other, crossShot(set, set.b, set.a), set.b)
    cutsOf(draft, [
      [wide, 3],
      [one, 3],
      [other, 3],
      [one, 2],
      [other, 1.5],
      [wide, 1.5],
    ])
  }),
  tensionCloseUps: talk(11, draft => {
    const set = pairOf(draft)
    const [one, other] = [draft.camera(0), draft.camera(1)]
    holds(draft, one, crossShot(set, set.a, set.b), set.a, 0.3)
    holds(draft, other, crossShot(set, set.b, set.a), set.b, 0.3)
    const seconds = [3, 2.4, 1.8, 1.4, 1, 0.8, 0.6]
    cutsOf(
      draft,
      seconds.map((length, turn): [ActorOf<'camera'>, number] => [
        turn % 2 === 0 ? one : other,
        length,
      ]),
    )
  }),
} satisfies Recipes
