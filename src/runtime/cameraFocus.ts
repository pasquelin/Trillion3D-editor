import type { Camera, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { LENS_BOUNDS, type ActorOf } from '@/model/level'
import { focusOf, type Focus } from './lens'
import type { LensField } from './post'

/**
 * A camera's focus on the world's one depth of field, as the reference's cine camera sets its own:
 * while a camera that focuses is the view, the pass takes its distance, aperture, blades and
 * sensor over the level's (`post.ts`, `lens`), and the level's comes back as the view leaves it.
 * A camera focuses once it is lent a focus (`lendFocus`) — a sequence's cut camera, the game's
 * camera a camera actor lends its lens to, a blend wearing the nearer shot's look —; any other
 * camera on air (the editor's eye, a script's) gives the level's back.
 */

/** A camera's focus as it plays: the actor's settings, and the tracked actor's node by id. */
export type FocusSource = {
  focus: Focus
  /** The tracked actor's node; null where it plays nothing yet. */
  target(actorId: string): Object3D | null
}

/** The focus each camera is lent, for as long as the camera lives. */
const lent = new WeakMap<Camera, FocusSource>()

/** `camera` focuses as `source` says while it is the view; null focuses nothing of its own. */
export function lendFocus(camera: Camera, source: FocusSource | null): void {
  if (source) lent.set(camera, source)
  else lent.delete(camera)
}

/** The focus `camera` is lent, or null. */
export const focusLentTo = (camera: Camera): FocusSource | null => lent.get(camera) ?? null

/** `camera` focusing as `actor` says, its tracked actor's node found by `target`; an actor that
 *  focuses nothing of its own lends nothing. */
export function lendActorFocus(
  camera: Camera,
  actor: ActorOf<'camera'>,
  target: FocusSource['target'],
): void {
  const focus = focusOf(actor)
  lendFocus(camera, focus ? { focus, target } : null)
}

/** What the camera writes over the level's beside its distance: a spherical lens, the sensor's
 *  shape given by its height and the picture's (`sensorWidth`). */
const fieldsOf = (focus: Focus, distance: number, sensorWidth: number) => ({
  focusDistance: distance,
  aperture: focus.aperture,
  bladeCount: focus.bladeCount,
  sensorWidth,
  squeezeFactor: 1,
  aspectRatioScalar: 1,
})

/** Metres an eased focus stops short of its distance by before it takes it: the pass is written
 *  again only while the focus moves. */
const SETTLED = 0.0001

/** The post's side of the pass: the camera's fields over the level's, and one written again. */
type LensOwner = {
  lens(fields: Readonly<Record<LensField, number>> | null): void
  tune(field: 'focusDistance' | 'sensorWidth', value: number): void
}

export function createCameraFocus(engine: Engine, post: LensOwner) {
  /** The focus on the pass, and what was last written of it; null while the level's is. */
  let source: FocusSource | null = null
  let distance = 0
  let sensorWidth = 0
  /** What a tracked distance is worked out with, made once: nothing made per frame. */
  const eye = engine.math.vector3()
  const ahead = engine.math.vector3()
  const point = engine.math.vector3()
  const origin = engine.math.vector3()
  const turn = engine.math.quaternion()

  /**
   * The tracked point's distance from `camera` along its view — the plane in focus faces the lens,
   * as the reference measures it —, no nearer than the lens focuses; null while the actor plays
   * nothing (absent, or hanging from nothing: a spawnable out of the world, an actor destroyed).
   */
  const trackedDistance = (
    camera: Camera,
    { actorId, offset }: NonNullable<Focus['tracked']>,
    find: FocusSource['target'],
  ) => {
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
    return Math.max(LENS_BOUNDS.focusDistance.min, point.sub(eye).dot(ahead))
  }

  return {
    /**
     * Once a frame, `camera` the one on air — null for none of a view that focuses —, `shape` the
     * width over the height of the picture it is drawn into (read only for a camera that focuses
     * and keeps no shape of its own), `seconds` lived since the last frame (`Infinity` where the
     * head does not run: a scrub, a pause, which focuses at once).
     */
    step(camera: Camera | null, shape: () => number, seconds: number) {
      const now = camera ? (lent.get(camera) ?? null) : null
      if (!camera || !now) {
        if (source) post.lens(null)
        source = null
        return
      }
      const { focus } = now
      // The pass's sensor has the picture's shape: its height is the sensor's, which the lens's
      // field spans (`fovOfLens`), so the pass works out the lens's own focal length.
      const wide = focus.sensorHeight * (camera.constrainAspectRatio ? camera.aspect : shape())
      const measured = focus.tracked
        ? trackedDistance(camera, focus.tracked, now.target)
        : focus.distance
      if (now !== source) {
        // Another camera on air: its own focus at once, never eased from the last one's.
        source = now
        distance = measured ?? focus.distance
        sensorWidth = wide
        post.lens(fieldsOf(focus, distance, sensorWidth))
        return
      }
      if (measured !== null && measured !== distance) {
        const share = focus.smoothing > 0 ? Math.min(1, seconds * focus.smoothing) : 1
        const eased = distance + (measured - distance) * share
        distance = Math.abs(measured - eased) < SETTLED ? measured : eased
        post.tune('focusDistance', distance)
      }
      if (wide !== sensorWidth) {
        sensorWidth = wide
        post.tune('sensorWidth', sensorWidth)
      }
    },
    /** The level's depth of field back, whatever was on air. */
    release() {
      if (source) post.lens(null)
      source = null
    },
  }
}
