import type { Camera, Material, Object3D } from 'trillion3d'
import { readNumber } from '@shared/guards'
import { cineLoaded, type Engine } from '@/engine/loadEngine'
import { asSeeThrough, shadowless } from '@/engine/markerPaint'
import { cachedOn } from '@/engines/core/cachedOn'
import { focusesAtDistance, TRACKING, type ActorOf, type Level } from '@/model/level'
import { freeAfterFrame, type FrameWorld } from './afterFrame'
import { ZERO } from './animation/quat'
import { focusMeasure, trackingOf } from './cameraFocus'
import { focusMethodOf, isFilmCamera, opticsOf, WIDESCREEN } from './lens'

/**
 * The cinema cameras' focus planes, the editor's aid — the reference's Draw Debug Focus Plane: a
 * see-through plane at the distance in focus, facing the camera and filling its view there, for
 * each camera actor that asks for it (`focusPlane`). Drawn by the editor's views alone: the planes
 * hang under one marker of the level's root, which a game never builds, a capture and a view through
 * the cuts leave out, and which is seen through (`asSeeThrough`): no click lands on it, no view mode
 * dresses it, and a camera's own box — its handles, its framing — never holds its plane. Placed
 * before each frame (`place`) down the view of the actor's node, where the camera standing for it
 * focuses — a sequence's cut as the Sequence editor previews it, its keyed or tracked distance — or else
 * where the actor's own lens does. Nothing made per frame.
 */

/** The reference's colour of it: a violet, drawn see-through. */
export const FOCUS_PLANE_COLOR = '#661acc'
/** How much of the scene behind it shows: the reference's colour's alpha, 153 of 255. */
const OPACITY = 0.6

/** A camera actor's plane: its node, its material, the colour it wears. */
type Plane = { node: Object3D; material: Material; color: string }

/** Where an actor's own lens focuses, as its film camera reads it: its distance, field and shape,
 *  and its nearest focus in millimetres (`minimumFocusDistance`). */
type Focus = { distance: number; fov: number; aspect: number; minimum: number }

/** Each camera actor's own focus, read once per actor: none for one that focuses nothing. */
const rests = new WeakMap<ActorOf<'camera'>, Focus | null>()

/** `actor`'s own focus (`rests`); none, and none kept, before the film camera its lens is read
 *  through is in (`loadFilmCamera`): read once it is, its plane then shows. */
function restOf(actor: ActorOf<'camera'>): Focus | null {
  if (!cineLoaded()) return null
  return cachedOn(rests, actor, () => {
    const optics = focusesAtDistance(focusMethodOf(actor)) ? opticsOf(actor) : null
    const distance = optics?.values.focusDistance
    if (!optics || typeof distance !== 'number') return null
    const aspect = actor.constrainAspectRatio ? optics.aspect : WIDESCREEN
    const minimum = readNumber(optics.values, 'minimumFocusDistance', 0)
    return { distance, fov: optics.fov, aspect, minimum }
  })
}

/**
 * The focus planes of the camera actors of the level a view of `world` shows, under `root`, each
 * camera's node found by `objectOf`; `focused`, the film camera whose focus a view drives now
 * (`cameraFocus.ts`). What a plane taken away wore is freed after the world's next frame, which may
 * still draw it (`freeAfterFrame`).
 */
export function createFocusPlanes(
  engine: Engine,
  root: Object3D,
  objectOf: (actorId: string) => Object3D | null,
  world: FrameWorld,
  focused: () => Camera | null,
) {
  const held = asSeeThrough(engine.object.group())
  root.add(held)
  /** A square metre, posed and sized at each placing: every plane's. */
  const square = engine.geometry.plane(1, 1)
  const planes = new Map<string, Plane>()
  /** The camera actors that ask for their plane. */
  let asking: readonly ActorOf<'camera'>[] = []
  let lent: ((actorId: string) => Camera | null) | null = null
  const measure = focusMeasure(engine)
  // What a placing works with, made once.
  const at = engine.math.vector3()
  const ahead = engine.math.vector3()
  const size = engine.math.vector3()
  const turn = engine.math.quaternion()
  const pose = engine.math.matrix4()
  /** The world into the frame the planes hang in: worked out once a placing, for them all. */
  const fromWorld = engine.math.matrix4()

  const made = (): Plane => {
    const material = engine.material.meshBasic({
      color: FOCUS_PLANE_COLOR,
      transparent: true,
      opacity: OPACITY,
      side: 'double',
    })
    // A working aid: out of the shadows, the indirect light, the captures and the traced rays.
    const node = shadowless(engine.object.mesh(square, material))
    node.visible = false
    held.add(node)
    return { node, material, color: FOCUS_PLANE_COLOR }
  }

  /** `plane` `distance` metres down the view of `eye`, filling a field of `fov` degrees top to
   *  bottom, `aspect` wide, facing it: posed in the world, then in the frame it hangs in. */
  const poseAt = (plane: Plane, eye: Object3D, distance: number, fov: number, aspect: number) => {
    eye.updateWorldMatrix(true, false)
    eye.getWorldPosition(at)
    eye.getWorldQuaternion(turn)
    ahead.set(0, 0, -1).applyQuaternion(turn)
    at.addScaledVector(ahead, distance)
    const height = 2 * distance * Math.tan((fov * Math.PI) / 360)
    // A plane of nothing has no frame to pose: a hair's breadth instead.
    size.set(Math.max(height * aspect, 1e-6), Math.max(height, 1e-6), 1)
    pose.compose(at, turn, size)
    pose.premultiply(fromWorld)
    pose.decompose(plane.node.position, plane.node.quaternion, plane.node.scale)
  }

  /**
   * `actor`'s plane placed down its node's view — where a lent cut stands too, its aim keeping the
   * node on it —, or hidden where nothing focuses. A lent cut gives its lens alone: its field, its
   * shape and its distance by hand — the view's focus eases that distance toward the actor it
   * tracks, held to its lens' nearest (`cameraFocus.ts`): the plane stands where the blur is. One
   * off the view that tracks an actor is measured here, held to its nearest as the view would.
   */
  const placeOne = (actor: ActorOf<'camera'>, plane: Plane) => {
    const node = objectOf(actor.id)
    const lens = lent?.(actor.id) ?? null
    // Tracked or by hand, the engine's film camera focuses by hand at the distance it holds.
    const cut = lens && isFilmCamera(lens) && lens.focusMethod === 'manual' ? lens : null
    const rest = lens || actor.projection === 'orthographic' ? null : restOf(actor)
    plane.node.visible = node !== null && (cut !== null || rest !== null)
    const color = actor.focusPlaneColor ?? FOCUS_PLANE_COLOR
    if (color !== plane.color) {
      plane.color = color
      plane.material.color.set(color)
    }
    if (!node) return
    if (cut) {
      const tracking = cut === focused() ? null : trackingOf(cut)
      const measured = tracking
        ? measure(
            node,
            tracking.target(tracking.actorId),
            tracking.offset,
            cut.minimumFocusDistance,
          )
        : null
      const aspect = cut.constrainAspectRatio ? cut.aspect : WIDESCREEN
      poseAt(plane, node, measured ?? cut.focusDistance, cut.fov, aspect)
    } else if (rest) {
      const tracked = focusMethodOf(actor) === TRACKING ? actor.focusActor : undefined
      const offset = actor.focusOffset ?? ZERO
      const measured = tracked ? measure(node, objectOf(tracked), offset, rest.minimum) : null
      poseAt(plane, node, measured ?? rest.distance, rest.fov, rest.aspect)
    }
  }

  /** A plane's node destroyed at once — the engine frees it now, not when collected —, the square
   *  being every plane's: its material, later. */
  const drop = (plane: Plane): Material => {
    plane.node.destroy()
    return plane.material
  }

  return {
    /**
     * The level drawn: a plane for each camera that asks for one, made once and kept while it asks;
     * the plane of one that no longer does — turned off, deleted, of a scene the view left — taken
     * away.
     */
    sync(level: Level) {
      asking = level.actors.filter(
        (actor): actor is ActorOf<'camera'> => actor.kind === 'camera' && actor.focusPlane === true,
      )
      const wanted = new Set(asking.map(actor => actor.id))
      const dropped: Material[] = []
      for (const [id, plane] of planes)
        if (!wanted.has(id)) {
          dropped.push(drop(plane))
          planes.delete(id)
        }
      freeAfterFrame(dropped, world)
      for (const actor of asking) if (!planes.has(actor.id)) planes.set(actor.id, made())
    },
    /** The cameras that stand for camera actors now — a sequence's cuts as its tab previews them,
     *  by actor —; null for none, each plane its actor's own. */
    lend(lenses: ((actorId: string) => Camera | null) | null) {
      lent = lenses
    },
    /** Before each frame: each plane asked for where its camera focuses now. */
    place() {
      if (asking.length === 0) return
      held.updateWorldMatrix(true, false)
      fromWorld.copy(held.matrixWorld).invert()
      for (const actor of asking) {
        const plane = planes.get(actor.id)
        if (plane) placeOne(actor, plane)
      }
    },
    /** The view closes: every plane, their marker and their square taken away. */
    dispose() {
      // Their nodes freed with their marker's, at once.
      const dropped = [...planes.values()].map(plane => plane.material)
      planes.clear()
      asking = []
      held.destroy()
      freeAfterFrame([...dropped, square], world)
    },
  }
}
