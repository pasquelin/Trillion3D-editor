import type { ActorOf } from '@/model/level'
import { DEG } from '@shared/vec3'

/** The ground a hemisphere light bounces up: a warm earth rather than the engine's black. */
const HEMISPHERE_GROUND = '#3a3226'

/** What a light actor sets on its engine light beside its colour: made with, then written in place. */
export function lightValues(actor: ActorOf<'light'>) {
  const reaches = actor.light === 'point' || actor.light === 'spot' || actor.light === 'rectArea'
  const outer = actor.angle ?? 30
  return {
    intensity: actor.intensity,
    castShadow: actor.castShadow,
    ...(reaches ? { distance: actor.distance ?? 0 } : {}),
    ...(actor.light === 'spot'
      ? {
          outerConeAngle: outer * DEG,
          innerConeAngle: Math.min(actor.innerAngle ?? outer * 0.6, outer) * DEG,
        }
      : {}),
  }
}

/** Everything the editor makes a light actor's engine light with, before its engine fields: what
 *  Details shows on a row nothing has set. */
export function lightParameters(actor: ActorOf<'light'>) {
  const values = { color: actor.color, ...lightValues(actor) }
  return actor.light === 'hemisphere' ? { ...values, groundColor: HEMISPHERE_GROUND } : values
}
