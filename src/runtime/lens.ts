import type { Camera, CameraPostProcessSettings } from 'trillion3d'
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

/**
 * The camera's fields a lens sets, by the engine's names, in the order they are written: its
 * projection first, switched in place, the views drawn through it following from the next image.
 */
export const lensFields = (lens: Lens) => ({
  projection: lens.projection,
  fov: lens.fov,
  near: lens.near,
  far: lens.far,
  zoom: lens.zoom,
  overscan: lens.overscan,
  ...(lens.projection === 'orthographic' ? { top: lens.halfHeight, bottom: -lens.halfHeight } : {}),
  // A constrained picture keeps its own shape; free, the view writes the shape it is drawn over.
  ...(lens.aspect !== null ? { aspect: lens.aspect } : {}),
  constrainAspectRatio: lens.aspect !== null,
  postProcessBlendWeight: lens.postWeight,
})

/** The optics and the post-process written on `camera`; a write of what it holds costs the engine
 *  nothing and draws nothing, so each is written as it stands. */
export function applyLens(camera: Camera, lens: Lens): void {
  Object.assign(camera, lensFields(lens))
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
