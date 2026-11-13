import type { Camera, Vector3, ViewRect, World } from 'trillion3d'

/**
 * One view of a world as the editor drives it: the camera on screen — the editor's own eye, or
 * what stands in for it a while (the flat projection, a side of the quad layout, a sequence's
 * camera cut) —, the point it looks at, and the rectangle of the world's canvas it is drawn over
 * (none for a view drawn into a canvas of its own). The world's own view is one (`worldSight`); a
 * view added into another canvas is another (`viewport.ts`, `addView`).
 */
export type Sight = {
  camera: Camera
  /** What the view looks at: what an orbit turns around and a pan carries along. */
  readonly target: Vector3
  readonly viewport: ViewRect | undefined
  invalidate(): void
}

/** The world's own view as a sight: its camera, its controller's target, its main rectangle. */
export const worldSight = (world: World): Sight => ({
  get camera() {
    return world.camera
  },
  set camera(camera: Camera) {
    world.camera = camera
  },
  get target() {
    return world.controls.target
  },
  get viewport() {
    return world.viewport
  },
  invalidate: () => world.invalidate(),
})
