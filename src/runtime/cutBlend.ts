import type { Camera, Optic, Quaternion, Vector3 } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { CutBlend } from '@/model/sequence'
import { lerp } from '@shared/numeric'
import { wearFocus } from './cameraFocus'

/**
 * The camera blends of a sequence's cuts, which the engine's camera cut track cannot make: it puts
 * a shot on its view at once (docs/fr/ecarts-moteur.md). From the shots with their eases, the
 * blend under a play's head; and the one camera a view shows while a blend runs, posed between the
 * two it blends — place, turn and lens —, where they stand at each frame.
 */

/** A shot as the cut track plays it, on the outer clock in seconds, with its eases in seconds. */
export type EasedShot = {
  start: number
  end: number
  camera: Camera
  easeIn: number
  easeOut: number
  blend: CutBlend
}

/** What a play's view shows at its head while one of its shots eases. */
export type ShotBlend = {
  /** The shot under the head. */
  shot: Camera
  /** What it blends with: the shot ending as it starts, or null for the camera under the play. */
  other: Camera | null
  /** The shot's share of the view, from 0 (`other` alone) to below 1. */
  weight: number
}

/**
 * How far along each blend is, from how far its time is: the reference's view blend functions —
 * cubic, the ease in and out of `easeIn` / `easeOut` / `easeInOut` at their exponent of 2.
 */
const CURVES: Record<CutBlend, (x: number) => number> = {
  cubic: x => x * x * (3 - 2 * x),
  linear: x => x,
  easeIn: x => x * x,
  easeOut: x => 1 - (1 - x) * (1 - x),
  easeInOut: x => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)),
}

/** Whether `shot` is on at `time`, as the cut track says it: a shot ending at `last` stays on. */
const holds = (shot: EasedShot, time: number, last: number) =>
  time >= shot.start && (time < shot.end || (time === shot.end && time >= last))

/**
 * The blends of one play's shots (in their order of start), each answer the same object written
 * again — none made per frame —, each camera it names placed first (`place`): the shot under the
 * head eases in from the shot ending as it starts, else from the camera under the play; it eases
 * out to the camera under the play where no shot starts as it ends. Null where the head is in no
 * shot or past its eases: the shot alone.
 */
export function shotBlends(place: (camera: Camera) => void) {
  let answer: ShotBlend | null = null
  return (shots: readonly EasedShot[], time: number, last: number): ShotBlend | null => {
    const shot = onAt(shots, time, last)
    if (!shot) return null
    const curve = CURVES[shot.blend]
    const length = shot.end - shot.start
    // Held together to the shot: its ease in first, its ease out over what that leaves. Overlapping,
    // the view would blend from the shot before, then jump to the camera after as the ease in ends.
    const easeIn = Math.min(shot.easeIn, length)
    const easeOut = Math.min(shot.easeOut, length - easeIn)
    const into = easeIn > 0 && time < shot.start + easeIn ? curve((time - shot.start) / easeIn) : 1
    const from = shot.end - easeOut
    const out =
      easeOut > 0 && time > from && !startsAt(shots, shot.end) ? curve((time - from) / easeOut) : 0
    const weight = into * (1 - out)
    if (weight >= 1) return null
    const other = into < 1 ? (endsAt(shots, shot.start)?.camera ?? null) : null
    place(shot.camera)
    if (other) place(other)
    answer ??= { shot: shot.camera, other, weight }
    answer.shot = shot.camera
    answer.other = other
    answer.weight = weight
    return answer
  }
}

/** The shot on at `time` (`holds`), the first in their order of start. */
function onAt(shots: readonly EasedShot[], time: number, last: number): EasedShot | undefined {
  for (const shot of shots) if (holds(shot, time, last)) return shot
  return undefined
}

/** The shot that ends at `time`, the one before a shot starting there. */
function endsAt(shots: readonly EasedShot[], time: number): EasedShot | undefined {
  for (const shot of shots) if (shot.end === time) return shot
  return undefined
}

/**
 * Whether a shot starts at `time`: the one after a shot ending there, which takes over by its own
 * ease in — the one ending runs no ease out. Shots or a sequence's cuts, `time` on their clock.
 */
export function startsAt(shots: readonly { start: number }[], time: number): boolean {
  for (const shot of shots) if (shot.start === time) return true
  return false
}

/**
 * The optics a blend takes `weight` of the way from one camera to the other: all but the picture's
 * shape, which the view writes on a camera that keeps none.
 */
const MIXED: readonly Exclude<Optic, 'aspect'>[] = [
  'fov',
  'near',
  'far',
  'zoom',
  'overscan',
  'left',
  'right',
  'top',
  'bottom',
]

/**
 * The camera a view shows while a blend runs, made at the first blend and posed again at each
 * frame — nothing made per frame. What cannot be mixed — its projection, its picture's shape, its
 * focus, what it hides — is the nearer camera's; its look follows the blend (`wearLook`).
 */
export function createBlendCamera(engine: Engine) {
  let made: { camera: Camera; at: Vector3; turn: Quaternion } | null = null
  /** The camera whose look the blend wears now. */
  let dressed: Camera | null = null
  return {
    /** The blend camera, `weight` of the way from `from` to `to` as they stand now. */
    pose(from: Camera, to: Camera, weight: number): Camera {
      made ??= {
        camera: engine.camera.perspective(),
        at: engine.math.vector3(),
        turn: engine.math.quaternion(),
      }
      const { camera, at, turn } = made
      from.updateWorldMatrix(true, false)
      to.updateWorldMatrix(true, false)
      from.getWorldPosition(camera.position)
      camera.position.lerp(to.getWorldPosition(at), weight)
      from.getWorldQuaternion(camera.quaternion)
      camera.quaternion.slerp(to.getWorldQuaternion(turn), weight)
      for (const optic of MIXED) camera[optic] = lerp(from[optic], to[optic], weight)
      const nearer = weight < 0.5 ? from : to
      if (nearer !== dressed) {
        dressed = nearer
        dress(camera, nearer)
      }
      wearLook(camera, from, to, weight, nearer)
      camera.updateMatrixWorld()
      return camera
    },
    /** Whether `camera` is the blend camera. */
    is: (camera: Camera): boolean => made?.camera === camera,
    /** Let go with its game or its view: the next blend makes another. */
    dispose() {
      made = null
      dressed = null
    },
  }
}

export type BlendCamera = ReturnType<typeof createBlendCamera>

/** `camera` wears what `like` draws with beside its pose and optics. */
function dress(camera: Camera, like: Camera) {
  camera.projection = like.projection
  camera.fitAspect = like.fitAspect
  camera.constrainAspectRatio = like.constrainAspectRatio
  // A free picture takes the shape of the view it is drawn in, which writes it.
  if (like.constrainAspectRatio) camera.aspect = like.aspect
  wearFocus(camera, like)
  camera.hidden = like.hidden
  camera.showOnly = like.showOnly
  camera.owner = like.owner
  camera.clipPlane = like.clipPlane
}

/** Whether `camera` lays a look of its own over the world's: settings, and a weight to take them. */
const hasLook = (camera: Camera): boolean =>
  camera.postProcessSettings !== null && camera.postProcessBlendWeight > 0

/**
 * The look `camera` wears `weight` of the way from `from` to `to`, written at each frame — a
 * sequence keys a camera's look as it plays (`cameraLook.ts`), and a write of the settings a camera
 * holds already costs nothing. Where one of the two has no look of its own, the other's fades in or
 * out with the blend: the engine's weight takes it that share of the way from the world's. Between
 * two looks, the nearer camera's whole: the engine's camera holds one look, and cannot lay the one
 * leaving under the one coming as the reference's view blend does (docs/fr/ecarts-moteur.md).
 */
function wearLook(camera: Camera, from: Camera, to: Camera, weight: number, nearer: Camera) {
  const leaving = hasLook(from)
  const coming = hasLook(to)
  const like = leaving && coming ? nearer : coming ? to : from
  const share = leaving && coming ? 1 : coming ? weight : 1 - weight
  camera.postProcessSettings = like.postProcessSettings
  camera.postProcessBlendWeight = like.postProcessBlendWeight * share
}
