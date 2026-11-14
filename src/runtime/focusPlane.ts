import type { Camera, Material, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { asSeeThrough } from '@/engine/markerPaint'
import { cachedOn } from '@/engines/core/cachedOn'
import type { ActorOf, Level, Vec3 } from '@/model/level'
import { focusMeasure } from './cameraFocus'
import { focusMethodOf, isCineCamera, opticsOf, TRACKING, WIDESCREEN } from './lens'

/**
 * The cinema cameras' focus planes, the editor's aid — the reference's Draw Debug Focus Plane: a
 * see-through plane at the distance in focus, facing the camera and filling its view there, for
 * each camera actor that asks for it (`focusPlane`). Drawn by the editor's views alone: the planes
 * hang under one marker of the level's root, which a game never builds, a capture and a view through
 * the cuts leave out, and which is seen through (`asSeeThrough`): no click lands on it, no view mode
 * dresses it, and a camera's own box — its handles, its framing — never holds its plane. Placed
 * before each frame (`place`) where the camera standing for its actor focuses — a sequence's cut as
 * the Sequencer previews it, its keyed or tracked distance — or else where the actor's own lens
 * does. Nothing made per frame.
 */

/** The reference's colour of it: a violet, drawn see-through. */
export const FOCUS_PLANE_COLOR = '#661acc'
/** How much of the scene behind it shows: the reference's colour's alpha, 153 of 255. */
const OPACITY = 0.6

/** A camera actor's plane: its node, its material, the colour it wears. */
type Plane = { node: Object3D; material: Material; color: string }

/** Where an actor's own lens focuses, as its cine camera reads it: its distance, field and shape. */
type Focus = { distance: number; fov: number; aspect: number }

/** Each camera actor's own focus, read once per actor: none for one that focuses nothing. */
const rests = new WeakMap<ActorOf<'camera'>, Focus | null>()

const restOf = (actor: ActorOf<'camera'>): Focus | null =>
  cachedOn(rests, actor, () => {
    const method = focusMethodOf(actor)
    const optics = method === 'manual' || method === TRACKING ? opticsOf(actor) : null
    const distance = optics?.values.focusDistance
    if (!optics || typeof distance !== 'number') return null
    const aspect = actor.constrainAspectRatio ? optics.aspect : WIDESCREEN
    return { distance, fov: optics.fov, aspect }
  })

const ORIGIN: Vec3 = [0, 0, 0]

/**
 * The focus planes of the camera actors of the level a view shows, under `root`, each camera's
 * node found by `objectOf`.
 */
export function createFocusPlanes(
  engine: Engine,
  root: Object3D,
  objectOf: (actorId: string) => Object3D | null,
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
  const parent = engine.math.matrix4()

  const made = (): Plane => {
    const material = engine.material.meshBasic({
      color: FOCUS_PLANE_COLOR,
      transparent: true,
      opacity: OPACITY,
      side: 'double',
    })
    const node = engine.object.mesh(square, material)
    node.castShadow = false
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
    held.updateWorldMatrix(true, false)
    pose.premultiply(parent.copy(held.matrixWorld).invert())
    pose.decompose(plane.node.position, plane.node.quaternion, plane.node.scale)
  }

  /** `actor`'s plane placed, or hidden where nothing focuses. */
  const placeOne = (actor: ActorOf<'camera'>, plane: Plane) => {
    const node = objectOf(actor.id)
    const lens = lent?.(actor.id) ?? null
    // Tracked or by hand, the engine's cine camera focuses by hand at the distance it holds.
    const cut = lens && isCineCamera(lens) && lens.focusMethod === 'manual' ? lens : null
    const rest = lens || !node || actor.projection === 'orthographic' ? null : restOf(actor)
    plane.node.visible = cut !== null || rest !== null
    const color = actor.focusPlaneColor ?? FOCUS_PLANE_COLOR
    if (color !== plane.color) {
      plane.color = color
      plane.material.color.set(color)
    }
    if (cut) {
      const aspect = cut.constrainAspectRatio ? cut.aspect : WIDESCREEN
      poseAt(plane, cut, cut.focusDistance, cut.fov, aspect)
    } else if (rest && node) {
      const tracked = focusMethodOf(actor) === TRACKING ? actor.focusActor : undefined
      const target = tracked ? objectOf(tracked) : null
      const distance = target?.parent
        ? measure(node, target, actor.focusOffset ?? ORIGIN)
        : rest.distance
      poseAt(plane, node, distance, rest.fov, rest.aspect)
    }
  }

  return {
    /**
     * The level drawn: a plane for each camera that asks for one, the others' hidden — kept for the
     * view's life, a camera's plane turned on and off again making none.
     */
    sync(level: Level) {
      asking = level.actors.filter(
        (actor): actor is ActorOf<'camera'> => actor.kind === 'camera' && actor.focusPlane === true,
      )
      for (const plane of planes.values()) plane.node.visible = false
      for (const actor of asking) if (!planes.has(actor.id)) planes.set(actor.id, made())
    },
    /** The cameras that stand for camera actors now — a sequence's cuts as its tab previews them,
     *  by actor —; null for none, each plane its actor's own. */
    lend(lenses: ((actorId: string) => Camera | null) | null) {
      lent = lenses
    },
    /** Before each frame: each plane asked for where its camera focuses now. */
    place() {
      for (const actor of asking) {
        const plane = planes.get(actor.id)
        if (plane) placeOne(actor, plane)
      }
    },
  }
}
