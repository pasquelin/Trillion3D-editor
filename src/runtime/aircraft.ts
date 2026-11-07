import type { Joint, Mesh, SixDofAxis, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { AircraftSettings } from '@/model/level'
import {
  aeroForces,
  axesOf,
  CRUISE_THROTTLE,
  movedThrottle,
  type Stick,
  type Vector,
} from './aerodynamics'
import { rotate } from '@shared/vec3'
import { axisMotor, jointFrame, spinBetween } from './machines'

/**
 * The aeroplane of aircraft mode: ADS's flight model (`aerodynamics.ts`) on the pawn's dynamic
 * body. Its forces are impulses of the frame (`applyImpulse`); its torques, which the engine
 * cannot apply to a body, are three six-DOF motors to the world, one about each axis of the
 * airframe, every axis free — the stand-in for Jolt's `AddTorque` (docs/fr/ecarts-moteur.md).
 */
export type Aircraft = {
  /** One frame of flight: the stick and rudder, and the throttle lever (a rate, −1 to 1). */
  fly(stick: Omit<Stick, 'throttle'>, lever: number, dt: number): void
  /** The lever back where a plane put in the air stands. */
  reset(): void
  dispose(): void
}

const FREE = {
  x: 'free',
  y: 'free',
  z: 'free',
  turnX: 'free',
  turnY: 'free',
  turnZ: 'free',
} satisfies Partial<Record<SixDofAxis, 'free'>>

const TURNS: SixDofAxis[] = ['turnX', 'turnY', 'turnZ']

type Quat = { x: number; y: number; z: number; w: number }

const quatOf = (body: Mesh): Quat => {
  const q = body.getWorldQuaternion()
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}

export function createAircraft(
  engine: Engine,
  world: World,
  body: Mesh,
  frame: AircraftSettings,
): Aircraft {
  let throttle = CRUISE_THROTTLE
  /** The motors, made once the body is simulated, each with its axis in the airframe's own. */
  let motors: { joint: Joint; axis: Vector }[] = []
  let last: Quat | null = null

  const mount = (turn: Quat) => {
    const right = rotate({ x: 1, y: 0, z: 0 }, turn)
    const axes = jointFrame(right, turn)
    motors = TURNS.map((_, at) => {
      const joint = engine.joint.sixDof(body, null, {
        axis: [right.x, right.y, right.z],
        axes: FREE,
      })
      world.physics.add(joint)
      return { joint, axis: axes[at] ?? { x: 0, y: 0, z: 0 } }
    })
  }

  return {
    fly(stick, lever, dt) {
      const physics = body.physics
      if (!physics?._host || dt <= 0) return
      const turn = quatOf(body)
      if (!motors.length) mount(turn)
      const angular = last ? spinBetween(last, turn, dt) : { x: 0, y: 0, z: 0 }
      last = turn
      throttle = movedThrottle(throttle, lever, dt)
      const v = physics.velocity
      const aero = aeroForces(
        frame,
        { ...stick, throttle },
        axesOf(turn),
        { x: v.x, y: v.y, z: v.z },
        angular,
      )
      physics.applyImpulse(aero.force.x * dt, aero.force.y * dt, aero.force.z * dt)
      motors.forEach(({ joint, axis }, at) => {
        const motor = axisMotor(aero.control, aero.damping, angular, rotate(axis, turn))
        joint.motor = motor && { mode: 'velocity', axis: TURNS[at], ...motor }
      })
    },
    reset() {
      throttle = CRUISE_THROTTLE
      last = null
    },
    dispose() {
      for (const { joint } of motors) world.physics.remove(joint)
      motors = []
    },
  }
}
