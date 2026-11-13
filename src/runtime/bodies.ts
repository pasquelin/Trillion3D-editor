import type { Object3D, PhysicsBodyOptions } from 'trillion3d'
import type { Actor, ActorOf } from '@/model/level'
import { isMesh } from './actors'

/**
 * A mesh actor as a body of the world's physics: its Physics and Mass from the Details panel,
 * then any engine body option the level carries (`actor.engine.physics`: shape, friction,
 * restitution, damping, collision…), which the engine checks itself.
 */

export function bodyOptionsOf(actor: ActorOf<'mesh'>): PhysicsBodyOptions | null {
  if (actor.physics === 'none') return null
  return {
    type: actor.physics,
    ...(actor.mass !== undefined ? { mass: actor.mass } : {}),
    ...actor.engine?.physics,
  }
}

/**
 * Makes the body. A dynamic body must be a child of the scene itself (the engine refuses one
 * nested, `PHYSICS_NESTED`): it moves there first, keeping where it stands.
 */
export function makeBody(scene: Object3D, object: Object3D, actor: Actor): void {
  if (actor.kind !== 'mesh' || !isMesh(object)) return
  const options = bodyOptionsOf(actor)
  if (!options) return
  if (options.type === 'dynamic' && object.parent !== scene) scene.attach(object)
  object.physics = options
}
