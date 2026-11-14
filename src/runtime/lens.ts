import type { Camera, CameraPostProcessSettings } from 'trillion3d'
import type { ActorOf, JsonValue, Vec3 } from '@/model/level'
import { TO_DEGREES } from '@shared/vec3'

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

/** A filmback: its width and height in millimetres. */
type Sensor = { width: number; height: number }

/**
 * The reference's filmback presets a camera's sensor is picked among, the common ones only, by
 * name; any other size is a custom one.
 */
export const SENSORS = {
  digitalFilm: { width: 23.76, height: 13.365 },
  dslr: { width: 36, height: 20.25 },
  fullFrame: { width: 36, height: 24 },
  super35: { width: 24.89, height: 18.66 },
  apsc: { width: 22.2, height: 14.8 },
  microFourThirds: { width: 17.3, height: 13 },
  imax: { width: 70.41, height: 52.63 },
} satisfies Record<string, Sensor>
type SensorPreset = keyof typeof SENSORS
/** The presets in the order a list offers them. */
export const SENSOR_PRESETS = Object.keys(SENSORS).filter(
  (name): name is SensorPreset => name in SENSORS,
)

/** The reference's default filmback, the 16:9 digital film's. */
export const DEFAULT_SENSOR_PRESET: SensorPreset = 'digitalFilm'
const DEFAULT_SENSOR: Sensor = SENSORS[DEFAULT_SENSOR_PRESET]

export const sensorOf = (actor: ActorOf<'camera'>): Sensor => ({
  width: actor.sensorWidth ?? DEFAULT_SENSOR.width,
  height: actor.sensorHeight ?? DEFAULT_SENSOR.height,
})

/** The preset `sensor` is the size of, or null for a custom one. */
export const presetOf = (sensor: Sensor): SensorPreset | null =>
  SENSOR_PRESETS.find(
    name => SENSORS[name].width === sensor.width && SENSORS[name].height === sensor.height,
  ) ?? null

/**
 * The vertical field, in degrees, a lens of `focalLength` millimetres gives on a sensor
 * `sensorHeight` high — the engine's `fov` is top to bottom (`Camera.fov`). It is the reference's
 * horizontal field on its width wherever the picture has the sensor's shape; on another, the
 * height is kept and the width follows, as the engine frames.
 */
const fovOfLens = (focalLength: number, sensorHeight: number): number =>
  2 * Math.atan(sensorHeight / (2 * focalLength)) * TO_DEGREES

/** The field the camera draws: its lens's where it has a focal length, its own `fov` otherwise. */
export function fovOf(actor: ActorOf<'camera'>): number {
  const { focalLength } = actor
  return focalLength === undefined ? actor.fov : fovOfLens(focalLength, sensorOf(actor).height)
}

/**
 * The shape a constrained picture keeps: with a lens, the sensor's, as the reference's cine
 * camera; else the one it names.
 */
export function aspectOf(actor: ActorOf<'camera'>): number {
  if (actor.focalLength === undefined) return actor.aspectRatio ?? WIDESCREEN
  const { width, height } = sensorOf(actor)
  return width / height
}

/** The reference cine camera's own lens where the actor names none. */
const APERTURE = 2.8
const BLADES = 7
/** Metres in focus where a manual focus names none. */
export const FOCUS_DISTANCE = 10

/**
 * What a camera sets of the world's depth of field while it is the view: the distance in focus —
 * a fixed one, or one measured to an actor —, how that distance eases, and its lens. Null where it
 * focuses nothing of its own (method none, or an orthographic camera, which has no lens).
 */
export type Focus = {
  /** Metres in focus; with a tracked actor, where it starts until the actor is found. */
  distance: number
  /** The actor tracked, by id, and the point on it in its own frame; null for a manual focus. */
  tracked: { actorId: string; offset: Vec3 } | null
  /** How fast the distance eases to a new one (`focusSmoothing`); 0 at once. */
  smoothing: number
  aperture: number
  bladeCount: number
  /** The sensor's height: the pass's sensor is that high at the shape the picture is drawn at. */
  sensorHeight: number
}

const NO_OFFSET: Vec3 = [0, 0, 0]

export function focusOf(actor: ActorOf<'camera'>): Focus | null {
  const method = actor.focusMethod ?? 'none'
  if (method === 'none' || actor.projection === 'orthographic') return null
  const tracked =
    method === 'tracking' && actor.focusActor
      ? { actorId: actor.focusActor, offset: actor.focusOffset ?? NO_OFFSET }
      : null
  return {
    distance: actor.focusDistance ?? FOCUS_DISTANCE,
    tracked,
    smoothing: actor.focusSmoothing ?? 0,
    aperture: actor.aperture ?? APERTURE,
    bladeCount: actor.bladeCount ?? BLADES,
    sensorHeight: sensorOf(actor).height,
  }
}

/** What the lens rows show for a camera that names none: the reference cine camera's own. */
export const LENS_DEFAULTS = { focalLength: 35, aperture: APERTURE, bladeCount: BLADES }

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
  fov: fovOf(actor),
  near: actor.near ?? NEAR,
  far: actor.far ?? FAR,
  zoom: actor.zoom ?? 1,
  halfHeight: (actor.orthoHeight ?? ORTHO_HEIGHT) / 2,
  overscan: actor.overscan ?? 0,
  aspect: actor.constrainAspectRatio ? aspectOf(actor) : null,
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
