import { lerp } from '@shared/numeric'
import { CAMERA_FOV, LIGHT_COLOR } from '@/model/sequence'
import { ZERO } from '@/runtime/animation/quat'
import { ownChannels } from './draft'
import {
  aimedPose,
  camerawards,
  fading,
  film,
  lensFov,
  lightShare,
  noise,
  shake,
  smooth,
  steady,
  subjectOf,
  swell,
  turnView,
  wave,
  type Recipes,
  type Shot,
} from './moves'
import { flatDirection, forwardOf, lookAt, mix, plus, UP } from './pose'

/** The hard moments of a game: fast, close, shaken, with a beat for the game to answer. */

/** The lens slams shut on the subject and stays. */
const crashZoom = (shot: Shot) => {
  const { draft, camera, start } = shot
  const { focus } = subjectOf(shot)
  const look = lookAt(start.position, focus)
  draft.aim(camera, 0, look)
  draft.key(camera, CAMERA_FOV, 0, [camera.fov])
  draft.key(camera, CAMERA_FOV, 0.3, [camera.fov])
  draft.key(camera, CAMERA_FOV, 0.52, [lensFov(camera.fov * 0.35)])
  draft.key(camera, CAMERA_FOV, draft.end, [lensFov(camera.fov * 0.32)])
}

/** The subject runs away from the camera, which follows at its back, close and rough. */
const chase = (shot: Shot) => {
  const { draft, camera, start } = shot
  const subject = subjectOf(shot)
  const runs = flatDirection(start.position, subject.focus, [0, 0, -1])
  const metres = Math.max(30, subject.radius * 20)
  const place = draft.poseOf(subject.actor).position
  draft.place(subject.actor, 0, place, 'linear')
  draft.place(subject.actor, draft.end, plus(place, runs, metres), 'linear')
  const back = plus(plus(ZERO, runs, -(subject.radius * 3 + 2.5)), UP, subject.radius + 0.4)
  const next = noise(71)
  draft.sweep(0, draft.end, 40, (share, at) => {
    const chased = plus(subject.focus, runs, metres * share)
    const position = plus(plus(chased, back), [next(), next() * 0.6, next()], 0.05)
    draft.pose(camera, at, aimedPose(position, plus(chased, runs, 2)))
  })
}

/** Quiet, then the blast: a beat for the game, the light flaring orange, the camera thrown about. */
const explosionBeat = (shot: Shot) => {
  const { draft, camera } = shot
  const lamp = draft.light()
  const blast = 1
  lightShare(draft, lamp, 0, 1)
  lightShare(draft, lamp, blast - 0.04, 1, 'constant')
  lightShare(draft, lamp, blast, 12)
  lightShare(draft, lamp, blast + 0.35, 4)
  lightShare(draft, lamp, blast + 2.2, 1)
  draft.colour(lamp, LIGHT_COLOR, blast - 0.04, lamp.color, 'constant')
  draft.colour(lamp, LIGHT_COLOR, blast, '#ffb066')
  draft.colour(lamp, LIGHT_COLOR, blast + 2.2, lamp.color)
  draft.key(camera, CAMERA_FOV, blast, [camera.fov])
  draft.key(camera, CAMERA_FOV, blast + 0.1, [lensFov(camera.fov * 1.12)])
  draft.key(camera, CAMERA_FOV, blast + 1, [camera.fov])
  draft.event(blast, 'Explosion')
  shake(draft, camera, blast, draft.end, {
    seed: 72,
    rate: 22,
    metres: 0.2,
    degrees: 5,
    envelope: share => fading(share) ** 2,
  })
}

/** A blow received: the lens snaps in, the frame jolts, it all settles in under a second. */
const impactPunch = (shot: Shot) => {
  const { draft, camera } = shot
  draft.event(0, 'Impact')
  draft.key(camera, CAMERA_FOV, 0, [camera.fov])
  draft.key(camera, CAMERA_FOV, 0.08, [lensFov(camera.fov * 0.85)])
  draft.key(camera, CAMERA_FOV, draft.end, [camera.fov])
  shake(draft, camera, 0, draft.end, {
    seed: 73,
    rate: 25,
    metres: 0.05,
    degrees: 2,
    envelope: fading,
  })
}

/** From the ground before the subject, the lens rises and closes on it. */
const slowReveal = (shot: Shot) => {
  const { draft, camera, start } = shot
  const { focus, radius } = subjectOf(shot)
  const toward = flatDirection(start.position, focus, forwardOf(start.look))
  const ground = plus(plus(focus, UP, -radius), toward, -(radius * 2 + 1))
  const eye = mix(start.position, focus, 0.35)
  const first = lookAt(start.position, ground)
  const last = lookAt(eye, focus)
  draft.sweep(0, draft.end, 14, (share, at) => {
    const eased = smooth(share)
    draft.pose(camera, at, {
      position: mix(start.position, eye, eased),
      look: { yaw: last.yaw, pitch: lerp(first.pitch, last.pitch, eased), roll: 0 },
    })
  })
}

/** Still and calm, then a hard cut to another camera close and low, shaking: they are here. */
const ambushCut = (shot: Shot) => {
  const { draft } = shot
  const { focus, radius } = subjectOf(shot)
  const strike = 3
  const other = draft.camera(1)
  // Beyond the subject, from the first camera: the blow comes from the side not looked at.
  const low = plus(plus(focus, camerawards(shot, focus), -(radius * 2 + 1.2)), UP, -radius * 0.4)
  const next = noise(74)
  draft.sweep(strike, draft.end, 42, (_, at) => {
    draft.pose(other, at, aimedPose(plus(low, [next(), next(), next()], 0.05), focus))
  })
  draft.cut(other, strike)
  draft.event(strike, 'AmbushStarts')
}

/** Pushes on while the frame turns a whole circle about its own view. */
const barrelRoll = (shot: Shot) => {
  const { draft, camera, start, reach } = shot
  const { rz } = ownChannels(camera)
  draft.place(camera, 0, start.position)
  draft.place(camera, draft.end, plus(start.position, forwardOf(start.look), reach * 0.5))
  draft.transform(camera, 0, { rz })
  draft.transform(camera, draft.end, { rz: rz + 360 })
}

/** A shot fired: the view kicks up and slides back down. */
const recoilKick = ({ draft, camera, start }: Shot) => {
  const { look, position } = start
  const back = plus(position, forwardOf(look), -0.05)
  draft.pose(camera, 0, start)
  draft.pose(camera, 0.06, { position: back, look: { ...look, pitch: look.pitch + 3.5 } })
  draft.pose(camera, draft.end, start)
}

/** The body landing: the view sinks at the knees, comes back, and nods. */
const landingThud = ({ draft, camera, start }: Shot) => {
  const { look, position } = start
  const low = plus(position, UP, -0.32)
  const high = plus(position, UP, 0.04)
  draft.pose(camera, 0, start)
  draft.pose(camera, 0.12, { position: low, look: { ...look, pitch: look.pitch - 3 } })
  draft.pose(camera, 0.42, { position: high, look })
  draft.pose(camera, draft.end, start)
}

/** The lens flies open as the speed comes in, trembling, then closes again. */
const speedBoost = (shot: Shot) => {
  const { draft, camera } = shot
  const wide = lensFov(camera.fov * 1.35)
  draft.key(camera, CAMERA_FOV, 0, [camera.fov])
  draft.key(camera, CAMERA_FOV, 0.35, [wide])
  draft.key(camera, CAMERA_FOV, 2.2, [wide])
  draft.key(camera, CAMERA_FOV, draft.end, [camera.fov])
  shake(draft, camera, 0, draft.end, {
    seed: 75,
    rate: 20,
    metres: 0.015,
    degrees: 0.25,
    envelope: swell,
  })
}

/** A scope to the eye: the lens closes hard, then a slow sway while the shooter breathes. */
const sniperZoom = (shot: Shot) => {
  const { draft, camera, start } = shot
  const { look } = start
  draft.key(camera, CAMERA_FOV, 0, [camera.fov])
  draft.key(camera, CAMERA_FOV, 0.5, [lensFov(12)])
  turnView(
    shot,
    share => ({
      ...look,
      yaw: look.yaw + 0.5 * wave(share),
      pitch: look.pitch + 0.3 * wave(share, 2),
    }),
    { steps: 24, ease: steady },
  )
}

export const ACTION_BEATS = {
  crashZoom: film(1.8, crashZoom),
  chase: film(8, chase),
  explosionBeat: film(5, explosionBeat),
  impactPunch: film(0.72, impactPunch),
  slowReveal: film(10, slowReveal),
  ambushCut: film(6, ambushCut),
  barrelRoll: film(3, barrelRoll),
  recoilKick: film(0.48, recoilKick),
  landingThud: film(0.8, landingThud),
  speedBoost: film(3, speedBoost),
  sniperZoom: film(6, sniperZoom),
} satisfies Recipes
