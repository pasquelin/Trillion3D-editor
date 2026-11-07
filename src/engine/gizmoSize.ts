import type { Box3, Camera, Vector3 } from 'trillion3d'

// AI Desktop Studio's `engines/scene/gizmoSize.ts`. Its handles are three's `TransformControls`,
// so the size is reckoned in three's units, as ADS reckons it, and only then turned into the
// engine's share of the canvas height (`handleShareOf`): that is what puts the editor's handles on
// screen where ADS's stand.

// How big the transform handles are allowed to be: never wider than what they hold.
// `TransformControls` keeps them one SCREEN size however far the camera stands, which puts a
// small object inside a gizmo several times its width. The cap is what makes them follow it.

/**
 * three's own, from `TransformControls.updateMatrixWorld` — copied rather than approximated:
 * a scale derived any other way would put the cap somewhere other than where ADS's handles are.
 */
export function screenFactor(camera: Camera, from: Vector3, at: Vector3): number {
  if (camera.projection === 'orthographic') {
    return (camera.top - camera.bottom) / camera.zoom
  }

  return (
    at.distanceTo(from) * Math.min((1.9 * Math.tan((Math.PI * camera.fov) / 360)) / camera.zoom, 7)
  )
}

/**
 * Half the diagonal of what is held, markers included — a camera and a lamp wear their body, in
 * ADS as here — or 0 for a node with no geometry: an empty group.
 */
export function heldRadius(box: Box3, into: Vector3): number {
  return box.isEmpty() ? 0 : box.getSize(into).length() / 2
}

/**
 * How far the OUTERMOST handle of each mode reaches, in the gizmo's own space. Read off
 * `TransformControls`: the arrows and the scale boxes sit at 0.5, the rotation's outer ring is a
 * `CircleGeometry( 0.75, 1 )`. Taking them for 1 — which nothing there is — left the handles a
 * quarter short of what they were meant to wrap.
 */
const REACH: Record<GizmoMode, number> = { translate: 0.5, rotate: 0.75, scale: 0.5 }

export type GizmoMode = 'translate' | 'rotate' | 'scale'

/**
 * The size to give the gizmo so its outermost handle lands on the radius of what it holds.
 * `TransformControls` scales by `factor * size / 4`, so that handle stands at
 * `factor * size / 4 * REACH` — and this inverts it.
 *
 * A radius of zero means nothing was measured: an empty group has no box, and its handles keep
 * the preferred size rather than collapsing to nothing.
 */
export function gizmoSizeFor(
  preferred: number,
  radius: number,
  factor: number,
  mode: GizmoMode,
): number {
  if (radius <= 0 || factor <= 0) return preferred
  return Math.min(preferred, (4 * radius) / (REACH[mode] * factor))
}

/** Where the outermost handle of a mode lands, for a size and a factor. What the cap aims at. */
export function gizmoReachOf(size: number, factor: number, mode: GizmoMode): number {
  return ((factor * size) / 4) * REACH[mode]
}

/**
 * The engine's tips and scale cubes at three's proportions. three's arrow is a shaft to 0.5 and a
 * cone to 0.6, a tip a sixth of it; the engine's tip is a fifth of its arrow, so 5/6 of it ends
 * the shaft where three's ends — on the radius the cap aims at.
 */
export const GIZMO_TIP_SCALE = 5 / 6

/**
 * The three length the engine's unit handle stands for, with `GIZMO_TIP_SCALE`: an arrow to its
 * point, 0.6, and a scale arm to the far face of its cube, 0.58; a ring is three's axis rings,
 * 0.5 — the outer screen ring at 0.75 has no counterpart in the engine, and the cap still aims at
 * it, so the rings land where ADS's do. Its plane squares (0.15 at 0.15) are then the engine's own.
 */
const ENGINE_UNIT: Record<GizmoMode, number> = { translate: 0.6, rotate: 0.5, scale: 0.58 }

/** three's cone is 0.04 wide at its base; the engine's, half its length, would be 0.05. */
export const GIZMO_TIP_WIDTH = 0.8

/**
 * three's scale cube is 0.08, from 0.5 to 0.58: the engine's (a tip long) at this share ends its
 * shaft at 0.5, where three's ends.
 */
export const GIZMO_CUBE_SCALE = 0.08 / (ENGINE_UNIT.scale * 0.2 * GIZMO_TIP_SCALE)

/**
 * The share of the canvas height that draws the engine's handles where three draws them at
 * `size`: three scales its gizmo by `factor * size / 4`, the engine draws a unit handle `share` of
 * the view's height long, `height` being that height in world units where the handles stand.
 */
export function handleShareOf(
  size: number,
  factor: number,
  mode: GizmoMode,
  height: number,
): number {
  return (((factor * size) / 4) * ENGINE_UNIT[mode]) / height
}

/**
 * The view's height in world units at `at`, seen from `from` looking along `ahead`: what the
 * engine's share is a share of. Read at the depth along the view, as the engine reads it — three
 * reads the distance, which `screenFactor` keeps.
 */
export function viewHeightAt(camera: Camera, from: Vector3, ahead: Vector3, at: Vector3): number {
  if (camera.projection === 'orthographic') return (camera.top - camera.bottom) / camera.zoom
  const depth = Math.max(ahead.dot(at) - ahead.dot(from), camera.near)
  return (2 * depth * Math.tan((Math.PI * camera.fov) / 360)) / camera.zoom
}
