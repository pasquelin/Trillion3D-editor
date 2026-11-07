import type { TransformControlsOptions } from 'trillion3d'
import { GIZMO_CUBE_SCALE, GIZMO_TIP_SCALE, GIZMO_TIP_WIDTH } from './gizmoSize'

/** The editor's thin handles: a shaft of 0.022 gizmo units against the engine's 0.04. */
const GIZMO_THICKNESS = 0.55

/**
 * The look of three's `TransformControls`, which ADS draws, on the engine's handles (in place of
 * the engine's default look): an arrow and a scale arm on each side of an axis, plane squares in
 * scale mode too, tips and cubes at three's proportions (`gizmoSize.ts`), and three's colours —
 * pure axes, the handle under the pointer yellow with the axes a plane square moves along. The
 * centre cube stays off-white: three's is a white at a quarter opacity, which the engine's opaque
 * handles cannot draw.
 */
export const GIZMO_STYLE = {
  thickness: GIZMO_THICKNESS,
  tipScale: GIZMO_TIP_SCALE,
  tipWidth: GIZMO_TIP_WIDTH,
  cubeScale: GIZMO_CUBE_SCALE,
  bothSides: true,
  scalePlanes: true,
  colors: { x: 0xff0000, y: 0x00ff00, z: 0x0000ff, center: 0xe6e8ee, active: 0xffff00 },
} satisfies TransformControlsOptions
