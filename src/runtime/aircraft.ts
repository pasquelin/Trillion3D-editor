import type { Mesh } from 'trillion3d'
import type { AircraftSettings } from '@/model/level'
import { aeroForces, axesOf, CRUISE_THROTTLE, movedThrottle, type Stick } from './aerodynamics'

/**
 * The aeroplane of aircraft mode: ADS's flight model (`aerodynamics.ts`) on the avatar's dynamic
 * body, its forces and torques handed to the engine each frame (`applyForce`, `applyTorque`, as a
 * body's AddForce and AddTorque), read against the spin the engine publishes (`angularVelocity`).
 */
export type Aircraft = {
  /** One frame of flight: the stick and rudder, and the throttle lever (a rate, −1 to 1). */
  fly(stick: Omit<Stick, 'throttle'>, lever: number, dt: number): void
  /** The lever back where a plane put in the air stands. */
  reset(): void
}

export function createAircraft(body: Mesh, frame: AircraftSettings): Aircraft {
  let throttle = CRUISE_THROTTLE
  return {
    fly(stick, lever, dt) {
      const physics = body.physics
      if (!physics?._host || dt <= 0) return
      const q = body.getWorldQuaternion()
      throttle = movedThrottle(throttle, lever, dt)
      const { x, y, z } = physics.velocity
      const spin = physics.angularVelocity
      const aero = aeroForces(
        frame,
        { ...stick, throttle },
        axesOf({ x: q.x, y: q.y, z: q.z, w: q.w }),
        { x, y, z },
        { x: spin.x, y: spin.y, z: spin.z },
      )
      // Each acts over the frame's simulated time: the same push at any frame rate.
      physics.applyForce(aero.force)
      physics.applyTorque(aero.torque)
    },
    reset() {
      throttle = CRUISE_THROTTLE
    },
  }
}
