import { clamp } from '@shared/numeric'
import type { VehicleSettings } from '@/model/level'
import { DEG } from '@shared/vec3'

/**
 * The arithmetic of the played machines, pure: how AI Desktop Studio's `Vehicle` settings become
 * the engine's car, and how a driver's pedals reach it.
 */

/** What the engine's `vehicle.car` is told, of ADS's settings. */
type CarSpec = {
  drive: VehicleSettings['drive']
  /** ADS's lock, radians, as the engine takes it; a car that does not steer gives a radius. */
  maxSteerAngle?: number
  turnRadius?: number
  suspensionTravel: number
  /** ADS's peak torque, N·m, whatever the body weighs; 0 drives nothing. */
  maxTorque: number
  /** Metres as the wheels are drawn: ADS's sizes on the body's scale, as its wheels stand. */
  wheelRadius: number
  wheelWidth: number
  /** The forward ratios, ADS's: Jolt's own five where the engine starts from a six-speed. */
  gears: readonly number[]
}

/** Jolt's default gearbox, which ADS's `Vehicle` drives with. */
const JOLT_GEARS = Object.freeze([2.66, 1.78, 1.3, 1, 0.74])

/** A lock of nothing, which the engine's angle refuses: a radius no turn reaches. */
const STRAIGHT = 1e6

export function carSpecOf(settings: VehicleSettings, scale: { x: number; y: number }): CarSpec {
  const lock = settings.maxSteerAngle * DEG
  return {
    drive: settings.drive,
    ...(lock > 0 ? { maxSteerAngle: lock } : { turnRadius: STRAIGHT }),
    suspensionTravel: settings.suspensionLength,
    maxTorque: settings.maxTorque,
    // The engine reads a wheel's radius across its height and its width along x (`sizeOf`).
    wheelRadius: settings.wheelRadius * Math.abs(scale.y),
    wheelWidth: settings.wheelWidth * Math.abs(scale.x),
    gears: JOLT_GEARS,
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
