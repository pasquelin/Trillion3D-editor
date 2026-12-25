import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { moduleOfKind } from '@/model/kindModules'
import { LIGHTS, SHAPES, type ActorKind, type LightType, type Shape } from '@/model/level'
import { isSceneOnly } from '@/model/sequence'
import { KIND_ICONS, LIGHT_ICONS, SHAPE_ICONS } from '@/features/outliner/actorIcons'
import { readRecents, rememberRecent } from '@/helpers/recents'

/** What Place Actors offers, by category. */
export type PlaceItem = {
  key: string
  /** i18n keys. */
  label: string
  description: string
  icon: string
  input: { kind: ActorKind; shape?: Shape; light?: LightType }
  /** The engine module it is of (`projectModules.ts`): not offered while the project switches it
   *  off. */
  module?: string
}

/** One choice of the bar's Category list: its id, and the i18n key of its name. */
type PlaceCategory = { id: string; label: string }

/**
 * AI Desktop Studio's own sentence where it holds for the editor's shape (`meshes.<shape>Hint`);
 * the sphere and the plane are not drawn as the studio draws them, and it has no cone.
 */
const SHAPE_DESCRIPTIONS: Record<Shape, string> = {
  box: 'meshes.boxHint',
  sphere: 'place.descriptions.sphere',
  cylinder: 'meshes.cylinderHint',
  cone: 'place.descriptions.cone',
  torus: 'meshes.torusHint',
  plane: 'place.descriptions.plane',
  capsule: 'meshes.capsuleHint',
}

const shape = (id: Shape): PlaceItem => ({
  key: `mesh:${id}`,
  label: `details.shapes.${id}`,
  description: SHAPE_DESCRIPTIONS[id],
  icon: SHAPE_ICONS[id],
  input: { kind: 'mesh', shape: id },
})

const light = (id: LightType): PlaceItem => ({
  key: `light:${id}`,
  label: `details.lights.${id}`,
  description: `lights.${id}Hint`,
  icon: LIGHT_ICONS[id],
  input: { kind: 'light', light: id },
})

const actor = (kind: ActorKind): PlaceItem => ({
  key: kind,
  label: `details.kinds.${kind}`,
  description: `place.descriptions.${kind}`,
  icon: KIND_ICONS[kind],
  input: { kind },
  module: moduleOfKind(kind),
})

export const SHAPE_ITEMS = SHAPES.map(shape)
export const LIGHT_ITEMS = LIGHTS.map(light)
const PLAYER_START = actor('playerStart')
const TRIGGER = actor('trigger')
const CAMERA = actor('camera')
// An avatar's parts: the boom its camera hangs from, the capsule its body is.
const ARM_CAMERA = actor('armCamera')
const BODY_CAPSULE = actor('bodyCapsule')
const GROUP = actor('group')
const CONSTRAINT = actor('constraint')
const PARTICLE_EFFECT = actor('particleEffect')
const AMBIENT_SOUND = actor('ambientSound')
const AUDIO_VOLUME = actor('audioVolume')
const FOG_SPHERE = actor('fogSphere')
const PLANAR_REFLECTION = actor('planarReflection')
const CUBE_CAPTURE = actor('cubeCapture')
const WATER = actor('water')
const WATER_EXCLUSION = actor('waterExclusion')
const SEQUENCE_PLAYER = actor('sequencePlayer')
// The cinematic rigs, each with its camera on it: the rail a camera glides along, the crane's arm.
const CAMERA_RAIL = actor('cameraRail')
const CAMERA_CRANE = actor('cameraCrane')

export const ALL_ITEMS: PlaceItem[] = [
  GROUP,
  PLAYER_START,
  TRIGGER,
  CAMERA,
  ARM_CAMERA,
  BODY_CAPSULE,
  CONSTRAINT,
  PARTICLE_EFFECT,
  AMBIENT_SOUND,
  AUDIO_VOLUME,
  FOG_SPHERE,
  PLANAR_REFLECTION,
  CUBE_CAPTURE,
  WATER,
  WATER_EXCLUSION,
  SEQUENCE_PLAYER,
  CAMERA_RAIL,
  CAMERA_CRANE,
  ...SHAPE_ITEMS,
  ...LIGHT_ITEMS,
]

const category = (id: string): PlaceCategory => ({ id, label: `place.categories.${id}` })

/** The sections of the panel, in their order; the recents are `CategoryPanel`'s own. */
export const CATEGORIES: PlaceCategory[] = [
  category('basic'),
  category('lights'),
  category('shapes'),
  category('volumes'),
  // Visual Effects: a Particle Effect, a Fog Sphere, a mirror, a Cube Capture and a Water are placed here.
  category('effects'),
  // Where the Ambient Sound and the Audio Volume are found together.
  category('audio'),
  // What plays a Level Sequence, beside the cameras it films through.
  category('cinematic'),
]

export const ITEMS_BY_CATEGORY: Record<string, PlaceItem[]> = {
  basic: [
    GROUP,
    PLAYER_START,
    CAMERA,
    ARM_CAMERA,
    BODY_CAPSULE,
    TRIGGER,
    shape('box'),
    shape('sphere'),
    light('point'),
    light('directional'),
  ],
  lights: LIGHT_ITEMS,
  shapes: SHAPE_ITEMS,
  volumes: [TRIGGER, CONSTRAINT, AUDIO_VOLUME, FOG_SPHERE, CUBE_CAPTURE, WATER_EXCLUSION],
  effects: [WATER, PARTICLE_EFFECT, FOG_SPHERE, PLANAR_REFLECTION, CUBE_CAPTURE],
  audio: [AMBIENT_SOUND, AUDIO_VOLUME],
  cinematic: [SEQUENCE_PLAYER, CAMERA, CAMERA_RAIL, CAMERA_CRANE],
}

/** The MIME type a Place Actors item is dragged with; the viewport places it where it lands. */
export const PLACE_MIME = 'application/x-t3d-place'

/** What a model holds: its parts and the groups gathering them. A game's pieces, its lights,
 *  cameras and sounds are the scene's, where the model is placed. */
const IN_MODEL: ReadonlySet<ActorKind> = new Set(['mesh', 'group'])

/**
 * Where what is placed lands: the scene, a model's file edited (`editsModelFile`), or a Level
 * Sequence's own stage in front, as its own actor (`placementOf`).
 */
export type PlacedIn = 'scene' | 'model' | 'stage'

/**
 * Whether `item` may be placed where it lands: anything in a scene, a part or a group in a model,
 * nothing only a scene holds on a sequence's stage (`isSceneOnly`) — and nothing of a module the
 * project switched off (`modules`) — Place Actors, its recents and the column's add menus alike.
 */
export const placeableIn = (where: PlacedIn, modules: ProjectModules) => (item: PlaceItem) =>
  moduleOn(modules, item.module) &&
  (where === 'scene' ||
    (where === 'model' ? IN_MODEL.has(item.input.kind) : !isSceneOnly(item.input.kind)))

const RECENT_KEY = 't3d-editor.recentlyPlaced'

export function recentItems(): PlaceItem[] {
  return readRecents(RECENT_KEY).flatMap(key => ALL_ITEMS.filter(item => item.key === key))
}

export function rememberPlaced(item: PlaceItem): void {
  rememberRecent(RECENT_KEY, item.key)
}
