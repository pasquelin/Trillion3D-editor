import type { Camera, CineCamera, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf, Vec3 } from '@/model/level'
import { focusMethodOf, isCineCamera, NO_FOCUS, TRACKING } from './lens'

/**
 * A cine camera's focus on the world's one depth of field, as the reference's cine camera drives
 * its own: while a cine camera that focuses is the view — a sequence's cut, the game's camera, a
 * blend wearing the nearer shot's look —, it is handed the pass (`post.ts`), which takes its lens
 * over the level's (the engine's `CineCamera.depthOfField`), and the level's comes back as the view
 * leaves it. The engine focuses at a distance, or not at all: a focus tracking an actor is the
 * editor's, measured here each frame and written as the camera's manual focus.
 */

/** A focus that tracks an actor: the point on it kept in focus, and how fast the distance eases. */
export type Tracking = {
  actorId: string
  /** Metres from the actor's origin, in its own frame. */
  offset: Vec3
  /** How fast the distance eases to a new one (`focusSmoothing`); 0 at once. */
  smoothing: number
  /** The tracked actor's node; null where it plays nothing yet. */
  target(actorId: string): Object3D | null
}

/** The actor each cine camera keeps in focus, for as long as the camera lives. */
const tracked = new WeakMap<CineCamera, Tracking>()
/** The camera whose focus another one shows: a blend wears the nearer shot's (`cutBlend.ts`). */
const worn = new WeakMap<Camera, Camera>()

const NO_OFFSET: Vec3 = [0, 0, 0]

/** `camera` keeping `tracking`'s actor in focus; null measures nothing, its distance its own. */
export function trackFocus(camera: CineCamera, tracking: Tracking | null): void {
  if (tracking) tracked.set(camera, tracking)
  else tracked.delete(camera)
}

/**
 * `camera` tracking the actor `actor` focuses on — `on` where a sequence's binding names another
 * to keep in focus (`focusOn`), whatever its method, which is then a manual focus —, its node found
 * by `target`. Nothing for a camera that is no cine camera, nor one whose method tracks nothing.
 */
export function trackActorFocus(
  camera: Camera,
  actor: ActorOf<'camera'>,
  target: Tracking['target'],
  on: { actorId: string; offset: Vec3 } | null = null,
): void {
  if (!isCineCamera(camera)) return
  if (on) camera.focusMethod = 'manual'
  const tracking = focusMethodOf(actor) === TRACKING && actor.focusActor
  const point =
    on ?? (tracking ? { actorId: tracking, offset: actor.focusOffset ?? NO_OFFSET } : null)
  trackFocus(camera, point && { ...point, smoothing: actor.focusSmoothing ?? 0, target })
}

/** `camera` shows `like`'s focus while it is the view; null its own. */
export function wearFocus(camera: Camera, like: Camera | null): void {
  if (like) worn.set(camera, like)
  else worn.delete(camera)
}

/** The cine camera whose lens `camera` on air hands the pass: its own, or the one it wears; null
 *  where none focuses (no cine camera, or one that hands its pass nothing). */
export function focusingCamera(camera: Camera): CineCamera | null {
  const lens = worn.get(camera) ?? camera
  return isCineCamera(lens) && lens.focusMethod !== NO_FOCUS ? lens : null
}

/** Metres an eased focus stops short of its distance by before it takes it: the camera is written
 *  again only while the focus moves. */
const SETTLED = 0.0001

/** The post's side of the pass: the camera it hands it to, null for the level's alone. */
type PassOwner = { focusBy(camera: CineCamera | null): void }

export function createCameraFocus(engine: Engine, post: PassOwner) {
  /** The cine camera last on air, whose tracked distance eases from one frame to the next. */
  let last: CineCamera | null = null
  /** What a tracked distance is worked out with, made once: nothing made per frame. */
  const eye = engine.math.vector3()
  const ahead = engine.math.vector3()
  const point = engine.math.vector3()
  const origin = engine.math.vector3()
  const turn = engine.math.quaternion()

  /**
   * The tracked point's distance from `camera` along its view — the plane in focus faces the lens,
   * as the reference measures it —, never behind it; null while the actor plays nothing (absent,
   * or hanging from nothing: a spawnable out of the world, an actor destroyed).
   */
  const distanceTo = (camera: Camera, { actorId, offset, target: find }: Tracking) => {
    const target = find(actorId)
    if (!target?.parent) return null
    target.updateWorldMatrix(true, false)
    target.getWorldQuaternion(turn)
    point
      .set(offset[0], offset[1], offset[2])
      .applyQuaternion(turn)
      .add(target.getWorldPosition(origin))
    camera.updateWorldMatrix(true, false)
    camera.getWorldPosition(eye)
    camera.getWorldDirection(ahead)
    return Math.max(0, point.sub(eye).dot(ahead))
  }

  return {
    /**
     * Once a frame, `camera` the one on air — null for none of a view that focuses —, `seconds`
     * lived since the last frame (`Infinity` where the head does not run: a scrub, a pause, which
     * focuses at once).
     */
    step(camera: Camera | null, seconds: number) {
      const lens = camera && focusingCamera(camera)
      // Asked again while one focuses: its method may change on air (a sequence's track).
      if (lens || last) post.focusBy(lens)
      const fresh = lens !== last
      last = lens
      const tracking = lens && tracked.get(lens)
      // `camera` is the one on air: a blend measures from where it stands between its shots.
      const measured = camera && tracking ? distanceTo(camera, tracking) : null
      if (!lens || !tracking || measured === null) return
      const now = lens.focusDistance
      // Another camera on air: its own focus at once, never eased from the last one's.
      const share = fresh || tracking.smoothing <= 0 ? 1 : Math.min(1, seconds * tracking.smoothing)
      const eased = now + (measured - now) * share
      const next = Math.abs(measured - eased) < SETTLED ? measured : eased
      if (next !== now) lens.focusDistance = next
    },
    /** The level's depth of field back, whatever was on air. */
    release() {
      post.focusBy(null)
      last = null
    },
  }
}
