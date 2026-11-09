import { clamp } from '@shared/numeric'
import type { VehicleSettings } from '@/model/level'
import { conjugate, cross, DEG, dot, multiply, normalize, rotate, type Quat } from '@shared/vec3'
import type { Vector } from './aerodynamics'

/**
 * The arithmetic of the played machines, pure: how AI Desktop Studio's `Vehicle` settings become
 * the engine's car, how a driver's pedals reach it, and how an aeroplane's torque is handed to the
 * motors that stand for the `AddTorque` the engine lacks (`docs/fr/ecarts-moteur.md`).
 */

/** What the engine's `vehicle.car` is told, of ADS's settings. */
type CarSpec = {
  drive: VehicleSettings['drive']
  /** The full-lock radius the engine reads its steering from, `wheelbase / sin(lock)`. */
  turnRadius: number
  suspensionTravel: number
  /** ADS's peak torque, N·m, whatever the body weighs; the engine takes none at 0, only a ratio. */
  maxTorque?: number
  torquePerKg?: number
  /** Metres as the wheels are drawn: ADS's sizes on the body's scale, as its wheels stand. */
  wheelRadius: number
  wheelWidth: number
}

/** A lock of nothing: a radius so large the engine's `asin(wheelbase / radius)` is nought. */
const STRAIGHT = 1e6

export function carSpecOf(
  settings: VehicleSettings,
  wheelbase: number,
  scale: { x: number; y: number },
): CarSpec {
  const lock = settings.maxSteerAngle * DEG
  return {
    drive: settings.drive,
    turnRadius: lock > 0 && wheelbase > 0 ? wheelbase / Math.sin(lock) : STRAIGHT,
    suspensionTravel: settings.suspensionLength,
    // A cart nobody drives: no torque, which the engine says as a share of nothing per kilogram.
    ...(settings.maxTorque > 0 ? { maxTorque: settings.maxTorque } : { torquePerKg: 0 }),
    // The engine reads a wheel's radius across its height and its width along x (`sizeOf`).
    wheelRadius: settings.wheelRadius * Math.abs(scale.y),
    wheelWidth: settings.wheelWidth * Math.abs(scale.x),
  }
}

/** The engine's pedals and wheel, as `world.controls` `'vehicle'` sets them. */
export type Pedals = { throttle: number; brake: number; steer: number; handbrake: boolean }

/**
 * ADS's pedal: one lever from −1 (back) to 1 (ahead). The engine's car brakes on the back pedal
 * while it still rolls forward and reverses once stopped (`vehicles.cpp`), as ADS's controller
 * does by hand; and the hand brake cuts the throttle, as ADS's does.
 */
export function pedalsOf(asked: number, steer: number, handBrake: boolean): Pedals {
  const lever = clamp(Number.isFinite(asked) ? asked : 0, -1, 1)
  return {
    throttle: handBrake ? 0 : Math.max(0, lever),
    brake: Math.max(0, -lever),
    steer: clamp(Number.isFinite(steer) ? steer : 0, -1, 1),
    handbrake: handBrake,
  }
}

export const samePedals = (one: Pedals, other: Pedals): boolean =>
  one.throttle === other.throttle &&
  one.brake === other.brake &&
  one.steer === other.steer &&
  one.handbrake === other.handbrake

/** The distance between the foremost and the rearmost wheel, along the body's z. */
export const wheelbaseOf = (zs: readonly number[]): number =>
  zs.length ? Math.max(...zs) - Math.min(...zs) : 0

/** Fastest a motor is asked to turn, rad/s: well inside the engine's 20π, never reached. */
export const MOTOR_SPIN = 10

/** Under this many N·m an axis's motor is let off: nothing to apply. */
const IDLE = 1e-3

/** A six-DOF motor on one body axis, or null to let it turn freely. */
type AxisMotor = { target: number; maxForce: number } | null

/**
 * The motor that applies `control − damping × ω` about one axis of the body, IMPLICITLY: it drives
 * the spin toward `control / damping`, where the torque would vanish, with at most the torque the
 * flight model asks for now. Far from that spin it pushes exactly that torque; near it, the solver
 * stops on it instead of overshooting, which a damping read a frame late would do at speed.
 */
export function axisMotor(
  control: Vector,
  damping: number,
  angular: Vector,
  axis: Vector,
): AxisMotor {
  const along = dot(control, axis)
  const spin = dot(angular, axis)
  const torque = Math.abs(along - damping * spin)
  if (torque < IDLE) return null
  const target =
    damping > 0 ? clamp(along / damping, -MOTOR_SPIN, MOTOR_SPIN) : Math.sign(along) * MOTOR_SPIN
  return { target, maxForce: torque }
}

/** The engine's `normalTo`: a unit vector square to `axis`, for an axis nearly the world's up. */
const normalTo = ({ x, y, z }: Vector): Vector =>
  normalize(Math.abs(x) < 0.9 ? { x: 0, y: z, z: -y } : { x: -z, y: 0, z: x })

/**
 * The frame a six-DOF joint to the world takes when made along `axis` (the engine's
 * `jointFrames.ts`): x on it, y the world's up squared to it, z = x × y — in the body's own axes
 * (`turn` being its world turn then), since the joint keeps that frame on the body as it turns.
 */
export function jointFrame(axis: Vector, turn: Quat): [Vector, Vector, Vector] {
  const x = normalize(axis)
  const rise = x.y
  const y =
    Math.abs(rise) > 0.99
      ? normalTo(x)
      : normalize({ x: -rise * x.x, y: 1 - rise * x.y, z: -rise * x.z })
  const back = conjugate(turn)
  return [rotate(x, back), rotate(y, back), rotate(cross(x, y), back)]
}

/**
 * The spin that turns `from` into `to` over `dt` seconds, world axes, rad/s: what the poses the
 * frames draw say of a body's angular velocity, which the engine does not publish.
 */
export function spinBetween(from: Quat, to: Quat, dt: number): Vector {
  if (dt <= 0) return { x: 0, y: 0, z: 0 }
  // r = to · from⁻¹, taken the short way round.
  const { x: rx, y: ry, z: rz, w: rw } = multiply(to, conjugate(from))
  const sign = rw < 0 ? -1 : 1
  const s = Math.hypot(rx, ry, rz)
  if (s < 1e-12) return { x: 0, y: 0, z: 0 }
  const angle = 2 * Math.atan2(s, Math.abs(rw))
  const k = (sign * angle) / (s * dt)
  return { x: rx * k, y: ry * k, z: rz * k }
}
