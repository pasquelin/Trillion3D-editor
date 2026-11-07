import { DEG } from '@shared/vec3'
import type { Clip, PasteGizmo } from './region'

/**
 * Where the gizmo lays the clip, and back: a clip sample (u, v) to the world and a world point to
 * the clip, turned by `yaw` about the vertical as the editor turns a node (rotation Y), stretched
 * by `scale` along the clip's own axes. Apart from the sculpt tools: the viewport's gizmo draws
 * the clip with it, and loads before any tool runs.
 */
export function gizmoFrame(clip: Clip, gizmo: PasteGizmo) {
  const angle = gizmo.yaw * DEG
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const along = { x: clip.step.x * gizmo.scale.x, z: clip.step.z * gizmo.scale.z }
  const middle = { u: (clip.width - 1) / 2, v: (clip.height - 1) / 2 }
  return {
    toWorld(u: number, v: number): { x: number; z: number } {
      const lx = (u - middle.u) * along.x
      const lz = (v - middle.v) * along.z
      return { x: gizmo.x + lx * cos + lz * sin, z: gizmo.z - lx * sin + lz * cos }
    },
    toClip(x: number, z: number): { u: number; v: number } {
      const dx = x - gizmo.x
      const dz = z - gizmo.z
      const lx = dx * cos - dz * sin
      const lz = dx * sin + dz * cos
      return {
        u: along.x !== 0 ? lx / along.x + middle.u : NaN,
        v: along.z !== 0 ? lz / along.z + middle.v : NaN,
      }
    },
  }
}
