import { clamp, lerp } from '@shared/numeric'
import { createRandom } from '@shared/random'
import { DEG } from '@shared/vec3'
import type { Actor, ActorOf, Vec3 } from '@/model/level'
import { CAMERA_FOV, LIGHT_INTENSITY, type Interpolation, type TrackKind } from '@/model/sequence'
import { distance, sub } from '@/runtime/animation/quat'
import { focalLengthFor, lensOf } from '@/runtime/lens'
import { createDraft, FRAMING, ownChannels, type Draft, type Recipe, type Setup } from './draft'
import { flatDirection, forwardOf, lookAt, mix, mixLook, plus, type Look, type Pose } from './pose'

/** What the families share: a filmed shot, a light cue, a thing that moves, and their curves. */

export type Recipes = Record<string, Recipe>

/** How a move spends its time: the share of the way at a share of the time. */
export type Ease = (share: number) => number
export const steady: Ease = share => share
export const smooth: Ease = share => share * share * (3 - 2 * share)
export const easeIn: Ease = share => share * share * share
export const easeOut: Ease = share => 1 - (1 - share) ** 3
/** Rises to the top in the middle and comes back: the strength of what passes. */
export const swell: Ease = share => Math.sin(Math.PI * share)
/** Strong at once, dying away. */
export const fading: Ease = share => (1 - share) ** 2

const TAU = Math.PI * 2
/** A wave of `turns` whole periods over a share: it ends where it starts, so a loop has no seam. */
export const wave = (share: number, turns = 1): number => Math.sin(TAU * turns * share)

/** The camera's lens: the schema's bounds. */
const FOV = { min: 10, max: 150 }
const lensFov = (fov: number): number => clamp(fov, FOV.min, FOV.max)

/** A cine camera's focal length, the field of the engine's that keys its zoom. */
const FOCAL_LENGTH: TrackKind = {
  property: 'field',
  target: 'camera',
  field: 'focalLength',
  type: 'number',
}

/** Whether `camera`'s lens names its focal length, which its field then follows from. */
const ruledByLens = (camera: ActorOf<'camera'>): boolean =>
  typeof camera.cine?.focalLength === 'number'

/**
 * The track that keys a camera's lens: a cine camera's focal length where its lens names one —
 * its fov plays no part —, as the reference's Current Focal Length; any other camera's field of
 * view.
 */
export const lensTrackOf = (camera: ActorOf<'camera'>): TrackKind =>
  ruledByLens(camera) ? FOCAL_LENGTH : CAMERA_FOV

/**
 * The camera's lens keyed at `at` to draw a field of `fov` degrees, top to bottom: a cine camera's
 * focal length that gives it, the engine's (`focalLengthFor`), any other's field — each held to
 * its bounds.
 */
export function keyLens(
  draft: Draft,
  camera: ActorOf<'camera'>,
  at: number,
  fov: number,
  interpolation?: Interpolation,
) {
  const value = ruledByLens(camera) ? focalLengthFor(camera, fov) : lensFov(fov)
  draft.key(camera, lensTrackOf(camera), at, [value], interpolation)
}

/** Degrees between two keys of a turn: fine enough that a curve between them stays on the circle. */
export const TURN_STEP = 4

/** The cameras in front of what they film stay at least this far, in metres. */
const CLOSEST = 2

/** One frame at the rate a preset is written at, in seconds. */
const FRAME = 0.04

export type Shot = {
  draft: Draft
  camera: ActorOf<'camera'>
  /** Where it stands in the world before the sequence moves it. */
  start: Pose
  /** Metres to what it films: how far a move goes scales with it, so it reads in any scene. */
  reach: number
}

export function shotOf(draft: Draft, camera: ActorOf<'camera'>): Shot {
  const start = draft.poseOf(camera)
  const focus = draft.subjectFocus()
  return {
    draft,
    camera,
    start,
    reach: focus ? Math.max(CLOSEST, distance(start.position, focus)) : FRAMING,
  }
}

/** A shot filmed through the main camera from the first frame to the last. */
export const film =
  (seconds: number, shoot: (shot: Shot) => void, setup: Partial<Setup> = {}): Recipe =>
  scene => {
    const draft = createDraft(scene, { template: 'cinematic', seconds, ...setup })
    const camera = draft.camera()
    draft.cut(camera, 0)
    shoot(shotOf(draft, camera))
    return draft.made()
  }

/** A cue with no camera of its own: it plays under whatever the game looks through. */
export const cue =
  (seconds: number, fill: (draft: Draft) => void, setup: Partial<Setup> = {}): Recipe =>
  scene => {
    const draft = createDraft(scene, { template: 'gameplay', seconds, ...setup })
    fill(draft)
    return draft.made()
  }

/** What the shot aims at: its subject, brought as a stand-in when the scene has none. */
export const subjectOf = ({ draft }: Shot): { actor: Actor; focus: Vec3; radius: number } => {
  const actor = draft.subject()
  return { actor, focus: draft.focusOf(actor), radius: draft.radiusOf(actor) }
}

/** What a wide shot takes in: the subject when there is one, else what lies ahead of the camera. */
export const sceneFocus = ({ draft, start, reach }: Shot): Vec3 =>
  draft.subjectFocus() ?? plus(start.position, forwardOf(start.look), reach)

/** Flat, the way from a point to the camera's first place: the side a shot works from. */
export const camerawards = ({ start }: Shot, point: Vec3): Vec3 =>
  flatDirection(point, start.position, flatDirection([0, 0, 0], forwardOf(start.look), [0, 0, 1]))

/** The camera slides by `by`, its view unchanged. */
export function slide({ draft, camera, start }: Shot, by: Vec3, from = 0, until = draft.end) {
  draft.place(camera, from, start.position)
  draft.place(camera, until, plus(start.position, by))
}

type Path = {
  from?: number
  until?: number
  steps?: number
  ease?: Ease
  interpolation?: Interpolation
}

/** A path's keys, each given its eased share and its time. */
function alongPath(
  { draft }: Shot,
  { from = 0, until = draft.end, steps = 12, ease = smooth }: Path,
  visit: (eased: number, at: number) => void,
) {
  draft.sweep(from, until, steps, (share, at) => visit(ease(share), at))
}

/** The camera along a path, aimed at a point at each key. */
export function aimedPath(
  shot: Shot,
  place: (share: number) => Vec3,
  target: Vec3,
  path: Path = {},
) {
  alongPath(shot, path, (eased, at) =>
    shot.draft.pose(shot.camera, at, aimedPose(place(eased), target), path.interpolation),
  )
}

/** From one pose to another: the position in a line, the look round the short side. */
export function glide(shot: Shot, one: Pose, other: Pose, path: Path = {}) {
  alongPath(shot, path, (eased, at) =>
    shot.draft.pose(
      shot.camera,
      at,
      {
        position: mix(one.position, other.position, eased),
        look: mixLook(one.look, other.look, eased),
      },
      path.interpolation,
    ),
  )
}

/** The camera's view turned where it stands, kept upright between the keys. */
export function turnView(shot: Shot, look: (share: number) => Look, path: Path = {}) {
  alongPath(shot, path, (eased, at) =>
    shot.draft.aim(shot.camera, at, look(eased), path.interpolation),
  )
}

type Orbit = Path & {
  /** Positive: the camera goes to its right. */
  degrees: number
  /** Metres from the focus, on the ground; its own distance when absent. */
  radius?: number
  /** Metres above the focus; its own height when absent. */
  height?: number
  /** Metres added to its height at the start and at the end. */
  lift?: [number, number]
  /** Its distance at the end, as a share of the one it starts at. */
  tighten?: number
}

/**
 * The camera round the subject, aimed at it. Keyed every few degrees, in unwrapped angles: an arc
 * cannot be two keys, and a key's angles picked alone would spin back the long way.
 */
export function orbit(shot: Shot, options: Orbit, focus: Vec3 = subjectOf(shot).focus) {
  const { draft, camera, start } = shot
  const { degrees, lift = [0, 0], tighten = 1 } = options
  const { from = 0, until = draft.end, ease = smooth, interpolation } = options
  const [dx, dy, dz] = sub(start.position, focus)
  const around = options.radius ?? Math.max(Math.hypot(dx, dz), CLOSEST)
  const height = options.height ?? dy
  const bearing = options.radius === undefined ? Math.atan2(dx, dz) : bearingFrom(shot, focus)
  const steps = Math.max(2, Math.ceil(Math.abs(degrees) / TURN_STEP))
  draft.sweep(from, until, steps, (share, at) => {
    const eased = ease(share)
    const angle = bearing + (eased * degrees * Math.PI) / 180
    const radius = around * lerp(1, tighten, eased)
    const up = height + lerp(lift[0], lift[1], eased)
    const position: Vec3 = plus(focus, [Math.sin(angle) * radius, up, Math.cos(angle) * radius])
    draft.pose(camera, at, aimedPose(position, focus), interpolation)
  })
}

const bearingFrom = (shot: Shot, focus: Vec3): number => {
  const [x, , z] = camerawards(shot, focus)
  return Math.atan2(x, z)
}

/** A point at a bearing from the camera's side of `focus`, `away` metres off, `up` above. */
export function around(shot: Shot, focus: Vec3, degrees: number, away: number, up: number): Vec3 {
  const angle = bearingFrom(shot, focus) + degrees * DEG
  return plus(focus, [Math.sin(angle) * away, up, Math.cos(angle) * away])
}

export const aimedPose = (position: Vec3, target: Vec3): Pose => ({
  position,
  look: lookAt(position, target),
})

/** One camera cut per take: its last key holds until the next take's first, which is the cut. */
export type Take = { seconds: number; from: Pose; to: Pose; event?: string }

export function takes({ draft, camera }: Shot, list: readonly Take[]) {
  let at = 0
  for (const take of list) {
    draft.cut(camera, at)
    draft.pose(camera, at, take.from)
    draft.pose(camera, at + take.seconds - FRAME, take.to, 'constant')
    if (take.event) draft.event(at, take.event)
    at += take.seconds
  }
}

export type Tremor = {
  /** Keeps a preset the same each time it is made. */
  seed: number
  /** Keys per second: how nervous it is. */
  rate: number
  metres: number
  degrees: number
  /** Degrees of lean; `degrees` when absent. */
  roll?: number
  /** Its strength over its time; even when absent. */
  envelope?: Ease
}

/** Numbers from -1 to 1, the same ones each time for one seed. */
export function noise(seed: number): () => number {
  const random = createRandom(seed)
  return () => random.next() * 2 - 1
}

/** The actor shaken round where it stands, at rest at both ends so a loop has no seam. */
export function shake(draft: Draft, actor: Actor, from: number, until: number, tremor: Tremor) {
  const next = noise(tremor.seed)
  const own = ownChannels(actor)
  const { rate, metres, degrees, roll = degrees, envelope } = tremor
  const steps = Math.max(2, Math.round((until - from) * rate))
  draft.sweep(from, until, steps, (share, at) => {
    const strength = share === 0 || share === 1 ? 0 : (envelope?.(share) ?? 1)
    draft.transform(actor, at, {
      px: own.px + next() * metres * strength,
      py: own.py + next() * metres * strength,
      pz: own.pz + next() * metres * strength,
      rx: own.rx + next() * degrees * strength,
      ry: own.ry + next() * degrees * strength,
      rz: own.rz + next() * roll * strength,
    })
  })
}

/** The lens over the shot's span, as a share of the field it draws. */
export function zoom(
  { draft, camera }: Shot,
  share: number,
  from = 0,
  until = draft.end,
  interpolation?: Interpolation,
) {
  const { fov } = lensOf(camera)
  keyLens(draft, camera, from, fov, interpolation)
  keyLens(draft, camera, until, fov * share, interpolation)
}

/** The light's intensity keyed as a share of what the scene gives it. */
export function lightShare(
  draft: Draft,
  light: ActorOf<'light'>,
  at: number,
  share: number,
  interpolation?: Interpolation,
) {
  draft.key(light, LIGHT_INTENSITY, at, [light.intensity * share], interpolation)
}
