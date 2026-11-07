import type { Vec3 } from '@game'
import { componentsOf, type ActorCore } from './actors'
import { DEG } from '@shared/vec3'
import { oscillate, oscillatorOf, rotatorSpeed, spin } from './components'

/**
 * The built-in components, run each frame: a rotator turns its actor at its speed (deg/s per
 * axis), an oscillator swings it around where it started. Several oscillators on one actor add.
 */
export function createMotion(cores: Iterable<ActorCore>) {
  const moving = [...cores].flatMap(core => {
    const rotators = componentsOf(core, 'rotator').map(rotatorSpeed)
    const oscillators = componentsOf(core, 'oscillator').map(oscillatorOf)
    return rotators.length || oscillators.length ? [{ core, rotators, oscillators }] : []
  })

  return {
    step(dt: number, time: number) {
      for (const { core, rotators, oscillators } of moving) {
        if (!core.alive) continue
        const { rotation, position } = core.object
        for (const speed of rotators) {
          const [x, y, z] = spin([rotation.x / DEG, rotation.y / DEG, rotation.z / DEG], speed, dt)
          rotation.set(x * DEG, y * DEG, z * DEG)
        }
        if (!oscillators.length) continue
        let at: Vec3 = core.start
        for (const { offset, period } of oscillators) at = oscillate(at, offset, period, time)
        position.set(...at)
      }
    },
  }
}
