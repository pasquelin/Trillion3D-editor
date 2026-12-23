import { sameValues } from '@/helpers/objects'
import { isRecord } from '@shared/guards'
import { actorsById, subtreeIds } from './hierarchy'
import { ActorBase, type ActorKind, type Level, type PlayerMode } from './level'

/**
 * The engine module an actor kind, an actor's field, a scene's setting or a player mode is of
 * (`projectModules.ts`), for one whose only effect is that module's: placed, edited, offered and
 * written only while the project leaves it on — Place Actors, Details, the Game Mode panel,
 * `level.addActor`, `level.updateActor`, `level.updateSettings`, Map Check. One of no module is
 * never hidden; what a scene already holds stays there, kept, whatever the project says.
 */
const KIND_MODULES: Partial<Record<ActorKind, string>> = {
  // A joint holds bodies the simulation moves: nothing else reads it.
  constraint: 'physics',
  // The size of the body the physics walks the player as (`capsuleHeight`, `capsuleRadius`).
  bodyCapsule: 'physics',
  // A Particle Effect plays a particle system where it stands: the particles' alone.
  particleEffect: 'particles',
  // An Ambient Sound plays a sound where it stands; an Audio Volume is the room and the walls the
  // sounds are heard through: the audio's alone. No field of another kind is the audio's.
  ambientSound: 'audio',
  audioVolume: 'audio',
  // A Fog Sphere is drawn by the fog's passes alone.
  fogSphere: 'fog',
  // A Planar Reflection is a mirror the module of that name draws.
  planarReflection: 'planarReflections',
  cubeCapture: 'cubeCaptures',
  // A Water is a surface the water's passes draw; an exclusion cuts that surface.
  water: 'water',
  waterExclusion: 'water',
  // A Sequence Player plays a Level Sequence, the engine's `animation.sequence`: the animation's.
  // A camera, a camera rail and a crane are not: a camera draws and a rig holds it, still, without
  // the module; only their lens and their keys are its.
  sequencePlayer: 'animation',
}

/**
 * An actor's fields only a module reads: the simulation's body, its mass, its flight model, its
 * ragdoll; the animation's clip or graph a model plays (`animation`, `animator`), and a camera's
 * lens — the engine's film camera (`camera.cine`) — with its focus and its focus plane.
 */
const FIELD_MODULES: Readonly<Record<string, string>> = {
  physics: 'physics',
  mass: 'physics',
  aircraft: 'physics',
  ragdoll: 'physics',
  ragdollAsset: 'physics',
  animation: 'animation',
  animator: 'animation',
  cine: 'animation',
  focusActor: 'animation',
  focusOffset: 'animation',
  focusSmoothing: 'animation',
  focusPlane: 'animation',
  focusPlaneColor: 'animation',
}

/**
 * A scene's settings only a module reads: the gravity the physics pulls with; the sky's parts,
 * what hangs behind them and the parts set aside while it does. The colour behind the scene is the
 * scene's own, drawn without the sky.
 */
const SETTING_MODULES: Readonly<Record<string, string>> = {
  gravity: 'physics',
  sky: 'sky',
  skybox: 'sky',
  skyAside: 'sky',
}

/**
 * A scene's picture's settings (`settings.post`) only a module reads: its bloom, its motion
 * blur and its depth of field, the effects'. Its exposure, curve, vignette, sharpening and
 * post-process materials are no module's.
 */
const POST_MODULES: Readonly<Record<string, string>> = {
  bloom: 'effects',
  bloomKernel: 'effects',
  motionBlur: 'effects',
  depthOfField: 'effects',
}

/**
 * What a camera hands the world's depth of field, the effects' part `depthOfField`, the one list of
 * it: its focus as its lens holds it — the method, the distance by hand (`focus`: the Details'
 * focus section) —; the lens fields only a focus reads — the aperture with its limits, the nearest
 * focus, the diaphragm's blades (`blur`: greyed until the camera focuses) —; the editor's beside
 * them — the actor tracked with its point and its easing, the plane drawn where it lies
 * (`editor`). The lens' framing — its focal length, its film — is none of it.
 */
export const DEPTH_OF_FIELD: Readonly<Record<'focus' | 'blur' | 'editor', readonly string[]>> = {
  focus: ['focusMethod', 'focusDistance'],
  blur: ['aperture', 'minFStop', 'maxFStop', 'minimumFocusDistance', 'bladeCount'],
  editor: ['focusActor', 'focusOffset', 'focusSmoothing', 'focusPlane', 'focusPlaneColor'],
}

/**
 * Every field of a camera's depth of field (`DEPTH_OF_FIELD`), its lens' own (`cine.aperture`…) as
 * the editor's (`focusActor`…): a field of two modules, the animation's lens it belongs to
 * (`FIELD_MODULES`) and the effects, both on for it to be shown or written.
 */
const DEPTH_FIELDS: ReadonlySet<string> = new Set(Object.values(DEPTH_OF_FIELD).flat())

/**
 * What every actor holds (`ActorBase`): its name, its place, whether it shows, its tags — written
 * on an actor of a module switched off as on any other, the Outliner renaming or hiding it.
 */
const SHARED_FIELDS: ReadonlySet<string> = new Set(Object.keys(ActorBase.shape))

/** The module actor kind `kind` is of; undefined for a kind of none. */
export const moduleOfKind = (kind: ActorKind): string | undefined => KIND_MODULES[kind]

/** The module an actor's field `field` is of (`FIELD_MODULES`); undefined for one of none. */
export const moduleOfField = (field: string): string | undefined => FIELD_MODULES[field]

/** The module a scene's setting `field` is of (`SETTING_MODULES`); undefined for one of none. */
export const moduleOfSetting = (field: string): string | undefined => SETTING_MODULES[field]

/** The module a field of a scene's picture is of (`POST_MODULES`); undefined for one of none. */
export const moduleOfPost = (field: string): string | undefined => POST_MODULES[field]

/**
 * The modules a scene's picture written from `before` to `after` touches: those of the fields it
 * changes (`POST_MODULES`) — one written as it was, a bloom kept beside an exposure moved, touches
 * none; one taken away touches its module, whose saved settings it would lose.
 */
export function modulesOfPost(
  before: Readonly<Record<string, unknown>> | undefined,
  after: Readonly<Record<string, unknown>> | undefined,
): (string | undefined)[] {
  return Object.keys(POST_MODULES)
    .filter(field => !sameValues(before?.[field], after?.[field]))
    .map(moduleOfPost)
}

/**
 * The second module a camera's field is of, past its own: the effects' for what its depth of field
 * is handed (`DEPTH_FIELDS`); undefined for one of none.
 */
export const moduleOfLens = (field: string): string | undefined =>
  DEPTH_FIELDS.has(field) ? 'effects' : undefined

/**
 * The modules the fields of `patch` are of: each field's (`moduleOfField`), and the effects' for a
 * camera's depth of field (`moduleOfLens`), its lens' own written in `cine` included.
 */
function modulesOfFields(patch: Readonly<Record<string, unknown>>): (string | undefined)[] {
  return Object.entries(patch).flatMap(([field, value]) => [
    moduleOfField(field),
    moduleOfLens(field),
    ...(field === 'cine' && isRecord(value) ? Object.keys(value).map(moduleOfLens) : []),
  ])
}

/** The project's game mode's fields only a module reads: the start sequence, the animation's. */
const GAME_MODE_MODULES: Readonly<Record<string, string>> = {
  startSequence: 'animation',
}

/**
 * The module a field of the project's game mode is of (`GAME_MODE_MODULES`): the Game Mode panel
 * and `project.update` follow it; undefined for one of none.
 */
export const moduleOfGameMode = (field: string): string | undefined => GAME_MODE_MODULES[field]

/** What an interface's button does on click, by kind, that only a module plays: a sequence. */
const CLICK_MODULES: Readonly<Record<string, string>> = {
  playSequence: 'animation',
}

/**
 * The module a button's click of kind `kind` is of (`CLICK_MODULES`): its « On click » choice,
 * `gui.addElement` and `gui.updateElement`, and Map Check follow it; undefined for one of none.
 */
export const moduleOfClick = (kind: string): string | undefined => CLICK_MODULES[kind]

/** The modules a new actor is of: its kind's, and those of the fields its `patch` writes. */
export const modulesOfNew = ({
  kind,
  patch,
}: {
  kind: ActorKind
  patch?: Readonly<Record<string, unknown>>
}): (string | undefined)[] => [moduleOfKind(kind), ...modulesOfFields(patch ?? {})]

/**
 * The modules an edit writing `patch` on actors of `kinds` is of: each field's, and — for a field
 * past what every actor holds — each kind's: a joint's bodies, a capsule's size.
 */
export function modulesOfEdit(
  kinds: readonly ActorKind[],
  patch: Readonly<Record<string, unknown>>,
): (string | undefined)[] {
  const fields = Object.keys(patch)
  const own = fields.some(field => !SHARED_FIELDS.has(field))
  return [...modulesOfFields(patch), ...(own ? kinds.map(moduleOfKind) : [])]
}

/**
 * The modules of what duplicating `ids` in `level` makes: the kind of each actor chosen and of
 * everything under it (`moduleOfKind`) — `level.duplicate` and the viewport's Alt+drag alike. The
 * fields of a copy are not read: it holds what the scene already holds.
 */
export function modulesOfDuplicate(level: Level, ids: readonly string[]): (string | undefined)[] {
  const byId = actorsById(level)
  return ids
    .flatMap(id => subtreeIds(level, id))
    .flatMap(id => byId.get(id)?.kind ?? [])
    .map(moduleOfKind)
}

/** A vehicle's or an aeroplane's mode drives a body the physics moves; on foot, none. */
export const moduleOfPlayerMode = (mode: PlayerMode | null | undefined): string | undefined =>
  mode === 'vehicle' || mode === 'aircraft' ? 'physics' : undefined
