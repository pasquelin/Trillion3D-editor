import { rotate, sub, type Quat, type V3 } from '@shared/vec3'

/**
 * What a rectangle dragged across the viewport takes, as screen arithmetic — AI Desktop Studio's
 * `marqueeSelection.ts` and the click rules of `sceneRendererSupport1.ts`, with the projection of
 * the engine's own « select with a box » example. Nothing here touches the engine.
 *
 * Everything is in CSS pixels from the canvas' top-left corner.
 */

export type Point = { x: number; y: number }

export type ScreenBox = { minX: number; minY: number; maxX: number; maxY: number }

/** An actor as the screen sees it. */
export type ScreenBody = { id: string; box: ScreenBox }

/** How far a press may wander and still be a click, in CSS pixels. */
export const CLICK_SLOP = 4

/** Whether a pointer moved by these deltas is still within a click's reach. */
export const withinClick = (deltaX: number, deltaY: number): boolean =>
  Math.hypot(deltaX, deltaY) <= CLICK_SLOP

/** Whether a release ends a click rather than a drag. */
export function wasClick(from: Point | null, to: Point): boolean {
  return from !== null && withinClick(to.x - from.x, to.y - from.y)
}

type Modifiers = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }

/** Either modifier adds and removes: a viewport draws no rows, so it has no range to extend. */
export function extendsSelection(event: Modifiers): boolean {
  return event.shiftKey || event.metaKey || event.ctrlKey
}

/** The box two dragged corners carve out, whichever way the hand went. */
export function boxBetween(from: Point, to: Point): ScreenBox {
  return {
    minX: Math.min(from.x, to.x),
    minY: Math.min(from.y, to.y),
    maxX: Math.max(from.x, to.x),
    maxY: Math.max(from.y, to.y),
  }
}

/**
 * Whether two boxes share any surface at all. TOUCHING takes, as it does in Unity:
 * a marquee that had to swallow a body whole would miss everything larger than itself, and a
 * floor is always larger than itself.
 */
export function boxesTouch(one: ScreenBox, other: ScreenBox): boolean {
  return (
    one.minX <= other.maxX &&
    other.minX <= one.maxX &&
    one.minY <= other.maxY &&
    other.minY <= one.maxY
  )
}

/** The ids a marquee takes, in the order they were handed over — a set of actors has no depth. */
export function idsTouching(marquee: ScreenBox, bodies: Iterable<ScreenBody>): string[] {
  const taken: string[] = []
  for (const body of bodies) if (boxesTouch(marquee, body.box)) taken.push(body.id)
  return taken
}

/** What the camera sees through, and onto how many pixels. */
export type CameraView = {
  position: V3
  quaternion: Quat
  /** Vertical field of view, in degrees. */
  fov: number
  near: number
  /** The height an orthographic camera sees, in metres, its zoom applied: a side view of the
   *  quad layout, whose sizes do not shrink with distance. Absent for a perspective camera. */
  orthographic?: number
  width: number
  height: number
}

/** Where a world point lands on the canvas, or `null` when it is behind the eye. */
export function onScreen(point: V3, view: CameraView): Point | null {
  const inverse = {
    x: -view.quaternion.x,
    y: -view.quaternion.y,
    z: -view.quaternion.z,
    w: view.quaternion.w,
  }
  const eye = rotate(sub(point, view.position), inverse)
  const depth = -eye.z
  if (depth <= view.near) return null
  const half =
    view.orthographic === undefined
      ? Math.tan((view.fov * Math.PI) / 360) * depth
      : view.orthographic / 2
  const aspect = view.width / (view.height || 1)
  return {
    x: (0.5 + eye.x / (2 * half * aspect)) * view.width,
    y: (0.5 - eye.y / (2 * half)) * view.height,
  }
}

/**
 * A world box on the canvas: its eight corners projected and the rectangle round them. `null`
 * when a corner is behind the eye — `project` would flip it, and a body at one's back would fall
 * in the box as surely as one in front.
 */
export function boxOnScreen(min: V3, max: V3, view: CameraView): ScreenBox | null {
  let box: ScreenBox | null = null
  for (let corner = 0; corner < 8; corner++) {
    const at = onScreen(
      {
        x: corner & 1 ? max.x : min.x,
        y: corner & 2 ? max.y : min.y,
        z: corner & 4 ? max.z : min.z,
      },
      view,
    )
    if (!at) return null
    box = box
      ? {
          minX: Math.min(box.minX, at.x),
          minY: Math.min(box.minY, at.y),
          maxX: Math.max(box.maxX, at.x),
          maxY: Math.max(box.maxY, at.y),
        }
      : { minX: at.x, minY: at.y, maxX: at.x, maxY: at.y }
  }
  return box
}

/** An actor as the marquee reads it: its world box, or its origin alone for a group or a light. */
export type ActorExtent = { id: string; bounds: { min: V3; max: V3 } | null; origin: V3 }

/** Every actor on the canvas, leaving out what is behind the eye. */
export function bodiesOnScreen(actors: Iterable<ActorExtent>, view: CameraView): ScreenBody[] {
  const bodies: ScreenBody[] = []
  for (const { id, bounds, origin } of actors) {
    if (bounds) {
      const box = boxOnScreen(bounds.min, bounds.max, view)
      if (box) bodies.push({ id, box })
      continue
    }
    const point = onScreen(origin, view)
    if (point)
      bodies.push({ id, box: { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y } })
  }
  return bodies
}
