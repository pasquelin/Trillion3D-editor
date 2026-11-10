import { clamp } from '@shared/numeric'

/** The arithmetic of the played machines, pure: how a driver's pedals reach the engine's car. */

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
