import { clamp } from '@shared/numeric'
import type { AircraftSettings } from '@/model/level'
import { DEG, add, dot, length, scale, sub } from '@shared/vec3'

/**
 * AI Desktop Studio's flight model (`src/game/physics/aerodynamics.ts`, MIT), number for number:
 * the forces on an airframe moving through still air. Pure, so the aeroplane template flies the
 * same here as there whatever pushes the body.
 */

export type Vector = { x: number; y: number; z: number }

/** What the pilot holds, each between −1 and 1 — throttle between 0 and 1. */
export type Stick = { throttle: number; pitch: number; roll: number; yaw: number }

/** A body's three axes in the world: forward is its −Z, right its +X, up its +Y. */
type Axes = { forward: Vector; right: Vector; up: Vector }

/**
 * Newtons and newton-metres, world frame. `torque` is ADS's whole torque, `control − damping × ω`:
 * the surfaces and the airframe's stability, less the damping the spin meets, a coefficient in
 * N·m per rad/s that a controller may apply implicitly (`aircraft.ts`).
 */
type Aero = { force: Vector; torque: Vector; control: Vector; damping: number }

const AIR_DENSITY = 1.225

/** The lift a wing gives level, and how much more per radian of attack — a cambered wing. */
const LIFT_AT_LEVEL = 0.3
const LIFT_PER_RADIAN = 5

/** How much of the lift comes back as drag. */
const INDUCED_DRAG = 0.05

/** Torque per unit of dynamic pressure, wing and lever, for a full stick — and for a radian off. */
const CONTROL = 0.12
const STABILITY = 0.4

/** Per unit of lever DIVIDED BY SPEED: real damping is linear in v, never in v². */
const DAMPING = 2.4

/** The axes a quaternion turns the basis into: the columns of its matrix, forward negated. */
export function axesOf(q: { x: number; y: number; z: number; w: number }): Axes {
  const { x, y, z, w } = q
  return {
    right: { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) },
    up: { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) },
    forward: {
      x: -2 * (x * z + w * y),
      y: -2 * (y * z - w * x),
      z: -(1 - 2 * (x * x + y * y)),
    },
  }
}

/**
 * The lift a wing gives at that angle: linear up to the stall, then falling away to nothing at
 * twice the stall angle, the sign kept — a wing flying upside down lifts the wrong way.
 */
export function liftCoefficient(attack: number, stall: number): number {
  const most = LIFT_AT_LEVEL + LIFT_PER_RADIAN * stall
  const linear = clamp(LIFT_AT_LEVEL + LIFT_PER_RADIAN * attack, -most, most)
  const past = Math.abs(attack) - stall
  if (past <= 0) return linear
  return linear * clamp(1 - past / stall, 0, 1)
}

/**
 * Thrust along the nose, lift across the airflow, drag against it, and the control surfaces'
 * torque with the airframe's own stability and damping. The torques only bite with air over the
 * surfaces: a plane standing still answers no stick.
 */
export function aeroForces(
  frame: AircraftSettings,
  stick: Stick,
  axes: Axes,
  linear: Vector,
  angular: Vector,
): Aero {
  const { forward, right, up } = axes
  const thrust = scale(forward, frame.maxThrust * clamp(stick.throttle, 0, 1))
  const speed = length(linear)
  if (speed === 0) return { force: thrust, torque: zero(), control: zero(), damping: 0 }

  const ahead = dot(linear, forward)
  const attack = Math.atan2(-dot(linear, up), ahead)
  const slip = Math.atan2(dot(linear, right), ahead)
  const pressure = 0.5 * AIR_DENSITY * speed * speed * frame.wingArea
  const lift = liftCoefficient(attack, frame.stallAngle * DEG)
  const along = scale(linear, 1 / speed)
  // Lift stands square to the air, in the plane the wings' up makes with it.
  const across = sub(up, scale(along, dot(up, along)))
  const acrossLength = length(across)
  const lifting = acrossLength === 0 ? 0 : (pressure * lift) / acrossLength
  const dragging = pressure * (frame.drag + INDUCED_DRAG * lift * lift)
  const force = add(thrust, sub(scale(across, lifting), scale(along, dragging)))

  const lever = pressure * Math.sqrt(frame.wingArea)
  const pitch = CONTROL * frame.agility * clamp(stick.pitch, -1, 1) - STABILITY * attack
  const roll = CONTROL * frame.agility * clamp(stick.roll, -1, 1)
  const yaw = -(CONTROL * frame.agility * clamp(stick.yaw, -1, 1)) - STABILITY * slip
  const damping = (lever / speed) * DAMPING
  const control = {
    x: lever * (pitch * right.x + roll * forward.x + yaw * up.x),
    y: lever * (pitch * right.y + roll * forward.y + yaw * up.y),
    z: lever * (pitch * right.z + roll * forward.z + yaw * up.z),
  }
  const torque = sub(control, scale(angular, damping))
  return { force, torque, control, damping }
}

const zero = (): Vector => ({ x: 0, y: 0, z: 0 })

/** How much of the throttle a second of holding the lever moves — four seconds lever to lever. */
const THROTTLE_RATE = 0.25

/** Where the throttle stands when a plane is put in the air rather than on a runway. */
export const CRUISE_THROTTLE = 0.6

/** The throttle lever after `dt` seconds of pushing it at `lever` (−1 to 1), held to 0–1. */
export const movedThrottle = (throttle: number, lever: number, dt: number): number =>
  clamp(throttle + lever * THROTTLE_RATE * dt, 0, 1)
