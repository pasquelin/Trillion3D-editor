import type { AttenuationCurve, AttenuationSettings, NaturalFalloff } from '@/model/sound'
import { conjugate, rotate, TO_DEGREES, type V3 } from '@shared/vec3'

/**
 * How loud a sound is where the listener stands, and how muffled by the air: its attenuation shape
 * and curve, and the air absorption, in metres. Pure: the voices read it each frame.
 */

export type Vec3 = [number, number, number]
export type Turn = { x: number; y: number; z: number; w: number }
/** No turn. */
export const IDENTITY: Turn = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

/** A pose of its own at the origin, unturned: one a reader rewrites in place. */
export const blankPose = (): Pose => ({ position: [0, 0, 0], quaternion: { ...IDENTITY } })
/** Where a sound stands and how it is turned, in the world. */
export type Pose = { position: Vec3; quaternion: Turn }

/** A floor that keeps a distance or a log's argument off 0. */
const SMALL = 1e-4
/** A falloff is never under one centimetre. */
const MIN_FALLOFF = 0.01
export const OPEN_FILTER = 20000
const MIN_FILTER = 20

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** `AttenuationEval`: the share of the volume left `distance` into a falloff of `falloff`. */
export function curveAt(
  curve: AttenuationCurve,
  distance: number,
  falloff: number,
  natural: { dbAtMax: number; mode: NaturalFalloff } = { dbAtMax: -60, mode: 'continues' },
): number {
  const span = Math.max(falloff, MIN_FALLOFF)
  const reach = Math.max(distance, SMALL) / span
  switch (curve) {
    case 'linear':
      return clamp01(1 - distance / span)
    case 'logarithmic':
      return clamp01(0.5 * -Math.log(reach))
    case 'inverse':
      return clamp01(0.02 / reach)
    case 'logReverse':
      return distance > span ? 0 : clamp01(1 + 0.5 * Math.log(Math.max(1 - distance / span, SMALL)))
    case 'naturalSound': {
      const along = distance / span
      if (natural.mode === 'silent' && along >= 1) return 0
      const share = natural.mode === 'continues' ? Math.max(0, along) : clamp01(along)
      return clamp01(10 ** ((share * natural.dbAtMax) / 20))
    }
  }
}

const tupleOf = ({ x, y, z }: V3): Vec3 => [x, y, z]

/** `v` turned by the inverse of `q`: a world offset in the frame of what `q` turns. */
const intoFrame = ([x, y, z]: Vec3, q: Turn): Vec3 => tupleOf(rotate({ x, y, z }, conjugate(q)))

/** `v` turned by `q`: a vector of a frame, in the world's axes. */
export const turned = ([x, y, z]: Vec3, q: Turn): Vec3 => tupleOf(rotate({ x, y, z }, q))

const length = ([x, y, z]: Vec3) => Math.hypot(x, y, z)

/** Metres from the listener to the sound's shape, in the sound's own frame; 0 inside it. */
function shapeDistance(settings: AttenuationSettings, local: Vec3): number {
  switch (settings.shape) {
    case 'sphere':
      return Math.max(length(local) - settings.radius, 0)
    case 'box': {
      const [ex, ey, ez] = settings.extent
      const outside: Vec3 = [
        Math.max(Math.abs(local[0]) - ex, 0),
        Math.max(Math.abs(local[1]) - ey, 0),
        Math.max(Math.abs(local[2]) - ez, 0),
      ]
      return length(outside)
    }
    case 'capsule': {
      const { radius, halfHeight } = settings
      if (halfHeight <= radius) return Math.max(length(local) - radius, 0)
      // The capsule stands along its up, which is the editor's +Y.
      const reach = halfHeight - radius
      const along = Math.min(reach, Math.max(-reach, local[1]))
      return Math.max(length([local[0], local[1] - along, local[2]]) - radius, 0)
    }
    case 'cone':
      return Math.max(length(coneOffsetOf(settings, local)) - settings.radius, 0)
  }
}

/** The listener seen from the cone's apex, `coneOffset` behind the actor along its forward. */
function coneOffsetOf(settings: AttenuationSettings, local: Vec3): Vec3 {
  // The editor's forward is -Z, as its lights and cameras aim: the apex sits on +Z.
  return [local[0], local[1], local[2] - settings.coneOffset]
}

const naturalOf = (settings: AttenuationSettings) => ({
  dbAtMax: settings.dbAtMax,
  mode: settings.falloffMode,
})

/** The volume share the shape and its falloff leave at the listener, 1 when not attenuated. */
export function attenuationGain(
  settings: AttenuationSettings,
  source: Pose,
  listener: Vec3,
): number {
  if (!settings.attenuate) return 1
  const offset: Vec3 = [
    listener[0] - source.position[0],
    listener[1] - source.position[1],
    listener[2] - source.position[2],
  ]
  const local = intoFrame(offset, source.quaternion)
  const distance = shapeDistance(settings, local)
  const { curve, falloffDistance } = settings
  if (settings.shape === 'box' && distance > Math.max(falloffDistance, MIN_FALLOFF)) return 0
  const gain = curveAt(curve, distance, falloffDistance, naturalOf(settings))
  if (settings.shape !== 'cone' || gain <= 0) return gain
  const toListener = coneOffsetOf(settings, local)
  const reach = length(toListener)
  if (reach < SMALL) return gain
  const angle = Math.acos(Math.min(1, Math.max(-1, -toListener[2] / reach))) * TO_DEGREES
  return (
    gain *
    curveAt(curve, angle - settings.coneAngle, settings.coneFalloffAngle, naturalOf(settings))
  )
}

/**
 * The air absorption's cutoff: the distance past the shape's radius, from the minimum to the
 * maximum distance, mapped onto the two frequencies, clamped; open when absorption is off.
 */
export function airCutoff(settings: AttenuationSettings, source: Pose, listener: Vec3): number {
  if (!settings.airAbsorption) return OPEN_FILTER
  const distance = Math.max(
    length([
      listener[0] - source.position[0],
      listener[1] - source.position[1],
      listener[2] - source.position[2],
    ]) - settings.radius,
    0,
  )
  const { lpfDistanceMin: near, lpfDistanceMax: far } = settings
  const share = far > near ? clamp01((distance - near) / (far - near)) : distance >= far ? 1 : 0
  const cutoff =
    settings.lpfFrequencyAtMin + (settings.lpfFrequencyAtMax - settings.lpfFrequencyAtMin) * share
  return Math.min(OPEN_FILTER, Math.max(MIN_FILTER, cutoff))
}

/** Nearer than this (metres), a sound is at the listener: nothing stands between them. */
export const AT_THE_LISTENER = 0.2

/** An occlusion trace stops this far (metres) short of the sound, so the object the sound stands
 *  on does not hide it. */
export const SHORT_OF_SOUND = 0.1

/** Metres between two points. */
export const distanceBetween = (a: Vec3, b: Vec3) => length([a[0] - b[0], a[1] - b[1], a[2] - b[2]])

/** The listener's forward (-Z) and up (+Y), turned by the camera's world rotation. */
export function listenerAxes(quaternion: Turn): { forward: Vec3; up: Vec3 } {
  return { forward: turned([0, 0, -1], quaternion), up: turned([0, 1, 0], quaternion) }
}
