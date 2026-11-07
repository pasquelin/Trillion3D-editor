import type { Vec3 } from '@game'
import type { LoadedModel, Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { isLoadedModel, isMesh } from './actors'
import { ACTOR_ID } from './build'

/**
 * What keeps a camera on an arm off a wall (ADS's `SpringArm`): a ray from the arm's pivot back
 * toward the camera, and how fast the camera comes in and goes out again. One question at a
 * time, its answer read on a later frame.
 *
 * ADS casts a physics sphere that only colliders stop, the subject and the camera ignored. Here
 * the GPU ray query stands in for it — asked every frame, the physics query held the character's
 * steps back and the body stood frozen (docs/fr/ecarts-moteur.md) — so it is told which objects
 * collide, and a scenery piece with no collision (a drone that follows, a beacon, a decorative
 * Hero) never pulls the camera in.
 */

/** ADS's probe radius and safety margin, metres: how far short of a wall the camera stops. */
const PROBE = 0.2
const SAFETY = 0.1
/** ADS's collision lags: seconds to come in to a wall, and to go out again. */
const COLLISION_IN = 0.04
const COLLISION_OUT = 0.25
/** Questions asked of one list of colliders: what a script spawns or a model loads joins the next. */
const COLLIDERS_KEPT = 30

/** Smoothing toward a target over `lag` seconds; 0 reaches it at once. */
export const follow = (lag: number, dt: number) => (lag > 0 ? 1 - Math.exp(-dt / lag) : 1)

/**
 * Whether a compiled model was cooked a collider: a `physics.json` beside its manifest, where the
 * engine's physics reads it. Hero, worn by the player, has none (`scripts/build-hero.ts`). Asked
 * once a model; not one until the answer comes.
 */
const cooked = new WeakMap<LoadedModel, boolean>()
function isCooked(model: LoadedModel): boolean {
  const known = cooked.get(model)
  if (known !== undefined) return known
  cooked.set(model, false)
  void fetch(new URL('physics.json', model.record.base), { method: 'HEAD' })
    .then(response => cooked.set(model, response.ok))
    .catch(() => undefined)
  return false
}

/**
 * What stops an arm, as ADS's physics cast sees it: every mesh that is a body (actors, terrain
 * chunks) and every model actor whose compiled model was cooked a collider, named by its actor's
 * group, which holds that one placement of the model.
 */
function collidersIn(scene: Object3D): Object3D[] {
  const found: Object3D[] = []
  const walk = (object: Object3D) => {
    if (isLoadedModel(object)) {
      const group = object.parent
      // A scatter prop hangs under no actor: its layer's holder is not a collider.
      if (group && typeof group.userData[ACTOR_ID] === 'string' && isCooked(object))
        found.push(group)
      return
    }
    if (isMesh(object) && object.physics !== null) found.push(object)
    for (const child of object.children) walk(child)
  }
  walk(scene)
  return found
}

type ArmProbe = {
  /** Asks how far back from `from` along the unit `back` the way is clear, up to `distance`. */
  ask(from: Vec3, back: Vec3, distance: number): void
  /** The arm's length after `dt` seconds, eased toward `distance` or the wall the probe met. */
  reach(distance: number, dt: number): number
}

/** `subject`, the body the arm follows, is passed by: it never pushes its own camera away. */
export function createArmProbe(engine: Engine, world: World, subject: Object3D | null): ArmProbe {
  let blocked: number | null = null
  let probing = false
  let held: number | null = null
  let colliders: Object3D[] = []
  let asked = 0
  const skip = subject ? [subject] : []
  return {
    ask(from, back, distance) {
      if (probing) return
      probing = true
      if (asked++ % COLLIDERS_KEPT === 0) colliders = collidersIn(world.scene)
      const ray = engine.math.ray(engine.math.vector3(...from), engine.math.vector3(...back))
      world
        .raycast(ray, { objects: colliders, skip, reach: distance })
        .then(hit => (blocked = hit ? Math.max(0, hit.distance - PROBE - SAFETY) : null))
        .catch(() => (blocked = null))
        .finally(() => (probing = false))
    },
    reach(distance, dt) {
      const wanted = blocked === null ? distance : Math.min(distance, blocked)
      const was = held ?? distance
      held = was + (wanted - was) * follow(wanted < was ? COLLISION_IN : COLLISION_OUT, dt)
      return held
    },
  }
}
