import type { Camera } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf } from '@/model/level'

/**
 * A camera actor's optics — its projection, field of view or orthographic height, near and far
 * distances, zoom — on the engine camera a view draws through.
 * Shared by the camera panes of the editor and by the game's camera, so both frame alike.
 */

/** Metres an orthographic view shows top to bottom when the actor says none. */
export const ORTHO_HEIGHT = 10

/** The engine's own optics where the actor leaves them unset (`camera.perspective`). */
const NEAR = 0.1
const FAR = 2000

export type Lens = {
  projection: 'perspective' | 'orthographic'
  fov: number
  near: number
  far: number
  zoom: number
  /** Half the orthographic height: the box's top, its bottom the opposite. */
  halfHeight: number
}

export const lensOf = (actor: ActorOf<'camera'>): Lens => ({
  projection: actor.projection ?? 'perspective',
  fov: actor.fov,
  near: actor.near ?? NEAR,
  far: actor.far ?? FAR,
  zoom: actor.zoom ?? 1,
  halfHeight: (actor.orthoHeight ?? ORTHO_HEIGHT) / 2,
})

/** The optics written on `camera`, each only when it differs (a write redraws the frame). */
export function applyLens(camera: Camera, lens: Lens): void {
  const optics: [keyof Pick<Camera, 'fov' | 'near' | 'far' | 'zoom' | 'top' | 'bottom'>, number][] =
    [
      ['fov', lens.fov],
      ['near', lens.near],
      ['far', lens.far],
      ['zoom', lens.zoom],
    ]
  if (lens.projection === 'orthographic')
    optics.push(['top', lens.halfHeight], ['bottom', -lens.halfHeight])
  for (const [optic, value] of optics) if (camera[optic] !== value) camera[optic] = value
}

/**
 * The camera to draw `lens` through: `current` when its projection is the lens's, else a new one
 * of the lens's projection standing where `current` stands. The engine's projection is fixed at
 * creation (`Camera.projection`), so a change of it is a new camera.
 */
export function cameraFor(engine: Engine, current: Camera, lens: Lens): Camera {
  if (current.projection === lens.projection) {
    applyLens(current, lens)
    return current
  }
  const made =
    lens.projection === 'orthographic'
      ? engine.camera.orthographic({ near: lens.near, far: lens.far })
      : engine.camera.perspective({ fov: lens.fov, near: lens.near, far: lens.far })
  made.position.copy(current.position)
  made.quaternion.copy(current.quaternion)
  made.aspect = current.aspect
  applyLens(made, lens)
  return made
}
