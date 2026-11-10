import type { Camera, CameraPostProcessSettings } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf, JsonValue } from '@/model/level'

/**
 * A camera actor's optics — its projection, field of view or orthographic height, near and far
 * distances, zoom, overscan, the shape its picture keeps — and its own post-process, on the engine
 * camera a view draws through.
 * Shared by the camera panes of the editor and by the game's camera, so both frame alike.
 */

/** Metres an orthographic view shows top to bottom when the actor says none. */
export const ORTHO_HEIGHT = 10

/** The engine's own optics where the actor leaves them unset (`camera.perspective`). */
const NEAR = 0.1
const FAR = 2000
/** The shape a constrained picture keeps when the actor names none: 16:9. */
export const WIDESCREEN = 16 / 9

export type Lens = {
  projection: 'perspective' | 'orthographic'
  fov: number
  near: number
  far: number
  zoom: number
  /** Half the orthographic height: the box's top, its bottom the opposite. */
  halfHeight: number
  /** How much wider than its field it draws (`Camera.overscan`). */
  overscan: number
  /** The shape its picture keeps, black bars around it (`Camera.constrainAspectRatio`); null takes
   *  the shape it is drawn over. */
  aspect: number | null
  /** Its own post-process over the world's, and how much of it the view takes; null sets none. */
  post: Readonly<Record<string, JsonValue>> | null
  postWeight: number
}

export const lensOf = (actor: ActorOf<'camera'>): Lens => ({
  projection: actor.projection ?? 'perspective',
  fov: actor.fov,
  near: actor.near ?? NEAR,
  far: actor.far ?? FAR,
  zoom: actor.zoom ?? 1,
  halfHeight: (actor.orthoHeight ?? ORTHO_HEIGHT) / 2,
  overscan: actor.overscan ?? 0,
  aspect: actor.constrainAspectRatio ? (actor.aspectRatio ?? WIDESCREEN) : null,
  post: actor.postProcess ?? null,
  postWeight: actor.postProcessWeight ?? 1,
})

/** What a lens holds beside its optics when it is no camera actor's: the editor's own eye. */
export const BARE_LENS: Pick<Lens, 'overscan' | 'aspect' | 'post' | 'postWeight'> = {
  overscan: 0,
  aspect: null,
  post: null,
  postWeight: 1,
}

/** The post-process last handed to each camera: one held the same is not written again, a write
 *  being checked whole and redrawing. */
const handed = new WeakMap<Camera, Lens['post']>()

function applyPost(camera: Camera, lens: Lens): void {
  if (camera.postProcessBlendWeight !== lens.postWeight)
    camera.postProcessBlendWeight = lens.postWeight
  // A camera never handed one holds none of ours: nothing to write while there is none to give.
  const held = handed.get(camera) ?? (camera.postProcessSettings === null ? null : undefined)
  if (held === lens.post) return
  handed.set(camera, lens.post)
  try {
    // Its fields were checked against the engine's schema as they were written
    // (`camera.setPostProcess`); the engine checks them whole again here.
    camera.postProcessSettings = lens.post as CameraPostProcessSettings | null
  } catch {
    // Only a hand-written file gets here: the view keeps the world's look, and the next edit,
    // checked, is handed again.
    camera.postProcessSettings = null
  }
}

/** The optics written on `camera`, each only when it differs (a write redraws the frame). */
export function applyLens(camera: Camera, lens: Lens): void {
  const optics: [
    keyof Pick<Camera, 'fov' | 'near' | 'far' | 'zoom' | 'overscan' | 'aspect' | 'top' | 'bottom'>,
    number,
  ][] = [
    ['fov', lens.fov],
    ['near', lens.near],
    ['far', lens.far],
    ['zoom', lens.zoom],
    ['overscan', lens.overscan],
  ]
  if (lens.projection === 'orthographic')
    optics.push(['top', lens.halfHeight], ['bottom', -lens.halfHeight])
  // A constrained picture keeps its own shape; free, the view writes the shape it is drawn over.
  if (lens.aspect !== null) optics.push(['aspect', lens.aspect])
  for (const [optic, value] of optics) if (camera[optic] !== value) camera[optic] = value
  const constrained = lens.aspect !== null
  if (camera.constrainAspectRatio !== constrained) camera.constrainAspectRatio = constrained
  applyPost(camera, lens)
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
