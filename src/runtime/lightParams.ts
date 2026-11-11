import type { ActorOf } from '@/model/level'
import { DEG } from '@shared/vec3'

/** The ground a hemisphere light bounces up: a warm earth rather than the engine's black. */
const HEMISPHERE_GROUND = '#3a3226'

/** What the editor writes by name on a light actor's engine light, under its engine fields
 *  (`writeOverrides`): what Details shows on a row nothing has set. */
export function lightParameters(actor: ActorOf<'light'>) {
  const reaches = actor.light === 'point' || actor.light === 'spot' || actor.light === 'rectArea'
  const outer = actor.angle ?? 30
  const values = {
    color: actor.color,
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
  return actor.light === 'hemisphere' ? { ...values, groundColor: HEMISPHERE_GROUND } : values
}
