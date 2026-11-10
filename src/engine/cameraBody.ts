import type { Object3D } from 'trillion3d'
import type { Engine } from './loadEngine'
import { asMarker, shadowless, solid } from './markerPaint'

// AI Desktop Studio's `cameraBody` (`engines/scene/threeFactory.ts`), on the engine's meshes.

/** Metres. A camera about the size of a hand, so it neither hides the set nor disappears in it. */
export const CAMERA_BODY = { width: 0.24, height: 0.2, depth: 0.36 }
/** The hood at the end of the lens: its widest radius, its depth, how far ahead of the body. */
const HOOD = { radius: 0.1, depth: 0.05, ahead: 0.16 }
/** How far ahead of its centre the camera reaches, at its hood, and how wide that front is. */
export const CAMERA_FRONT = {
  reach: CAMERA_BODY.depth / 2 + HOOD.ahead + HOOD.depth / 2,
  radius: HOOD.radius,
}

/** Every body built, to be found again under the level when the theme changes. */
const built = new WeakSet<Object3D>()

/**
 * A film camera: a body, a lens down its line of sight, and a magazine on top. It faces −Z, which
 * is where a camera looks, so the lens says which way the shot goes.
 */
export function cameraBody(engine: Engine, fill: string, edge: string): Object3D {
  const g = engine.geometry
  const body = asMarker(engine.object.group())

  const shell = solid(
    engine,
    g.box(CAMERA_BODY.width, CAMERA_BODY.height, CAMERA_BODY.depth),
    fill,
    edge,
  )

  const lens = solid(engine, g.cylinder(0.06, 0.075, 0.16, 16), fill, edge)
  // Laid down the depth axis: a cylinder is born standing up the Y axis.
  lens.rotation.x = Math.PI / 2
  lens.position.z = -CAMERA_BODY.depth / 2 - 0.06

  const hood = solid(engine, g.cylinder(HOOD.radius, 0.085, HOOD.depth, 16), fill, edge)
  hood.rotation.x = Math.PI / 2
  hood.position.z = -CAMERA_BODY.depth / 2 - HOOD.ahead

  const magazine = solid(engine, g.cylinder(0.09, 0.09, 0.05, 16), fill, edge)
  // Standing on its edge across the body, which is how a film magazine sits.
  magazine.rotation.z = Math.PI / 2
  magazine.position.set(0, CAMERA_BODY.height / 2 + 0.06, 0.04)

  body.add(shell, lens, hood, magazine)
  built.add(body)
  return shadowless(body)
}

/**
 * Every camera body under `root` built again in the theme's tokens, as ADS repaints its markers
 * on a palette change (`onPaletteChanged`): their frame wears two of them.
 */
export function repaintCameraBodies(engine: Engine, root: Object3D, fill: string, edge: string) {
  const worn: Object3D[] = []
  root.traverse(node => {
    if (built.has(node)) worn.push(node)
  })
  for (const old of worn) {
    const parent = old.parent
    if (!parent) continue
    const body = cameraBody(engine, fill, edge)
    body.visible = old.visible
    parent.add(body)
    old.removeFromParent()
  }
}
