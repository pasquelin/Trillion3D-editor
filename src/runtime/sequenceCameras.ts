import type { Camera, Object3D, Quaternion, Vector3 } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Vec3 } from '@/model/level'
import type { SequenceBinding } from '@/model/sequence'
import { ZERO } from './animation/quat'
import { inWorld, pointOn, trackActorFocus, trackFocus } from './cameraFocus'
import { writeLook } from './cameraLook'
import { applyLens, cineFor, isCine, isFilmCamera, isCineField, lensOf } from './lens'
import type { ComposedSequence } from './sequenceCompose'
import type { BoundActor } from './sequenceSpec'

/**
 * The engine cameras a sequence's cuts look through: one for each camera actor, with the actor's
 * lens — the engine's film camera where it names one, focuses on a binding (`focusOn`) or a track
 * keys its lens —, standing where the actor does (`follow`). A camera of its own rather than one
 * hung under the actor's node: a node's scale, or a parent's, would skew or mirror the view; the
 * view takes the actor's world position and rotation only — then its binding's aim (`aimsOf`):
 * where it stands by another actor, where it looks, what it keeps in focus.
 */

/** A camera binding's aim as it plays: its targets by the actors that play them (`aimsOf`). */
type CameraAim = {
  lookAt: { actorId: string; offset: Vec3; speed: number } | null
  /** `keyed`: the location axes its transform track keys, read relative to the target. */
  follow: { actorId: string; offset: Vec3; keyed: readonly boolean[] } | null
  /** The point its focus tracks (`trackActorFocus`). */
  focus: { actorId: string; offset: Vec3 } | null
}

/** The location axes a binding's transform track keys, of x, y and z. */
const keyedAxes = (binding: SequenceBinding, axes: boolean[]) => {
  const transform = binding.tracks.find(track => track.property === 'transform')
  for (let axis = 0; axis < 3; axis++) if (transform?.channels[axis]?.keys.length) axes[axis] = true
}

/**
 * Each camera actor's aim in `composed`, by actor id: its binding's targets found among its own
 * sequence's bindings, by the actors that play them — the avatar for a Player binding, in the game
 * once cast —, the aim of the sequence that writes last (`passes`: the higher bias, the outer
 * sequence at a tie) over the others'. A target its sequence no longer binds, or that plays
 * nothing there (a Player binding with no avatar), is left out: the camera as keyed, focusing as its
 * actor says.
 */
export function aimsOf(composed: ComposedSequence): ReadonlyMap<string, CameraAim> {
  const aims = new Map<string, CameraAim>()
  /** The location axes each actor's keys hold, its shots' included: one list per actor. */
  const keyed = new Map<string, boolean[]>()
  for (let at = composed.passes.length - 1; at >= 0; at--) {
    const bindings = composed.passes[at]?.sequence.bindings ?? []
    const actorOf = (bindingId: string) =>
      bindings.find(binding => binding.id === bindingId)?.actorId ?? null
    for (const binding of bindings) {
      const axes = keyed.get(binding.actorId) ?? [false, false, false]
      keyed.set(binding.actorId, axes)
      keyedAxes(binding, axes)
      if (aims.has(binding.actorId)) continue
      const { lookAt, follow, focusOn } = binding
      const looked = lookAt ? actorOf(lookAt.bindingId) : null
      const followed = follow ? actorOf(follow.bindingId) : null
      const focused = focusOn ? actorOf(focusOn.bindingId) : null
      if (!looked && !followed && !focused) continue
      aims.set(binding.actorId, {
        lookAt: looked
          ? { actorId: looked, offset: lookAt?.offset ?? ZERO, speed: lookAt?.speed ?? 0 }
          : null,
        follow: followed
          ? { actorId: followed, offset: follow?.offset ?? ZERO, keyed: axes }
          : null,
        focus: focused ? { actorId: focused, offset: focusOn?.offset ?? ZERO } : null,
      })
    }
  }
  return aims
}

/** A camera made, the actor it stands for, its aim, and the turn its look at eases through. */
type Made = {
  actorId: string
  aim: CameraAim | null
  /** The view's turn as it eases to the point looked at; null where it turns at once. */
  turn: Quaternion | null
  /** Seconds lived since the turn last eased (`tick`): the first placing turns it all the way. */
  owed: number
}

/** The camera actors whose lens a track of `composed` keys: what its film camera holds alone. */
function lensKeyed(composed: ComposedSequence): ReadonlySet<string> {
  const keyed = new Set<string>()
  for (const { sequence } of composed.passes)
    for (const binding of sequence.bindings)
      if (
        binding.tracks.some(
          track =>
            track.property === 'field' && track.target === 'camera' && isCineField(track.field),
        )
      )
        keyed.add(binding.actorId)
  return keyed
}

export function createCutCameras(
  engine: Engine,
  bound: (actorId: string) => BoundActor | null,
  composed: ComposedSequence,
) {
  const aims = aimsOf(composed)
  const lensTracked = lensKeyed(composed)
  const made = new Map<Camera, Made>()
  /** The camera made for each actor: what a frame looks up, nothing walked. */
  const byActor = new Map<string, Camera>()
  /** What an aim works with, made at the first: nothing made per frame. */
  let work: { point: Vector3; origin: Vector3; turn: Quaternion } | null = null
  const workOf = () =>
    (work ??= {
      point: engine.math.vector3(),
      origin: engine.math.vector3(),
      turn: engine.math.quaternion(),
    })

  /** The actor each spawnable of `composed` hangs under, of those hung under another. */
  const hangsUnder = new Map(
    composed.spawns.flatMap(actor => (actor.parentId ? [[actor.id, actor.parentId]] : [])),
  )
  const spawns = new Set(composed.spawns.map(actor => actor.id))

  /**
   * Whether `one`, the actor `actorId`, plays out of the world: a spawnable its Spawned track or its
   * section takes out, or one hung under such a one, out with it as its node is (`spawnedAt`). A
   * scene's actor it hangs under is never asked: nothing made per frame.
   */
  const outOfWorld = (one: BoundActor, actorId: string): boolean => {
    if (one.presence?.spawned === false) return true
    // Up to the first it hangs under; a loop, which no file keeps (`hangingRefused`), read once.
    let id = hangsUnder.get(actorId)
    for (let up = 0; id !== undefined && up < hangsUnder.size; up++) {
      if (spawns.has(id) && bound(id)?.presence?.spawned === false) return true
      id = hangsUnder.get(id)
    }
    return false
  }

  /**
   * The target's node, its world pose current; null where its actor plays nothing — out of the
   * world (`outOfWorld`) among them.
   */
  const targetOf = (actorId: string): Object3D | null => {
    const one = bound(actorId)
    if (!one || outOfWorld(one, actorId)) return null
    one.object.updateWorldMatrix(true, false)
    return one.object
  }

  /**
   * The node of the actor a camera's focus tracks, found once it plays and kept while it stands in
   * the world: a frame reads it and makes nothing. Found again once it is out of it — an edit that
   * built the actor's node anew, a spawnable taken out —; out of the world (`outOfWorld`), none:
   * the focus reads it as playing nothing (`cameraFocus.ts`).
   */
  const trackerOf = () => {
    let found: BoundActor | null = null
    return (actorId: string): Object3D | null => {
      if (!found || !inWorld(found.object)) found = bound(actorId)
      return found && !outOfWorld(found, actorId) ? found.object : null
    }
  }

  /** The camera at the target's place plus the offset, plus the location the keys give `object`. */
  const stand = (camera: Camera, object: Object3D, follow: NonNullable<CameraAim['follow']>) => {
    const target = targetOf(follow.actorId)
    if (!target) return
    const { offset, keyed } = follow
    const { x, y, z } = object.position
    target.getWorldPosition(camera.position)
    camera.position.x += offset[0] + (keyed[0] ? x : 0)
    camera.position.y += offset[1] + (keyed[1] ? y : 0)
    camera.position.z += offset[2] + (keyed[2] ? z : 0)
  }

  /** The camera turned to the point looked at, eased there at its speed. */
  const look = (camera: Camera, entry: Made, lookAt: NonNullable<CameraAim['lookAt']>) => {
    const target = targetOf(lookAt.actorId)
    if (!target) return
    const { point, origin, turn } = workOf()
    // From where the camera stands now, its follow included.
    camera.lookAt(pointOn(target, lookAt.offset, point, turn, origin))
    if (!entry.turn) return
    entry.turn.slerp(camera.quaternion, Math.min(1, entry.owed * lookAt.speed))
    entry.owed = 0
    camera.quaternion.copy(entry.turn)
  }

  /** Puts a camera where its actor stands now, then aims it; the engine writes the pose into it. */
  const place = (camera: Camera, entry: Made) => {
    const actor = bound(entry.actorId)
    if (!actor) return
    const { object } = actor
    object.updateWorldMatrix(true, false)
    object.getWorldPosition(camera.position)
    object.getWorldQuaternion(camera.quaternion)
    const { aim } = entry
    if (aim?.follow) stand(camera, object, aim.follow)
    if (aim?.lookAt) look(camera, entry, aim.lookAt)
    camera.updateMatrixWorld()
  }
  return {
    camera(actorId: string): Camera | null {
      const held = byActor.get(actorId)
      if (held) return held
      const target = bound(actorId)
      if (!target || target.actor.kind !== 'camera') return null
      const { actor } = target
      const aim = aims.get(actorId) ?? null
      // An orthographic camera has no lens: a plain one, whatever its tracks key.
      const cine =
        actor.projection !== 'orthographic' &&
        (lensTracked.has(actorId) || aim?.focus || isCine(actor))
      const camera = cine ? cineFor(actor) : engine.camera.perspective()
      applyLens(camera, lensOf(actor))
      trackActorFocus(camera, actor, trackerOf(), aim?.focus)
      const eases = (aim?.lookAt?.speed ?? 0) > 0
      const entry: Made = {
        actorId,
        aim,
        turn: eases ? engine.math.quaternion() : null,
        owed: Number.POSITIVE_INFINITY,
      }
      place(camera, entry)
      made.set(camera, entry)
      byActor.set(actorId, camera)
      return camera
    },
    /** The camera made for `actorId`, null where none was: never one made for the asking. */
    madeFor: (actorId: string): Camera | null => byActor.get(actorId) ?? null,
    /**
     * `camera` where its actor stands now, if it is one of ours — the one on air (`world.camera`),
     * one a blend reads —: called whenever the tracks are written and each frame, after the scripts
     * moved the actors. Each of ours takes the look its tracks keyed since (`writeLook`), on air or
     * not: a blend reads the one it leaves too.
     */
    follow(camera: Camera) {
      for (const one of made.keys()) writeLook(one)
      const entry = made.get(camera)
      if (entry) place(camera, entry)
    },
    /**
     * `seconds` lived, once a frame: what each look at turns by at its next placing. A head that
     * does not run (a scrub, a pause in the Sequence editor) passes `Infinity`: the view turns all the way.
     */
    tick(seconds: number) {
      for (const entry of made.values()) if (entry.turn) entry.owed += seconds
    },
    has: (camera: Camera): boolean => made.has(camera),
    dispose() {
      // A blend may still wear one of ours: its focus lets go of this play's actors.
      for (const camera of made.keys()) if (isFilmCamera(camera)) trackFocus(camera, null)
      made.clear()
      byActor.clear()
    },
  }
}
