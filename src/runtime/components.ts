import type { Vec3 } from '@game'
import type { Component, JsonValue } from '@/model/level'

/**
 * The built-in components' arithmetic, and the trigger test: pure functions, so the rules a
 * level relies on are tested without an engine.
 */

function vec3Of(value: JsonValue | undefined, fallback: Vec3): Vec3 {
  if (typeof value === 'number' && Number.isFinite(value)) return [0, value, 0]
  if (!Array.isArray(value) || value.length !== 3) return fallback
  const [x, y, z] = value.map(Number)
  return [x, y, z].every(Number.isFinite) ? [x ?? 0, y ?? 0, z ?? 0] : fallback
}

/** A rotator's speed in degrees per second per axis; a bare number turns around Y. */
export const rotatorSpeed = (component: Component): Vec3 =>
  vec3Of(component.props.speed, [0, 90, 0])

export function oscillatorOf(component: Component): { offset: Vec3; period: number } {
  const period = Number(component.props.period)
  return {
    offset: vec3Of(component.props.offset, [0, 1, 0]),
    period: Number.isFinite(period) && period > 0 ? period : 2,
  }
}

/** Euler angles in degrees after turning at `speed` deg/s for `dt` seconds, kept in [-180, 180). */
export function spin(rotation: Vec3, speed: Vec3, dt: number): Vec3 {
  const wrap = (angle: number) => ((((angle + 180) % 360) + 360) % 360) - 180
  return [
    wrap(rotation[0] + speed[0] * dt),
    wrap(rotation[1] + speed[1] * dt),
    wrap(rotation[2] + speed[2] * dt),
  ]
}

/** Where an oscillator puts its actor at `time`: `start + offset × sin(2πt / period)`. */
export function oscillate(start: Vec3, offset: Vec3, period: number, time: number): Vec3 {
  const s = Math.sin((2 * Math.PI * time) / period)
  return [start[0] + offset[0] * s, start[1] + offset[1] * s, start[2] + offset[2] * s]
}

/** Whether a point of the trigger's own frame is inside its box of half sizes `extent`. */
export const insideBox = (local: Vec3, extent: Vec3): boolean =>
  Math.abs(local[0]) <= extent[0] &&
  Math.abs(local[1]) <= extent[1] &&
  Math.abs(local[2]) <= extent[2]

/** What a trigger's volume is, by its shape: a box, a ball, or an upright capsule. */
export type TriggerVolume = {
  shape?: 'box' | 'sphere' | 'capsule'
  extent: Vec3
  radius?: number
  halfHeight?: number
}

/** Whether a point of the trigger's own frame is inside its volume. */
export function insideTrigger(local: Vec3, volume: TriggerVolume): boolean {
  const radius = volume.radius ?? 1
  const [x, y, z] = local
  if (volume.shape === 'sphere') return x * x + y * y + z * z <= radius * radius
  if (volume.shape === 'capsule') {
    // The nearest point of its axis, a segment along Y between the centres of its round ends.
    const half = volume.halfHeight ?? 1
    const along = Math.max(-half, Math.min(half, y))
    return x * x + (y - along) ** 2 + z * z <= radius * radius
  }
  return insideBox(local, volume.extent)
}

/** The points of a standing body a trigger tests: its feet, middle and head, from the feet up. */
export function bodySamples(feet: Vec3, height: number): Vec3[] {
  const [x, y, z] = feet
  return [
    [x, y + 0.1, z],
    [x, y + height / 2, z],
    [x, y + height - 0.1, z],
  ]
}

/** Metres from a point to a standing body's axis, from its feet to `height` above them. */
export function distanceToBody(point: Vec3, feet: Vec3, height: number): number {
  const dy = point[1] < feet[1] ? feet[1] - point[1] : Math.max(0, point[1] - (feet[1] + height))
  return Math.hypot(point[0] - feet[0], dy, point[2] - feet[2])
}
