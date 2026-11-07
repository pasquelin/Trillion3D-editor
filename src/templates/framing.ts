import type { Level, Vec3 } from '@/model/level'

const BACK_OFF = 2.5

/** The editor's view from a camera's place, a few metres behind it so the camera shows. */
export function standBack(position: Vec3, target: Vec3): NonNullable<Level['editorCamera']> {
  const back = position.map((value, axis) => value - (target[axis] ?? 0))
  const length = Math.hypot(...back) || 1
  const [x, y, z] = position.map((value, axis) => value + ((back[axis] ?? 0) / length) * BACK_OFF)
  return { position: [x ?? 0, y ?? 0, z ?? 0], target }
}
