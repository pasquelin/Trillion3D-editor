import { clamp, lerp } from '@shared/numeric'
import { TO_DEGREES } from '@shared/vec3'
import type { Vec3 } from '@/model/level'
import { CAMERA_FOV } from '@/model/sequence'
import { distance, ZERO } from '@/runtime/animation/quat'
import { ownChannels } from './draft'
import {
  aimedPath,
  aimedPose,
  camerawards,
  film,
  lensFov,
  orbit,
  slide,
  smooth,
  steady,
  subjectOf,
  turnView,
  TURN_STEP,
  zoom,
  type Ease,
  type Recipes,
  type Shot,
} from './moves'
import { flatDirection, forwardOf, lookAt, mix, plus, rightOf, UP } from './pose'

/** The moves of a camera crew, each measured from where the camera stands and what it films. */

/** Along its view; negative, backwards. The view does not turn. */
const dolly = (share: number) => (shot: Shot) =>
  slide(shot, plus(ZERO, forwardOf(shot.start.look), shot.reach * share))

/** Along its right; negative, to its left. */
const truck = (share: number) => (shot: Shot) =>
  slide(shot, plus(ZERO, rightOf(shot.start.look), shot.reach * share))

const pedestal = (share: number) => (shot: Shot) => slide(shot, plus(ZERO, UP, shot.reach * share))

/** Up or down in the air, the lens staying on the subject. */
const crane = (from: number, to: number) => (shot: Shot) => {
  const { focus } = subjectOf(shot)
  aimedPath(shot, share => plus(shot.start.position, UP, shot.reach * lerp(from, to, share)), focus)
}

const pan =
  (degrees: number, ease: Ease = smooth) =>
  (shot: Shot) => {
    const { look } = shot.start
    turnView(shot, share => ({ ...look, yaw: look.yaw + degrees * share }), {
      steps: Math.ceil(Math.abs(degrees) / TURN_STEP),
      ease,
      interpolation: ease === steady ? 'linear' : undefined,
    })
  }

const tilt = (degrees: number) => (shot: Shot) => {
  const { look } = shot.start
  turnView(shot, share => ({
    ...look,
    pitch: clamp(look.pitch + degrees * share, -85, 85),
  }))
}

/** The camera moves while the lens widens or narrows, the subject keeping its size in the frame. */
const dollyZoom = (ratio: number) => (shot: Shot) => {
  const { draft, camera, start } = shot
  const { focus } = subjectOf(shot)
  const from = Math.max(1, distance(start.position, focus))
  const held = from * Math.tan((camera.fov * Math.PI) / 360)
  const away = camerawards(shot, focus)
  const rise = (start.position[1] - focus[1]) / from
  draft.sweep(0, draft.end, 16, (share, at) => {
    const metres = from * lerp(1, ratio, smooth(share))
    const position = plus(focus, [away[0], rise, away[2]], metres)
    draft.pose(camera, at, aimedPose(position, focus))
    draft.key(camera, CAMERA_FOV, at, [lensFov(Math.atan(held / metres) * 2 * TO_DEGREES)])
  })
}

/** Slow and close: the subject swells in the frame, the lens tightening a little too. */
const pushIn = (shot: Shot) => {
  const { focus } = subjectOf(shot)
  aimedPath(shot, share => mix(shot.start.position, focus, 0.45 * share), focus)
  zoom(shot, 0.9)
}

/** From close on the subject back and up: what stood around it comes into the frame. */
const pullBackReveal = (shot: Shot) => {
  const { focus, radius } = subjectOf(shot)
  const away = camerawards(shot, focus)
  const close = plus(focus, away, radius * 2 + 1)
  const far = plus(plus(shot.start.position, away, shot.reach * 0.5), UP, shot.reach * 0.25)
  aimedPath(shot, share => mix(close, far, share), focus, { steps: 14 })
}

/** Starts high, looking straight down at the subject, and swings down to where the camera stands. */
const topDownDescent = (shot: Shot) => {
  const { draft, camera, start } = shot
  const { focus } = subjectOf(shot)
  const away = camerawards(shot, focus)
  const metres = Math.max(2, distance(start.position, focus))
  const lowest = Math.asin(clamp((start.position[1] - focus[1]) / metres, -1, 1))
  const highest = (88 * Math.PI) / 180
  const { yaw } = lookAt(plus(focus, away), focus)
  draft.sweep(0, draft.end, 18, (share, at) => {
    const eased = smooth(share)
    const up = lerp(highest, lowest, eased)
    const far = metres * lerp(1.8, 1, eased)
    const position = plus(focus, [
      away[0] * Math.cos(up) * far,
      Math.sin(up) * far,
      away[2] * Math.cos(up) * far,
    ])
    // Its azimuth never changes: a look worked out from a point straight above would spin.
    draft.pose(camera, at, { position, look: { yaw, pitch: (-up * 180) / Math.PI, roll: 0 } })
  })
}

/** From high over the subject, looking down, the map turning under it. */
const overheadSpin = (shot: Shot) => {
  const { draft, camera, reach } = shot
  const { focus } = subjectOf(shot)
  draft.place(camera, 0, plus(focus, UP, Math.max(8, reach * 1.5)))
  turnView(shot, share => ({ yaw: 360 * share, pitch: -85, roll: 0 }), {
    steps: 60,
    ease: steady,
    interpolation: 'linear',
  })
}

const riseFromGround = (shot: Shot) => {
  const { focus, radius } = subjectOf(shot)
  const [x, y, z] = shot.start.position
  const low: Vec3 = [x, Math.min(y, focus[1] - radius) + 0.25, z]
  aimedPath(shot, share => mix(low, shot.start.position, share), focus)
}

/** High over the subject and on past it, the ground running under the lens. */
const flyover = (shot: Shot) => {
  const { draft, camera, start, reach } = shot
  const { focus, radius } = subjectOf(shot)
  const ahead = flatDirection(start.position, focus, camerawards(shot, focus))
  const [x, y, z] = start.position
  const span = Math.max(Math.hypot(focus[0] - x, focus[2] - z), reach)
  const past = plus(focus, ahead, span)
  const over = Math.max(y, focus[1]) + Math.max(3, radius * 2, span * 0.5) - y
  const { yaw } = lookAt(start.position, plus(start.position, ahead))
  draft.sweep(0, draft.end, 16, (share, at) => {
    const arc = Math.sin(Math.PI * share)
    const [px, , pz] = mix(start.position, past, share)
    const position: Vec3 = [px, y + over * arc, pz]
    draft.pose(camera, at, { position, look: { yaw, pitch: -15 - 20 * arc, roll: 0 } })
  })
}

/** Straight through the subject, its view fixed on the line. */
const flythrough = (shot: Shot) => {
  const { draft, camera, start, reach } = shot
  const { focus } = subjectOf(shot)
  const ahead = flatDirection(start.position, focus, camerawards(shot, focus))
  const [fx, fy, fz] = focus
  const past = plus([fx, fy, fz], ahead, Math.max(reach, 4))
  const look = lookAt(start.position, past)
  draft.pose(camera, 0, { position: start.position, look })
  draft.pose(camera, draft.end, { position: past, look })
}

/** Beside the subject, across it, keeping it in the middle of the frame. */
const tracking = (share: number) => (shot: Shot) => {
  const { focus } = subjectOf(shot)
  const side = rightOf(shot.start.look)
  const along = shot.reach * share
  aimedPath(shot, eased => plus(shot.start.position, side, lerp(-along, along, eased)), focus)
}

/** The lens leans over, the horizon tipping, and stays there. */
const dutchRoll = ({ draft, camera }: Shot) => {
  const { rz } = ownChannels(camera)
  draft.transform(camera, 0, { rz })
  draft.transform(camera, draft.end, { rz: rz + 18 })
}

/** Holds, tears round a quarter turn, and holds again. */
const whipPan = (shot: Shot) => {
  const { draft, camera, start } = shot
  const { look } = start
  draft.aim(camera, 0, look)
  turnView(shot, share => ({ ...look, yaw: look.yaw + 90 * share }), {
    from: 1,
    until: 1.4,
    steps: 8,
  })
  draft.aim(camera, draft.end, { ...look, yaw: look.yaw + 90 })
}

export const CAMERA_MOVES = {
  dollyIn: film(6, dolly(0.4)),
  dollyInSlow: film(14, dolly(0.3)),
  dollyInFast: film(2, dolly(0.5)),
  dollyOut: film(6, dolly(-0.6)),
  dollyOutSlow: film(14, dolly(-0.5)),
  truckLeft: film(6, truck(-0.4)),
  truckRight: film(6, truck(0.4)),
  pedestalUp: film(6, pedestal(0.3)),
  pedestalDown: film(6, pedestal(-0.25)),
  craneUp: film(8, crane(0, 0.9)),
  craneDown: film(8, crane(0.9, 0)),
  panLeft: film(6, pan(45)),
  panRight: film(6, pan(-45)),
  panorama: film(30, pan(360, steady), { loop: true }),
  tiltUp: film(5, tilt(25)),
  tiltDown: film(5, tilt(-25)),
  orbitFull: film(16, shot => orbit(shot, { degrees: 360 })),
  orbitFast: film(5, shot => orbit(shot, { degrees: 360 })),
  orbitHalf: film(10, shot => orbit(shot, { degrees: 180 })),
  turntable: film(
    24,
    shot => orbit(shot, { degrees: 360, ease: steady, interpolation: 'linear' }),
    { loop: true },
  ),
  arcLeft: film(7, shot => orbit(shot, { degrees: -60 })),
  arcRight: film(7, shot => orbit(shot, { degrees: 60 })),
  spiralUp: film(14, shot => orbit(shot, { degrees: 360, lift: [0, shot.reach * 0.8] })),
  spiralDown: film(14, shot =>
    orbit(shot, { degrees: 360, lift: [shot.reach * 0.8, 0], tighten: 0.75 }),
  ),
  zoomIn: film(5, shot => zoom(shot, 0.5)),
  zoomOut: film(5, shot => zoom(shot, 1.6)),
  dollyZoomIn: film(6, dollyZoom(0.5)),
  dollyZoomOut: film(6, dollyZoom(2.2)),
  dutchRoll: film(5, dutchRoll),
  whipPan: film(2.6, whipPan),
  pushIn: film(10, pushIn),
  pullBackReveal: film(9, pullBackReveal),
  topDownDescent: film(8, topDownDescent),
  overheadSpin: film(24, overheadSpin, { loop: true }),
  riseFromGround: film(8, riseFromGround),
  flyover: film(10, flyover),
  flythrough: film(7, flythrough),
  trackingShot: film(9, tracking(0.5)),
  sliderSlow: film(12, tracking(0.12)),
} satisfies Recipes
