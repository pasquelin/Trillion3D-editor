import type { Camera, CameraPostProcessSettings, FilmCamera } from 'trillion3d'
import { filmCamera, cineLoaded, loadFilmCamera, type Engine } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { animationPlayed } from '@/model/animationModule'
import { TRACKING, type ActorOf, type JsonValue } from '@/model/level'
import { writeOrNote } from '@shared/guards'
import { warnRefused } from './objectFields'

/**
 * A camera actor's optics — its projection, field of view or orthographic height, near and far
 * distances, zoom, overscan, the shape its picture keeps — and its own post-process, on the engine
 * camera a view draws through; and its lens, where it names one, on the engine's film camera
 * (`camera.cine`), whose field, shape and depth of field follow from it.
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
 * name; any other size is a custom one. The engine's film camera takes a size and names none.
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

/** The preset `sensor` is the size of, or null for a custom one. */
export const presetOf = (sensor: Sensor): SensorPreset | null =>
  SENSOR_PRESETS.find(
    name => SENSORS[name].width === sensor.width && SENSORS[name].height === sensor.height,
  ) ?? null

/** What a camera hands the world's depth of field where its lens names no method: nothing, the
 *  level's kept — the engine's film camera focuses manually by default, an actor not. */
export const NO_FOCUS = 'doNotOverride'

/** The method `actor` focuses by: its lens's, else none of its own. */
export function focusMethodOf(actor: ActorOf<'camera'>): string {
  const method = actor.cine?.focusMethod
  return typeof method === 'string' ? method : NO_FOCUS
}

/**
 * Why a sequence's keys of `actor`'s focus distance show nothing, null where they show: only a
 * manual focus reads it; a tracked one — its method, or its binding focusing on another
 * (`focusing`, `focusOn`) — measures its own each frame, over the keys.
 */
export function focusDistanceSkipped(actor: ActorOf<'camera'>, focusing: boolean): string | null {
  if (actor.projection === 'orthographic')
    return 'an orthographic camera has no lens: its focus distance plays no part'
  const method = focusing ? TRACKING : focusMethodOf(actor)
  if (method === 'manual') return null
  if (method === TRACKING)
    return `the camera's focus tracks ${focusing ? 'the binding it focuses on (focusOn)' : 'its focusActor'}: its distance is measured to it at each frame, over the keys`
  return `the camera hands the depth of field no manual focus (cine.focusMethod ${method}): its focusDistance shows once its focusMethod is manual (level.updateActor)`
}

/** Whether `actor`'s lens names its focal length, which then rules its field and its shape on the
 *  engine's film camera (`dressCine`) — a flat camera has no lens. */
export const byFocalLength = (actor: ActorOf<'camera'>): boolean =>
  actor.projection !== 'orthographic' && typeof actor.cine?.focalLength === 'number'

/** Whether `actor` is drawn through the engine's film camera: a perspective one naming a lens.
 *  Asked at each frame of a view through a camera (`followCameras`): nothing made per ask. */
export function isCine(actor: ActorOf<'camera'>): boolean {
  const { cine } = actor
  if (actor.projection === 'orthographic' || !cine) return false
  for (const field in cine) if (cine[field] !== null) return true
  return false
}

/** A film camera's lens at the engine's defaults, read for its fields' names: made at the first
 *  ask, the engine loaded. */
let lensAtRest: Readonly<Record<string, number>> | null = null

/** Whether `field` is one of the film camera's own — its lens's, or its focus method —, which a
 *  plain camera has not. */
export const isCineField = (field: string): boolean =>
  field === 'focusMethod' || field in (lensAtRest ??= filmCamera().lens)

/**
 * The engine's film camera, fetched for the worlds of a project of `modules` once it leaves the
 * animation on (`animationPlayed`, `loadFilmCamera`) — the editor's open project's, an exported
 * game's own, whose export then carries its code: never asked of a project that switches the
 * animation off, whose worlds draw no lens, and settled at once then. The engine cannot refuse it
 * by a world's word. Beside the lenses rather than in the model, which reads no loader, or in
 * `openProjectModules.ts`, which reads the editor's store the exported game holds none of.
 */
export const filmCameraFor = (engine: Engine, modules: ProjectModules): Promise<void> =>
  animationPlayed(modules) ? loadFilmCamera(engine) : Promise.resolve()

/** Whether `camera` is the engine's film camera. */
export const isFilmCamera = (camera: Camera): camera is FilmCamera => 'isFilmCamera' in camera

/**
 * `actor`'s lens written on `camera`, field by field by the engine's names — one the lens has not
 * (`FilmCamera.lens`), or out of its range, is refused and the others written —; its method, the
 * editor's tracking a manual focus whose distance the editor writes. Where it names no focal
 * length, the camera frames by its field of view, which sets the focal length that gives it (the
 * engine's `fov`), on a film cropped to the shape a constrained picture keeps. Returns what it
 * refused, with why.
 */
export function dressCine(camera: FilmCamera, actor: ActorOf<'camera'>): string[] {
  const lens = actor.cine ?? {}
  const named = (field: string) => lens[field] !== undefined && lens[field] !== null
  let refused: string[] = []
  // Twice: the engine holds the current focal length, aperture and focus to the lens' limits at
  // each write, so every limit stands before the values it holds are written again.
  for (let round = 0; round < 2; round++) {
    refused = []
    for (const [field, value] of Object.entries(lens)) {
      if (value === null || field === 'focusMethod') continue
      if (!(field in camera.lens)) refused.push(`${field}: no field of the film camera's lens`)
      else writeOrNote(() => Reflect.set(camera, field, value), field, refused)
    }
  }
  const method = focusMethodOf(actor)
  const engineMethod = method === TRACKING ? 'manual' : method
  writeOrNote(() => Reflect.set(camera, 'focusMethod', engineMethod), 'focusMethod', refused)
  if (named('focalLength')) return refused
  if (actor.constrainAspectRatio && actor.aspectRatio !== undefined && !named('cropAspectRatio'))
    writeOrNote(() => (camera.cropAspectRatio = actor.aspectRatio ?? 0), 'aspectRatio', refused)
  camera.fov = actor.fov
  return refused
}

/** A film camera of its own wearing `actor`'s lens (`dressCine`), for a view to draw through: what
 *  the engine refused of the lens said in the log. */
export function cineFor(actor: ActorOf<'camera'>): FilmCamera {
  const camera = filmCamera()
  warnRefused(camera, actor.name, dressCine(camera, actor))
  return camera
}

/** What the engine's film camera made for a camera actor holds: its field, its shape, its lens. */
type Reading = { fov: number; aspect: number; values: Readonly<Record<string, unknown>> }

/** Each actor's reading, made once per actor. */
const readings = new WeakMap<ActorOf<'camera'>, Reading>()

/**
 * What `actor`'s lens gives, as the engine's film camera works it out — on one made for the
 * reading (`dressCine`) —: its field of view, its shape, and every field of its lens and its
 * method, those it names none of worked out (a focal length from its field of view) or the
 * engine's; null for an orthographic camera, which has no lens, or before the film camera is in
 * (`loadFilmCamera`): none while the project switches the animation off, whose worlds draw none.
 */
function readingOf(actor: ActorOf<'camera'>): Reading | null {
  if (actor.projection === 'orthographic' || !cineLoaded()) return null
  return cachedOn(readings, actor, () => {
    const camera = filmCamera()
    dressCine(camera, actor)
    const values = { ...camera.lens, focusMethod: camera.focusMethod }
    return { fov: camera.fov, aspect: camera.aspect, values }
  })
}

/** The field and the shape `actor`'s lens gives (`readingOf`); null for a camera without one. */
export const opticsOf = (actor: ActorOf<'camera'>): Reading | null =>
  isCine(actor) ? readingOf(actor) : null

/** What `actor`'s film camera holds in `field` of its lens, as `readingOf` reads it. */
export const cineValueOf = (actor: ActorOf<'camera'>, field: string): unknown =>
  readingOf(actor)?.values[field]

/** The focal length that gives `actor`'s lens a field of `fov` degrees, top to bottom, held to
 *  its lens' limits: the engine's film camera's, its `fov` written. */
export function focalLengthFor(actor: ActorOf<'camera'>, fov: number): number {
  const camera = filmCamera()
  dressCine(camera, actor)
  camera.fov = fov
  return camera.focalLength
}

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

/** `actor`'s optics: with a lens, the field and the shape its film camera gives (`opticsOf`). */
export function lensOf(actor: ActorOf<'camera'>): Lens {
  const cine = opticsOf(actor)
  return {
    projection: actor.projection ?? 'perspective',
    fov: cine?.fov ?? actor.fov,
    near: actor.near ?? NEAR,
    far: actor.far ?? FAR,
    zoom: actor.zoom ?? 1,
    halfHeight: (actor.orthoHeight ?? ORTHO_HEIGHT) / 2,
    overscan: actor.overscan ?? 0,
    aspect: actor.constrainAspectRatio ? (cine?.aspect ?? actor.aspectRatio ?? WIDESCREEN) : null,
    post: actor.postProcess ?? null,
    postWeight: actor.postProcessWeight ?? 1,
  }
}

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

/**
 * The optics and the post-process written on `camera`; a write of what it holds costs the engine
 * nothing and draws nothing, so each is written as it stands. A film camera keeps the field and
 * the shape its lens gives, and its perspective.
 */
export function applyLens(camera: Camera, lens: Lens): void {
  const fields = lensFields(lens)
  if (isFilmCamera(camera)) {
    const { projection, fov, aspect, ...rest } = fields
    Object.assign(camera, rest)
  } else Object.assign(camera, fields)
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
