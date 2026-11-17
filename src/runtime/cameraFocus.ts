import type { Camera, FilmCamera, Object3D, Quaternion, Vector3 } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { TRACKING, type ActorOf, type Vec3 } from '@/model/level'
import { lerp } from '@shared/numeric'
import { ZERO } from './animation/quat'
import { focusMethodOf, isFilmCamera, NO_FOCUS } from './lens'
import { sceneOf } from './materialFiles'

/**
 * A film camera's focus on the world's one depth of field, as the reference's film camera drives
 * its own: while a film camera that focuses is the view — a sequence's cut, the game's camera, a
 * blend wearing the nearer shot's look —, it is handed the pass (`post.ts`), which takes its lens
 * over the level's (the engine's `FilmCamera.depthOfField`), and the level's comes back as the view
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

/** The actor each film camera keeps in focus, for as long as the camera lives. */
const tracked = new WeakMap<FilmCamera, Tracking>()
/** The camera whose focus another one shows: a blend wears the nearer shot's (`cutBlend.ts`). */
const worn = new WeakMap<Camera, Camera>()

/** `camera` keeping `tracking`'s actor in focus; null measures nothing, its distance its own. */
export function trackFocus(camera: FilmCamera, tracking: Tracking | null): void {
  if (tracking) tracked.set(camera, tracking)
  else tracked.delete(camera)
}

/** The actor `camera` keeps in focus (`trackFocus`); null for none, its distance its own. */
export const trackingOf = (camera: FilmCamera): Tracking | null => tracked.get(camera) ?? null

/**
 * `camera` tracking the actor `actor` focuses on — `on` where a sequence's binding names another
 * to keep in focus (`focusOn`), whatever its method, which is then a manual focus —, its node found
 * by `target`. Nothing for a camera that is no film camera, nor one whose method tracks nothing.
 */
export function trackActorFocus(
  camera: Camera,
  actor: ActorOf<'camera'>,
  target: Tracking['target'],
  on: { actorId: string; offset: Vec3 } | null = null,
): void {
  if (!isFilmCamera(camera)) return
  if (on) camera.focusMethod = 'manual'
  const tracking = focusMethodOf(actor) === TRACKING && actor.focusActor
  const point = on ?? (tracking ? { actorId: tracking, offset: actor.focusOffset ?? ZERO } : null)
  trackFocus(camera, point && { ...point, smoothing: actor.focusSmoothing ?? 0, target })
}

/** `camera` shows `like`'s focus while it is the view; null its own. */
export function wearFocus(camera: Camera, like: Camera | null): void {
  if (like) worn.set(camera, like)
  else worn.delete(camera)
}

/** The film camera whose lens `camera` on air hands the pass: its own, or the one it wears; null
 *  where none focuses (no film camera, or one that hands its pass nothing). */
export function focusingCamera(camera: Camera): FilmCamera | null {
  const lens = worn.get(camera) ?? camera
  return isFilmCamera(lens) && lens.focusMethod !== NO_FOCUS ? lens : null
}

/**
 * The point `offset` metres from `target`'s origin in its own frame, in the world, written into
 * `point`, its world pose current; `turn` and `origin` are the caller's to write: nothing made.
 */
export function pointOn(
  target: Object3D,
  offset: Vec3,
  point: Vector3,
  turn: Quaternion,
  origin: Vector3,
): Vector3 {
  target.getWorldQuaternion(turn)
  return point
    .set(offset[0], offset[1], offset[2])
    .applyQuaternion(turn)
    .add(target.getWorldPosition(origin))
}

/**
 * Whether `node` stands in a world: it hangs, through each of its parents, under a scene's root
 * (`sceneOf`). Not one off its parent, nor one under a node off its own — a spawnable out of the
 * world, an actor destroyed, and what hangs under them.
 */
export const inWorld = (node: Object3D): boolean => sceneOf(node) !== null

/** Metres an eased focus stops short of its distance by before it takes it: the camera is written
 *  again only while the focus moves. */
const SETTLED = 0.0001

/** The post's side of the pass: the camera it hands it to, null for the level's alone. */
type PassOwner = { focusBy(camera: FilmCamera | null): void }

/**
 * How far a tracked point is in focus from an eye — `offset` metres from `target`'s origin in its
 * own frame, along the view of `eye`, which looks down its −Z as a camera and a camera actor's node
 * do: the plane in focus faces the lens, as the reference measures it —, held to the lens' nearest
 * focus, `nearest` millimetres (`minimumFocusDistance`), as the engine holds it: a point nearer, or
 * behind the lens, is focused there. Null while its actor plays nothing (no node, or one out of the
 * world: `inWorld`). What it works with is made once: nothing made per measure.
 */
export function focusMeasure(engine: Engine) {
  const at = engine.math.vector3()
  const ahead = engine.math.vector3()
  const point = engine.math.vector3()
  const origin = engine.math.vector3()
  const turn = engine.math.quaternion()
  return (eye: Object3D, target: Object3D | null, offset: Vec3, nearest: number): number | null => {
    if (!target || !inWorld(target)) return null
    target.updateWorldMatrix(true, false)
    pointOn(target, offset, point, turn, origin)
    eye.updateWorldMatrix(true, false)
    eye.getWorldPosition(at)
    ahead.set(0, 0, -1).applyQuaternion(eye.getWorldQuaternion(turn))
    return Math.max(point.sub(at).dot(ahead), nearest / 1000)
  }
}

export function createCameraFocus(engine: Engine, post: PassOwner) {
  /** The film camera last on air, whose tracked distance eases from one frame to the next. */
  let last: FilmCamera | null = null
  const measure = focusMeasure(engine)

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
      // `camera` is the one on air: a blend measures from where it stands between its shots. Held
      // to the lens' nearest, a point nearer is never written again every frame.
      const measured =
        camera && lens && tracking
          ? measure(
              camera,
              tracking.target(tracking.actorId),
              tracking.offset,
              lens.minimumFocusDistance,
            )
          : null
      if (!lens || !tracking || measured === null) return
      const now = lens.focusDistance
      // Another camera on air: its own focus at once, never eased from the last one's.
      const share = fresh || tracking.smoothing <= 0 ? 1 : Math.min(1, seconds * tracking.smoothing)
      const eased = lerp(now, measured, share)
      const next = Math.abs(measured - eased) < SETTLED ? measured : eased
      if (next !== now) lens.focusDistance = next
    },
    /** The film camera whose focus the view drives now — its distance eased toward the actor it
     *  tracks, held to its lens' nearest —; null for none. */
    focused: (): FilmCamera | null => last,
    /** The level's depth of field back, whatever was on air. */
    release() {
      post.focusBy(null)
      last = null
    },
  }
}
