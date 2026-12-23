import { z } from 'zod'
import { CLIP_SPEED } from '@shared/domain/sceneModel'
import { withoutKey } from '@shared/collections'
import { defined } from '@shared/guards'
import { engineFields } from '@shared/legacyNames'
import { isIesPath, LIGHT_FILE_FIELDS } from './engineFields'
import { FOG_SPHERE_RANGES } from './fogSphere'
import { LevelFoliage } from './foliage'
import { LevelLandscape } from './landscape'
import { CUBE_CAPTURE_RANGES as CAPTURE } from './cubeCapture'
import type { HeldRange } from './heldRanges'
import { upgradedCamera, upgradedLevel } from './levelUpgrade'
import { PLANAR_REFLECTION_RANGES as MIRROR } from './planarReflection'
import { AmbientZone, Attenuation, Reverb, SoundGroup } from './sound'
import { LevelWorld } from './world'

/**
 * The level document: the one source of truth the editor, the play mode, the export and every AI
 * agent read and write. The engine scene is only ever a projection of it (`engine/viewport.ts`,
 * `runtime/build.ts`), so a level saves, diffs, validates and travels as plain JSON.
 *
 * Units: metres, degrees (rotations, XYZ order), seconds. Colours are `#rrggbb`.
 */

export const LEVEL_FORMAT = 't3d-level'
/**
 * 2: a scene's player mode, moves and interfaces left out are its project's game mode
 * (`gameMode.ts`). 1, every scene written before: left out, they were first person, the moves
 * below and no interface — and are read so (`parseLevel`), so an old scene plays as it was
 * written wherever it lands, an import into a project of another mode included. 5: an avatar's
 * arm camera and capsule are actors of their own (`armCamera`, `bodyCapsule`), holding the
 * settings a game mode held before; its Player Starts are marks, its avatars files of their own
 * (`AVATAR_LEVEL_VERSION`). 6: an arm camera's lag is turned on by `armLag`, and whether it tilts
 * with the look is `armInheritPitch`, the engine's fields (`upgradedArm`).
 */
export const LEVEL_VERSION = 6

/** The first version whose arm camera and capsule are actors and whose Player Starts are marks:
 *  a scene of an earlier one is laid again by the project's migrations (`avatarMigration.ts`). */
const AVATAR_LEVEL_VERSION = 5

/** Whether a scene file of `version` is laid out with avatars (`AVATAR_LEVEL_VERSION`). */
export const laidAsAvatars = (version: unknown): boolean =>
  typeof version === 'number' && version >= AVATAR_LEVEL_VERSION

export const Vec3 = z.tuple([z.number(), z.number(), z.number()])
export type Vec3 = z.infer<typeof Vec3>

export const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour is #rrggbb')

export const Transform = z.object({
  position: Vec3,
  rotation: Vec3.describe('Euler angles in degrees, XYZ order'),
  scale: Vec3,
})
export type Transform = z.infer<typeof Transform>

export const Shape = z.enum(['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'capsule'])
export const SHAPES = Shape.options
export type Shape = z.infer<typeof Shape>

/** The engine's light members (`light.<type>`); `rectArea` is the Rect Light, a lit rectangle. */
export const LightType = z.enum([
  'directional',
  'point',
  'spot',
  'rectArea',
  'ambient',
  'hemisphere',
])
export const LIGHTS = LightType.options
export type LightType = z.infer<typeof LightType>

export const PhysicsType = z.enum(['none', 'static', 'dynamic', 'kinematic'])
export const PHYSICS = PhysicsType.options
export type PhysicsType = z.infer<typeof PhysicsType>

/**
 * The engine's material members an actor wears (`material.meshStandard`…), by the editor's short
 * names: the shading models as the engine has them without a graph.
 */
export const MaterialKind = z.enum([
  'standard',
  'physical',
  'basic',
  'lambert',
  'phong',
  'toon',
  'shadow',
])
export const MATERIAL_KINDS = MaterialKind.options
export type MaterialKind = z.infer<typeof MaterialKind>

/**
 * The shading models the engine lights without a material graph (`MaterialShadingModel`):
 * the default one, a thin subsurface and two-sided foliage (a double-sided surface lit through by
 * its subsurface colour), pre-integrated skin, the subsurface profile's skin, and the eye.
 */
export const ShadingModel = z.enum([
  'defaultLit',
  'subsurface',
  'preintegratedSkin',
  'subsurfaceProfile',
  'twoSidedFoliage',
  'eye',
])
export const SHADING_MODELS = ShadingModel.options
export type ShadingModel = z.infer<typeof ShadingModel>

/** The maps every lit kind reads, in AI Desktop Studio's order (its displacement aside: a page
 *  material takes a height from its graph alone). */
export const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
] satisfies (keyof MaterialDesc)[]
export type TextureSlot = (typeof TEXTURE_SLOTS)[number]

/** The pictures a surface's maps name, in slot order. */
export const mapsOf = (surface: Pick<MaterialDesc, TextureSlot>): string[] =>
  TEXTURE_SLOTS.flatMap(slot => surface[slot] ?? [])

/** The maps only the physical kind reads: its varnish, its cloth and its specular. */
export const PHYSICAL_SLOTS = [
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
] satisfies (keyof MaterialDesc)[]
export type PhysicalSlot = (typeof PHYSICAL_SLOTS)[number]

const ImagePath = z.string().describe('A project path to an image (`Images/...`)')
const Share = z.number().min(0).max(1)

/** Bounds of the tiling, ADS's `TILES_PER_METRE`: zero would paint the shape in one texel. */
export const TILES_PER_METRE = { min: 0.05, max: 20, step: 0.05 }

/** How a material's maps lie on a surface (`runtime/uvTiling.ts`). */
export const UvMode = z.enum(['stretch', 'repeat', 'world'])
export const UV_MODES = UvMode.options
export type UvMode = z.infer<typeof UvMode>

/** The turn of the maps, in degrees: one full turn either way. */
export const UV_ROTATION = { min: -360, max: 360, step: 1 }

export const MaterialDesc = z.object({
  kind: MaterialKind.optional().describe(
    'standard (default, metal and roughness), physical (adds glass, varnish, cloth), basic (unlit), lambert (matte), phong (plastic), toon (flat bands), shadow (invisible, catches shadows)',
  ),
  color: Color,
  roughness: Share,
  metalness: Share,
  emissive: Color.optional(),
  emissiveIntensity: z.number().min(0).optional(),
  opacity: Share.optional(),
  map: ImagePath.optional().describe('Base colour image'),
  normalMap: ImagePath.optional().describe('Normal map (tangent space), for relief'),
  roughnessMap: ImagePath.optional().describe('Roughness map, read from its green channel'),
  metalnessMap: ImagePath.optional().describe('Metalness map, read from its blue channel'),
  aoMap: ImagePath.optional().describe('Ambient occlusion map, read from its red channel'),
  emissiveMap: ImagePath.optional().describe('Emission image, times the emissive colour'),
  tilesPerMetre: z
    .number()
    .min(TILES_PER_METRE.min)
    .max(TILES_PER_METRE.max)
    .optional()
    .describe(
      'How many times the maps repeat per metre of surface, read by uvMode repeat and world; absent, once a metre there, and without a uvMode it means stretch',
    ),
  uvMode: UvMode.optional().describe(
    'How the maps lie on the surface: stretch (once over each face, following the shape), repeat (tilesPerMetre times per metre of the shape; the actor scale stretches the pattern), world (tilesPerMetre times per metre of the world: the pattern continues from one object to the next and does not stretch when the object is scaled). Absent: repeat where tilesPerMetre is set, else stretch',
  ),
  uvOffsetU: z
    .number()
    .optional()
    .describe('Slides every map across, in repeats: 0.5 is half a picture. Every mode reads it'),
  uvOffsetV: z
    .number()
    .optional()
    .describe('Slides every map up, in repeats: 0.5 is half a picture. Every mode reads it'),
  uvRotation: z
    .number()
    .min(UV_ROTATION.min)
    .max(UV_ROTATION.max)
    .optional()
    .describe('Turns every map about the middle of its picture, in degrees. Every mode reads it'),
  shininess: z.number().min(0).optional().describe('Phong: how small and bright the highlight is'),
  transmission: Share.optional().describe('Physical: how much light passes through, like glass'),
  ior: z.number().min(1).max(3).optional().describe('Physical: index of refraction, 1.5 glass'),
  thickness: z.number().min(0).optional().describe('Physical: thickness of a see-through volume'),
  clearcoat: Share.optional().describe('Physical: a clear varnish on top'),
  clearcoatRoughness: Share.optional().describe('Physical: how rough the varnish is'),
  sheen: Share.optional().describe('Physical: the fuzz of cloth, above 0 switches cloth on'),
  sheenColor: Color.optional().describe('Physical: the colour of the cloth fuzz'),
  sheenRoughness: Share.optional().describe('Physical: the cloth amount, 0 to 1'),
  specularIntensity: Share.optional().describe('Physical: reflectance of a non-metal, 0.5 is 4%'),
  shadingModel: ShadingModel.optional().describe(
    'Standard and physical: how light enters the matter — defaultLit, subsurface, preintegratedSkin, subsurfaceProfile, twoSidedFoliage, eye',
  ),
  subsurfaceColor: Color.optional().describe(
    'Subsurface, skin, foliage: the colour light takes passing under or through the surface',
  ),
  subsurfaceOpacity: Share.optional().describe('Skin: how opaque the matter under the surface is'),
  irisMask: Share.optional().describe('Eye: the share of the surface that is iris, 0 is sclera'),
  irisDistance: Share.optional().describe('Eye: how far the iris sits behind the cornea'),
  wireframe: z.boolean().optional().describe('Draws only the edges of the triangles'),
  flatShading: z.boolean().optional().describe('One flat shade per triangle, showing its facets'),
  clearcoatMap: ImagePath.optional(),
  clearcoatRoughnessMap: ImagePath.optional(),
  clearcoatNormalMap: ImagePath.optional(),
  sheenColorMap: ImagePath.optional(),
  sheenRoughnessMap: ImagePath.optional(),
  specularIntensityMap: ImagePath.optional(),
})
export type MaterialDesc = z.infer<typeof MaterialDesc>

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
export const JsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValue),
    z.record(z.string(), JsonValue),
  ]),
)

export const ComponentType = z.enum(['script', 'rotator', 'oscillator', 'streamingSource'])
export const COMPONENTS = ComponentType.options
export type ComponentType = z.infer<typeof ComponentType>

export const Component = z.object({
  id: z.string(),
  type: ComponentType,
  enabled: z.boolean(),
  /** `script`: `{ source: 'Scripts/x.ts', ...props }`; others: their own fields. */
  props: z.record(z.string(), JsonValue),
})
export type Component = z.infer<typeof Component>

/** Engine fields set by name, beyond what the editor models: any writable field of the engine's
 *  Mesh (`object`), Material, Light, physics body options (`physics`), or the vehicle a dynamic
 *  body is (`vehicle`: its kind, its wheels and the machine's fields). See `engine.schema`. */
export const EngineOverrides = z.object({
  object: engineFields(z.record(z.string(), JsonValue)).optional(),
  material: engineFields(z.record(z.string(), JsonValue)).optional(),
  // A file is the actor's own field: an older file's engine field of that name goes.
  light: engineFields(z.record(z.string(), JsonValue))
    .transform(fields => LIGHT_FILE_FIELDS.reduce((rest, name) => withoutKey(rest, name), fields))
    .optional(),
  physics: engineFields(z.record(z.string(), JsonValue)).optional(),
  vehicle: engineFields(z.record(z.string(), JsonValue)).optional(),
})
export type EngineOverrides = z.infer<typeof EngineOverrides>

/** The resolution the image is drawn at (`world.quality.resolution`): a mode of `engine.schema`
 *  (`quality.resolutionModes`), or a fraction of the display per axis in place of the mode's, fixed
 *  or `dynamic` (the frame budget picks the scale by what each frame costs). Absent, the engine's
 *  own: the display's default fraction; `standard` with `dynamic`, that one left to the frame budget
 *  (`AUTO_RESOLUTION`). A bare mode name, as the field once held, reads as that mode. */
export const QualityResolution = z.preprocess(
  value => (typeof value === 'string' ? { mode: value } : value),
  z.object({
    mode: z.string(),
    scale: z.number().positive().max(1).optional(),
    dynamic: z.boolean().optional(),
    standard: z.literal(true).optional(),
  }),
)
export type QualityResolution = z.infer<typeof QualityResolution>

/** Engine settings by field (any of `engine.schema` families and world options), with the
 *  quality preset, per-group levels and the resolution. A project's and a scene's alike, the
 *  engine's by its names (`engineFields`): read under the names they hold now, from a file
 *  (`documentNames.ts`) as from an agent (`runAction`). */
export const EngineSettings = z.object({
  values: engineFields(z.record(z.string(), JsonValue)).optional(),
  quality: z
    .object({
      preset: z.string().optional(),
      groups: engineFields(z.record(z.string(), z.string())).optional(),
      resolution: QualityResolution.optional(),
    })
    .optional(),
  physics: engineFields(z.record(z.string(), JsonValue)).optional(),
})
export type EngineSettings = z.infer<typeof EngineSettings>

/** An aeroplane's flight model (`runtime/aerodynamics.ts`), the editor's own: the engine has none. */
export const AircraftSettings = z.object({
  /** Newtons at full throttle. */
  maxThrust: z.number().min(0),
  /** Square metres of wing. */
  wingArea: z.number().positive(),
  /** Degrees of angle of attack past which the wing stops lifting. */
  stallAngle: z.number().min(1).max(45),
  /** How hard the control surfaces bite; 1 is a light aircraft. */
  agility: z.number().min(0),
  /** Drag coefficient of the airframe. */
  drag: z.number().min(0).max(1),
})
export type AircraftSettings = z.infer<typeof AircraftSettings>

/** A light aircraft's, which an aeroplane flies with where it sets none of its own. */
export const AIRCRAFT_DEFAULTS: AircraftSettings = {
  maxThrust: 12_000,
  wingArea: 16,
  stallAngle: 15,
  agility: 1,
  drag: 0.04,
}

/** What every actor holds, whatever its kind: its name, its place, whether it shows, its tags. */
export const ActorBase = z.object({
  id: z.string().min(1),
  name: z.string(),
  parentId: z.string().nullable(),
  transform: Transform,
  visible: z.boolean(),
  tags: z.array(z.string()),
  components: z.array(Component),
  engine: EngineOverrides.optional(),
  /**
   * Its own HLOD and streaming rule, under the compiler's names (`hlodLayer`, `hlodInclude`,
   * `hlodInstance`, `spatiallyLoaded`, `runtimeGrid`, `drawDistance`, `farField`): a mesh's or a
   * compiled model's, among the layers and grids of the level's `partition`.
   */
  partition: engineFields(z.record(z.string(), JsonValue)).optional(),
})

export const MeshActor = ActorBase.extend({
  kind: z.literal('mesh'),
  shape: Shape,
  /** The shape's dimensions by name: `{ width, height, depth }` for a box, `{ radius }`… */
  size: z.record(z.string(), z.number()),
  material: MaterialDesc,
  materialFile: z
    .string()
    .optional()
    .describe(
      'A material file (`Materials/....mtlx`, a material or a material instance) the mesh wears in place of its own material, which it keeps for when the file is let go',
    ),
  geometry: z
    .string()
    .optional()
    .describe(
      "The geometry it draws in place of its shape, as Blender's mesh data: a part of the model open as a scene (model.open), held with that document. Its shape and size are then the box around it",
    ),
  materialShare: z
    .string()
    .optional()
    .describe(
      "The model's material it wears, shared with every mesh naming the same: a change of its material changes theirs",
    ),
  castShadow: z.boolean(),
  physics: PhysicsType,
  mass: z.number().positive().optional(),
  aircraft: AircraftSettings.partial()
    .optional()
    .describe(
      'An aeroplane: the flight model a dynamic body flies with when the aircraft mode plays it (maxThrust N, wingArea m², stallAngle degrees, agility, drag), each field absent the light aircraft’s; absent, it is no aeroplane',
    ),
  skin: z
    .object({
      joints: z
        .array(z.string())
        .describe(
          "Its bones (bone actor ids), in the order its geometry's joint indices name them",
        ),
      inverseBind: z
        .array(z.number())
        .describe(
          "Sixteen numbers a bone, column-major: the inverse of the bone's place when the mesh was bound to it",
        ),
    })
    .optional()
    .describe(
      'The bones a skinned mesh of a model open as a scene bends by, as glTF skins it: each vertex follows the bones its geometry names, as far as its weights say',
    ),
})

/**
 * A project path an agent takes off with null. The schema an agent reads says text or null; the
 * parse turns the null into undefined, and the `Actor` schema's own transform
 * (`withoutUndefinedKeys`) drops such keys, so no actor that enters the level holds one. The
 * `.optional()` outside keeps the key optional in the actor's type.
 */
type PathRule = { holds: (path: string) => boolean; says: string }
const clearablePath = (description: string, only?: PathRule) =>
  (only ? z.string().refine(only.holds, only.says) : z.string())
    .nullable()
    .transform(path => path ?? undefined)
    .optional()
    .describe(description)

const LightObject = ActorBase.extend({
  kind: z.literal('light'),
  light: LightType,
  color: Color,
  intensity: z.number().min(0),
  /** Point and spot: reach in metres, 0 = infinite. */
  distance: z.number().min(0).optional(),
  /** Spot: cone half-angle in degrees. */
  angle: z.number().min(1).max(89).optional(),
  innerAngle: z
    .number()
    .min(0)
    .max(89)
    .optional()
    .describe(
      'Spot: half-angle in degrees of the inner cone, where the light is whole; absent, 0.6 of angle',
    ),
  castShadow: z.boolean(),
  lightPattern: z
    .string()
    .optional()
    .describe(
      "Light pattern: a project image (`Images/...`) the light's colour is multiplied by, projected along it, or a material file of the light pattern domain (`Materials/....mtlx`) whose emission it is",
    ),
  iesProfile: clearablePath(
    'Point and spot: a project IES file (`.ies`) whose measured shape the light takes, read toward its direction and round its up; null takes it off',
    { holds: isIesPath, says: 'iesProfile must be an IES file: a project path ending in .ies' },
  ),
  sourceTexture: clearablePath(
    "Rectangle light: a project image (`Images/...`) the rectangle's light is multiplied by where it lights (a window, a screen, a gobo); its left-to-right runs along the light's x; null takes it off",
  ),
  lightPatternScale: Vec3.optional().describe(
    'Metres one tile of the light pattern image covers: along the light’s up, its right, its direction; 10.24 each by default',
  ),
})

/** A light as a schema of its own gives it: the keys that hold nothing dropped, as `Actor` does. */
export const LightActor = LightObject.transform(withoutUndefinedKeys)

const CameraProjection = z.enum(['perspective', 'orthographic'])
export const CAMERA_PROJECTIONS = CameraProjection.options

/** The focus method the editor adds to the engine's film camera (`cine.focusMethod`): a distance
 *  it measures to an actor at every frame (`focusActor`) and writes as the camera's manual focus. */
export const TRACKING = 'tracking'

/** Whether a camera focusing by `method` keeps a distance in focus: by hand, or tracked to an
 *  actor. A declaration: `levelUpgrade.ts`, which this file imports, may be evaluated first. */
export function focusesAtDistance(method: unknown): boolean {
  return method === 'manual' || method === TRACKING
}

export const CameraActor = ActorBase.extend({
  kind: z.literal('camera'),
  fov: z.number().min(10).max(150),
  /** The camera the game starts from when the level has no player start. */
  main: z.boolean(),
  projection: CameraProjection.optional().describe(
    'perspective (default): far things look small; orthographic: every size kept, as a plan',
  ),
  orthoHeight: z
    .number()
    .positive()
    .optional()
    .describe('Orthographic: metres of the world the view shows top to bottom; 10 by default'),
  near: z
    .number()
    .positive()
    .optional()
    .describe('Metres: nothing closer is drawn; 0.1 by default'),
  far: z
    .number()
    .positive()
    .optional()
    .describe(
      'Metres: the farthest an orthographic view draws, a perspective one the shadow range',
    ),
  zoom: z.number().positive().optional().describe('Magnification: 2 shows everything twice as big'),
  overscan: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe(
      'How much wider than its field it draws, 0 to 1: the view shows more around the same centre; 0 by default',
    ),
  constrainAspectRatio: z
    .boolean()
    .optional()
    .describe(
      'Keeps its picture at aspectRatio, black bars around it, whatever the screen; off by default',
    ),
  aspectRatio: z
    .number()
    .positive()
    .optional()
    .describe(
      'Width over height its picture keeps once constrainAspectRatio is on; 16:9 (1.778) by default',
    ),
  postProcess: engineFields(z.record(z.string(), JsonValue))
    .optional()
    .describe(
      "Its own post-process over the world's while it is the view (camera.setPostProcess): fields of CAMERA_POST_PROCESS_SCHEMA (engine.schema), each set where named",
    ),
  postProcessWeight: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe("How much of its post-process the view takes over the world's, 0 to 1; 1 by default"),
  cine: engineFields(z.record(z.string(), JsonValue))
    .optional()
    .describe(
      "Its lens, as the engine's film camera (camera.cine) holds it, by the engine's names: the fields engine.schema filmCamera=true lists, each with its meaning, default and bounds — focalLength (mm: named, the vertical fov follows from it and sensorHeight, fov then ignored), aperture (f-stop), focusDistance (m), sensorWidth and sensorHeight (mm, the filmback), the lens' limits, squeezeFactor, bladeCount, cropAspectRatio — and focusMethod: doNotOverride (the default here: no depth of field of its own, the level's), manual (focusDistance in focus), disable (no depth of field while it is the view), or tracking, the editor's own: focusActor kept in focus as it moves. A camera naming any is the engine's film camera, its picture the film's shape once constrainAspectRatio is on. While it is the view — the game's camera, a sequence's camera cut —, the world's one depth of field takes its focus, aperture, blades and film over the level's, given back once the view leaves it. A field given null is taken off",
    ),
  focusActor: z
    .string()
    .optional()
    .describe(
      'Tracking focus (cine.focusMethod tracking): the id of an actor of the same world kept in focus, measured along the view; one that plays nothing (gone, a spawnable out of the world) keeps the last distance',
    ),
  focusOffset: Vec3.optional().describe(
    "Tracking focus: metres from the tracked actor's origin to the point kept in focus, in its own frame (turning with it, never scaled); absent, its origin",
  ),
  focusSmoothing: z
    .number()
    .min(0)
    .optional()
    .describe(
      'Tracking focus: how fast a change of distance eases: each frame the focus goes speed × the frame’s seconds of the way to the new distance. Absent or 0, at once',
    ),
  focusPlane: z
    .boolean()
    .optional()
    .describe(
      "The editor's aid: a translucent plane at the distance in focus, facing the camera and filling its view there, drawn in the editor's viewport alone — never in the game, an export, nor a view through the camera — while its lens focuses (cine.focusMethod manual or tracking), following a keyed or tracked distance as the Sequence editor previews it; off by default",
    ),
  focusPlaneColor: Color.optional().describe(
    'The focus plane’s colour (focusPlane), drawn see-through; a violet by default',
  ),
})

const GroupActor = ActorBase.extend({ kind: z.literal('group') })

/**
 * A bone of a model open as a scene: a joint node of its glTF skeleton, its transform its rest pose
 * under its parent. The skinned meshes bend by it (`MeshActor.skin`), and an animation moves it.
 */
const BoneActor = ActorBase.extend({ kind: z.literal('bone') })

/**
 * An arm camera: the boom the player's camera hangs from. What hangs under it stands at its socket —
 * its length behind its origin (+Z), moved by its offset (`socketOf`) — so a camera under it rests
 * at 0 and looks back along it (−Z), at the origin the arm swings about. Its fields are the
 * engine's character fields of its arm, by their engine names.
 */
const ArmCameraActor = ActorBase.extend({
  kind: z.literal('armCamera'),
  character: engineFields(z.record(z.string(), JsonValue))
    .optional()
    .describe(
      'The engine character fields of the arm, by their engine names: every arm… field of engine.schema objects=character, its meaning and default there. Read by the editor its own way: armLength (metres from its origin back to its socket, +Z) and armOffset ([x, y, z] metres moving the socket in its frame) place its children; armInheritPitch false holds the tilt its camera stands at, as a top-down view does; armLag is off until set. It hangs where it stands. The engine defaults where none is set',
    ),
})

/**
 * A camera rail: a curve through its points that a mount glides along, and what hangs under it — a
 * camera — rides the mount (`mountOf`). A shot is keyed by one number, where the mount stands along
 * the rail. Drawn in the editor alone.
 */
const CameraRailActor = ActorBase.extend({
  kind: z.literal('cameraRail'),
  points: z
    .array(Vec3)
    .min(2)
    .describe(
      "The rail's control points, in order, [x, y, z] metres in its own frame: the curve passes through each, smooth (the engine's spline curve, Catmull-Rom tangents). The whole list is written at once",
    ),
  mountPosition: z
    .number()
    .min(0)
    .max(1)
    .describe(
      'Where the mount stands along the rail, by length: 0 at the first point, 1 at the last, 0.5 halfway. Keyed by a sequence (its mountPosition track) to make a tracking shot',
    ),
  lockOrientation: z
    .boolean()
    .optional()
    .describe(
      'On, the mount turns to face the way the rail runs (its −Z along the curve, kept upright), carrying its camera round the bends; off by default, it keeps the rail’s own orientation',
    ),
})

/**
 * A camera crane: a base on the ground, an arm pivoting on it — swung round the base, tilted up or
 * down — and a mount under the arm's end, which what hangs under the crane — a camera — rides
 * (`mountOf`). A shot is keyed by the arm's length, pitch and yaw. Drawn in the editor alone.
 */
const CameraCraneActor = ActorBase.extend({
  kind: z.literal('cameraCrane'),
  armLength: z
    .number()
    .min(0)
    .describe(
      "The arm's length, metres from its pivot (0.7 m above the base) out to its end, the mount hanging 0.15 m under it; 5 on a new crane. Keyed by a sequence (its armLength track)",
    ),
  armPitch: z
    .number()
    .describe(
      "The arm's tilt, degrees: positive raises its end, negative lowers it, 0 level. Keyed by a sequence (its armPitch track) for a crane up or down",
    ),
  armYaw: z
    .number()
    .describe(
      "The arm's swing round the base, degrees about its vertical axis as an actor turns about Y: positive to the left, 0 along the base's −Z. Keyed by a sequence (its armYaw track) for a sweep",
    ),
  lockMountPitch: z
    .boolean()
    .optional()
    .describe(
      'On, the mount tilts with the arm, pitching its camera the way the arm points; off by default, it stays level',
    ),
  lockMountYaw: z
    .boolean()
    .optional()
    .describe(
      "On, the mount swings with the arm, turning its camera the way the arm points; off by default, it keeps facing the base's −Z",
    ),
})

/**
 * The avatar's body as the physics holds it: the capsule the character walks and collides with, its
 * origin its centre; what hangs under it (its model) rides it. Its fields are the engine's
 * character fields of its size, by their engine names.
 */
const BodyCapsuleActor = ActorBase.extend({
  kind: z.literal('bodyCapsule'),
  character: engineFields(z.record(z.string(), JsonValue))
    .optional()
    .describe(
      'The engine character fields of the body (engine.schema objects=character): capsuleHeight (metres, feet to top), capsuleRadius (metres). The engine defaults where none is set',
    ),
})

/** Where the player's body appears when the game starts (`settings.player.mode`). Its children
 *  are the body's look and its camera's rest place: in play they travel with the body. */
const PlayerStartActor = ActorBase.extend({
  kind: z.literal('playerStart'),
  label: z
    .string()
    .optional()
    .describe(
      'Its tag, the name a scene picks this start by: the game starts at the start whose label settings.player.start names',
    ),
})

/** A trigger's shape: a box, a sphere or a capsule. */
const TriggerShape = z.enum(['box', 'sphere', 'capsule'])
export const TRIGGER_SHAPES = TriggerShape.options
type TriggerShape = z.infer<typeof TriggerShape>

/** Where a change of scene takes the player: a scene, and the Player Start they arrive at. */
export const SceneTravel = z.object({
  scene: z.string().min(1).describe('The scene the player is taken to: a .scene.json project path'),
  start: z
    .string()
    .optional()
    .describe(
      "The label of that scene's Player Start the player arrives at; absent, the start the scene names, else its first",
    ),
})
export type SceneTravel = z.infer<typeof SceneTravel>

/**
 * A change of scene the game makes with no code — a sequence event's « then », a button's click
 * —, as a trigger's door does. Its travel may be left to choose: it then does nothing.
 */
export const OpenScene = z.object({
  kind: z.literal('openScene'),
  travel: SceneTravel.optional().describe(
    'The scene, and the Player Start the player arrives at; absent, nothing opens',
  ),
})

/** An invisible volume that tells scripts when the player enters or leaves it. */
export const TriggerActor = ActorBase.extend({
  kind: z.literal('trigger'),
  shape: TriggerShape.optional().describe('box (default), sphere or capsule (upright, along Y)'),
  extent: Vec3.describe('Box: half sizes, in metres'),
  radius: z.number().positive().optional().describe('Sphere and capsule: metres; 1 by default'),
  halfHeight: z
    .number()
    .min(0)
    .optional()
    .describe('Capsule: metres from its centre to the centre of each round end; 1 by default'),
  changeScene: SceneTravel.optional().describe(
    'Takes the player to another scene as they enter the volume (a door into a house)',
  ),
})

/** The engine's joints a physics constraint stands for (`joint.*`); the path, pulley,
 *  gear and rack joints need more than one frame and wait for their own editing. */
const JointKind = z.enum([
  'fixed',
  'point',
  'hinge',
  'slider',
  'distance',
  'cone',
  'swingTwist',
  'sixDof',
])
export const JOINT_KINDS = JointKind.options
type JointKind = z.infer<typeof JointKind>

/** A six-DOF joint's axes: slides along x, y, z, turns about them. */
export const SIX_DOF_AXES = ['x', 'y', 'z', 'turnX', 'turnY', 'turnZ'] satisfies string[]

/**
 * A physics constraint: two bodies held together, or one held to the world, by a
 * joint that stands where this actor stands. Its own up (+Y) is the joint's axis: turned, it
 * aims a hinge's pin or a slider's rail. Made when the game starts.
 */
export const ConstraintActor = ActorBase.extend({
  kind: z.literal('constraint'),
  joint: JointKind.describe(
    'fixed (welded), point (ball), hinge (door, wheel), slider (drawer), distance (rope), cone, swingTwist (shoulder), sixDof',
  ),
  actorA: z.string().describe('The id of the first body: a mesh actor with physics'),
  actorB: z.string().optional().describe('The id of the second body; absent, the world'),
  limitMin: z
    .number()
    .optional()
    .describe('Hinge, swing-twist twist: degrees, -180 to 0; slider, distance: metres'),
  limitMax: z
    .number()
    .optional()
    .describe('Hinge, swing-twist twist: degrees, 0 to 180; slider, distance: metres'),
  swing: z
    .number()
    .min(0)
    .max(180)
    .optional()
    .describe('Cone and swing-twist: the half angle in degrees the axis may swing within'),
  axes: z
    .record(z.string(), z.enum(['locked', 'free']))
    .optional()
    .describe('Six-DOF: x, y, z, turnX, turnY, turnZ each locked (default) or free'),
  springFrequency: z
    .number()
    .positive()
    .optional()
    .describe('Hinge, slider, distance, six-DOF: past the limits a spring pulls back, in Hz'),
  springDamping: z.number().min(0).max(1).optional().describe('The spring damping, 0 to 1'),
  motor: z
    .enum(['none', 'velocity', 'position'])
    .optional()
    .describe(
      'Hinge, slider, swing-twist, six-DOF: a motor driving it to a velocity or a position',
    ),
  motorTarget: z
    .number()
    .optional()
    .describe('Degrees a second or degrees for a turn; metres a second or metres for a slide'),
  motorMaxForce: z
    .number()
    .positive()
    .optional()
    .describe('N·m for a turn, N for a slide; absent, no bound'),
  breakForce: z.number().positive().optional().describe('Newtons of pull past which it breaks'),
  breakTorque: z.number().positive().optional().describe('N·m of torque past which it breaks'),
})

/** The most and least a clip is sped up. */
export const PLAY_RATE = CLIP_SPEED

/**
 * How a model animates: one clip played (One animation) or the actor's `animator` graph (An
 * animation graph).
 */
export const ModelAnimation = z.object({
  mode: z
    .enum(['asset', 'graph'])
    .describe(
      'asset: plays the one clip `clip`; graph: plays the animation graph `animator` names',
    ),
  clip: z
    .string()
    .optional()
    .describe(
      "Asset mode: a clip the model ships, by its name (model.listClips), or a motion file of the project ('Animations/Run.glb'), retargeted onto the model's skeleton",
    ),
  loop: z.boolean().optional().describe('Starts over at the end; true by default'),
  playing: z
    .boolean()
    .optional()
    .describe('Plays from the start of the game; false holds the pose at `start`. True by default'),
  playRate: z
    .number()
    .min(PLAY_RATE.min)
    .max(PLAY_RATE.max)
    .optional()
    .describe('Speed: 2 plays twice as fast; 1 by default'),
  start: z
    .number()
    .min(0)
    .optional()
    .describe('Initial position: seconds into the clip it starts from; 0 by default'),
  notifies: z
    .array(
      z.object({
        clip: z.string().describe('The clip it belongs to, named as `clip` is'),
        at: z.number().min(0).describe('Seconds into that clip'),
        name: z.string().min(1).describe('The event scripts hear: game.on(name)'),
      }),
    )
    .optional()
    .describe(
      "Notifies: events at a time of a clip, put on the game's bus whenever this actor plays it",
    ),
})
export type ModelAnimation = z.infer<typeof ModelAnimation>

/** A compiled Trillion3D model: a project path to its `manifest.json`. */
const ModelActor = ActorBase.extend({
  kind: z.literal('model'),
  source: z.string(),
  /** Plays the animation graph at `graph` (`*.anim.json`) off the movement of the actor `body`. */
  animator: z.object({ graph: z.string(), body: z.string() }).optional(),
  animation: ModelAnimation.optional(),
  ragdoll: engineFields(z.record(z.string(), JsonValue))
    .optional()
    .describe(
      "Ragdoll: in play, the model's skeleton is simulated by the ragdoll its compile fitted (model.ragdoll), its controls as RAGDOLL_SCHEMA.ragdoll names them (mode, strength, hold; engine.describe); {} runs them at their defaults, absent none",
    ),
  ragdollAsset: z
    .string()
    .optional()
    .describe(
      'The ragdoll asset (.physics.json) its ragdoll is made of in place of the one its compile fitted',
    ),
})

/** A Particle Effect: a particle system (`*.particles.json`) played where it stands. */
const ParticleEffectActor = ActorBase.extend({
  kind: z.literal('particleEffect'),
  system: z
    .string()
    .describe('The particle system it plays, a project path (`Effects/Fire.particles.json`)'),
  autoActivate: z
    .boolean()
    .optional()
    .describe('Auto Activate: plays from the start of the game; true by default'),
  parameters: z
    .record(z.string(), z.union([z.number(), Vec3, Color]))
    .optional()
    .describe('User parameter values by name, over the system’s own (a float, [x, y, z], #rrggbb)'),
})

/** An Ambient Sound: a sound of the project played where it stands, as its fields say. */
const AmbientSoundActor = ActorBase.extend({
  kind: z.literal('ambientSound'),
  sound: z
    .string()
    .describe('The sound it plays, a project path (`Audio/Wind.ogg`); empty plays nothing'),
  autoActivate: z
    .boolean()
    .optional()
    .describe(
      'Plays from the start of the game; false waits for game.sound(its name).play(); true by default',
    ),
  loop: z.boolean().optional().describe('Starts over at its end; true by default'),
  volume: z
    .number()
    .min(0)
    .max(4)
    .optional()
    .describe('Multiplies the file’s volume; 1 by default'),
  pitch: z
    .number()
    .min(0.125)
    .max(4)
    .optional()
    .describe('Playback rate: 2 plays an octave up and twice as fast; 1 by default'),
  startTime: z.number().min(0).optional().describe('Seconds into the sound it starts from; 0'),
  fadeIn: z.number().min(0).optional().describe('Seconds it fades in over when it starts; 0'),
  group: SoundGroup.optional().describe(
    'Its Sound Class: music, sfx or voice (Project Settings › Audio); absent, Master alone',
  ),
  attenuation: Attenuation.optional().describe(
    'How it fades with distance and where it is heard from: each absent field keeps its default',
  ),
})

/** An Audio Volume: a box whose reverb the listener inside hears, its walls on the sounds. */
const AudioVolumeActor = ActorBase.extend({
  kind: z.literal('audioVolume'),
  extent: Vec3.describe('Half sizes, in metres'),
  priority: z
    .number()
    .optional()
    .describe('Where volumes overlap, the highest priority wins; 0 by default'),
  enabled: z.boolean().optional().describe('true by default'),
  reverb: Reverb.optional().describe('Reverb Settings and the reverb effect: the room it makes'),
  ambientZone: AmbientZone.optional().describe(
    'Ambient Zone Settings: how its sounds are heard from outside, and the outside from in',
  ),
})

/**
 * A Fog Sphere: a ball of fog placed in the scene (the engine's `object.fogSphere`), seen in the
 * editor and in the game. Its radius is five metres times its largest scale; its fog also thins out
 * with height, along its own up.
 */
const FogSphereActor = ActorBase.extend({
  kind: z.literal('fogSphere'),
  radialDensity: z
    .number()
    .min(0)
    .optional()
    .describe(
      "How thick the fog is at the sphere's centre, per metre, thinning out to nothing at its surface; 1 by default, 0 shows no fog at all",
    ),
  heightDensity: z
    .number()
    .min(0)
    .optional()
    .describe(
      'How thick the fog layered by height is at heightOffset, per metre; 1 by default, 0 shows no fog at all: the two densities multiply',
    ),
  heightFalloff: z
    .number()
    .min(FOG_SPHERE_RANGES.heightFalloff.min)
    .optional()
    .describe(
      'How fast the fog thins out going up: a small value fills the sphere, a large one keeps a thin layer; 1000 by default',
    ),
  heightOffset: z
    .number()
    .optional()
    .describe(
      'The height the layer stands at, in radii of the sphere: 0 its centre (the default), -1 its bottom, 1 its top',
    ),
  scatteringDistribution: z
    .number()
    .min(FOG_SPHERE_RANGES.scatteringDistribution.min)
    .max(FOG_SPHERE_RANGES.scatteringDistribution.max)
    .optional()
    .describe(
      'Where the fog sends the light: 0 every way alike, toward 0.999 straight on, a halo round a light seen through it; 0.2 by default',
    ),
  albedo: Color.optional().describe(
    'The colour the fog gives the light it scatters; white by default',
  ),
  emissive: Color.optional().describe(
    'The colour of the light the fog gives off by itself; black by default, none',
  ),
  emissiveIntensity: z
    .number()
    .min(0)
    .optional()
    .describe('How strong that light is: it multiplies emissive; 1 by default'),
  startDistance: z
    .number()
    .min(0)
    .optional()
    .describe(
      'Metres from the eye before which the fog does not show; 0 by default. The engine setting fogSphereStartDistance (10 by default) holds every sphere above its own value',
    ),
  sortPriority: z
    .number()
    .int()
    .min(FOG_SPHERE_RANGES.sortPriority.min)
    .max(FOG_SPHERE_RANGES.sortPriority.max)
    .optional()
    .describe(
      'Where fog spheres overlap: a lower one is drawn behind a higher one, whatever their distance; 0 by default',
    ),
})

/** A number of the engine's own, held to the range the engine holds it to; absent, its default. */
const held = ({ min, max }: HeldRange, description: string) => {
  let number = z.number()
  if (min !== undefined) number = number.min(min)
  if (max !== undefined) number = number.max(max)
  return number.optional().describe(description)
}

/**
 * A Planar Reflection: a mirror the scene is drawn in again (the engine's
 * `object.planarReflection`), its plane the actor's own XZ, facing its up (+Y). It reaches 20 metres
 * each way along X and Z times its scale; what stands near the plane and faces it reads its image.
 */
const PlanarReflectionActor = ActorBase.extend({
  kind: z.literal('planarReflection'),
  normalDistortionStrength: held(
    MIRROR.normalDistortionStrength,
    'How much the relief of the surface (its normal map) bends the image, in metres; 5 by default, 0 a still mirror',
  ),
  prefilterRoughness: held(
    MIRROR.prefilterRoughness,
    'How much the image is blurred, which hides its low resolution; 0.01 by default, 0 no blur',
  ),
  prefilterRoughnessDistance: held(
    MIRROR.prefilterRoughnessDistance,
    'Metres behind the mirror at which that blur is whole: nearer things stay sharper; 100 by default',
  ),
  screenPercentage: held(
    MIRROR.screenPercentage,
    "The image's size, as a percentage of the view's: sharper and slower toward 100; 50 by default",
  ),
  extraFov: held(
    MIRROR.extraFov,
    'Degrees the image is drawn wider than the view, for a relief that reads past its edges; 0 by default',
  ),
  distanceFromPlaneFadeoutStart: held(
    MIRROR.distanceFromPlaneFadeoutStart,
    'Metres from the plane at which a surface starts to lose the reflection; 0.6 by default',
  ),
  distanceFromPlaneFadeoutEnd: held(
    MIRROR.distanceFromPlaneFadeoutEnd,
    'Metres from the plane past which a surface has none of the reflection; 1 by default',
  ),
  angleFromPlaneFadeStart: held(
    MIRROR.angleFromPlaneFadeStart,
    'Degrees a surface leans from the plane at which it starts to lose the reflection; 20 by default',
  ),
  angleFromPlaneFadeEnd: held(
    MIRROR.angleFromPlaneFadeEnd,
    'Degrees a surface leans from the plane past which it has none of the reflection; 30 by default',
  ),
  hiddenActors: z
    .array(z.string().min(1))
    .optional()
    .describe(
      'Actors the mirror leaves out of its image, by id, each with everything under it — the water plane it lies on, a wall in the way —; the scene still shows them. The whole list at once',
    ),
})

export const CubeCaptureShape = z.enum(['box', 'sphere'])

/**
 * A Cube Capture: what a room looks like from its middle, taken in the scene, which the surfaces in
 * its reach read as their reflection where the screen holds none (the engine's
 * `object.cubeCapture`). A box is the actor's scale, a half size of 1 metre each way at 1; a sphere
 * has a radius of its own, which no scale stretches.
 */
const CubeCaptureActor = ActorBase.extend({
  kind: z.literal('cubeCapture'),
  shape: CubeCaptureShape.describe(
    'What it reaches over: "box" a room, its half sizes in metres the actor\'s scale; "sphere" an open place, influenceRadius round it',
  ),
  influenceRadius: held(
    CAPTURE.influenceRadius,
    'Metres, a sphere alone: how far it reaches, whatever the scale; 30 by default',
  ),
  boxTransitionDistance: held(
    CAPTURE.boxTransitionDistance,
    'Metres, a box alone: how far inside its faces its reflections fade out; 1 by default',
  ),
  brightness: held(CAPTURE.brightness, "Multiplies the capture's light; 1 by default, 0 none"),
  captureOffset: Vec3.optional().describe(
    "Metres from the actor to the point the room is captured from, along the world's axes: out of a piece of furniture that stands in its middle; [0, 0, 0] by default",
  ),
})

/** A number over 0: a size, a length, a density. */
const aboveZero = z.number().positive().max(100_000).optional()
/** A share, from none to all. */
const share = z.number().min(0).max(1).optional()
const fromZero = z.number().min(0).optional()

/**
 * A Water: a flat surface at the actor's height, drawn as the engine's thin water and floated in by
 * the bodies of the game (`world.physics.water`). Absent, a field is a clear lake's
 * (`WATER_DEFAULTS`). Its light patterns and its small ripples are the scene's engine settings
 * (`thinWaterCaustics`, `thinWaterRipples`), one for every water.
 */
const WaterActor = ActorBase.extend({
  kind: z.literal('water'),
  width: aboveZero.describe("Metres along the actor's X; 20 by default"),
  length: aboveZero.describe("Metres along the actor's Z; 20 by default"),
  depth: aboveZero.describe(
    'Metres from the surface to the bottom, for a camera under it alone; absent, the engine finds the ground under it',
  ),
  tint: Color.optional().describe(
    'The colour a white floor takes `visibility` metres down; "#a5d8da" by default',
  ),
  visibility: z
    .number()
    .min(0.05)
    .max(1000)
    .optional()
    .describe('Metres of water that give a white floor the tint: more is clearer; 6 by default'),
  cloudiness: share.describe(
    'How much light the water throws back before the floor, as mud or plankton does, 0 to 1; 0.03 by default',
  ),
  roughness: share.describe('How blurred its reflections are, 0 to 1; 0.03 by default'),
  underwater: z
    .boolean()
    .optional()
    .describe('Whether the image changes when the camera goes under the surface; true by default'),
  waveHeight: z
    .number()
    .min(0)
    .max(50)
    .optional()
    .describe(
      'Metres from the still surface to the highest crest; 0 a still water; 0.03 by default',
    ),
  waveLength: z
    .number()
    .min(0.2)
    .max(1000)
    .optional()
    .describe('Metres from crest to crest of the longest wave; 3 by default'),
  waveDirection: z
    .number()
    .optional()
    .describe('Degrees from the world X toward the world Z the waves run to; 20 by default'),
  waveSteepness: share.describe('0 round waves, 1 the sharpest crests; 0.3 by default'),
  waveSpread: share.describe(
    'How far the smaller waves stray from the direction: 0 all run the same way, 1 a natural sea; 1 by default',
  ),
  wavePhase: z
    .number()
    .optional()
    .describe('Degrees the waves are ahead by at the start; 0 by default'),
  reflectivity: share.describe(
    'How much light the surface mirrors when seen straight on; 0.25, water, by default',
  ),
  refractionIndex: z
    .number()
    .min(1)
    .max(3)
    .optional()
    .describe('How much the water bends what is seen through it: 1 not at all; 1.33 by default'),
  forwardScattering: z
    .number()
    .min(-0.95)
    .max(0.95)
    .optional()
    .describe(
      'Where the light its cloudiness throws back goes: 0 every way, up to 0.95 onward, down to -0.95 back; 0.2 by default',
    ),
  behindColor: Color.optional().describe(
    'A colour what is seen through the water is multiplied by; "#ffffff", none, by default',
  ),
  cover: share.describe(
    'How much an opaque layer hides the water, as foam or algae: 0 none, by default, 1 the layer alone',
  ),
  coverColor: Color.optional().describe('The colour of that layer; "#ffffff" by default'),
  density: aboveZero.describe(
    'kg/m³: a body lighter than it floats; 1000, fresh water, by default, 1025 sea water',
  ),
  linearDrag: fromZero.describe('How much the water slows a body down; 0.5 by default'),
  angularDrag: fromZero.describe('How much the water slows the turning of a body; 0.05 by default'),
  current: Vec3.optional().describe(
    'Metres a second along the world axes: the current that carries the bodies; [0, 0, 0] by default',
  ),
  yield: fromZero.describe(
    'Pa, a mud: the push it stands before a body sinks in; 0, water, by default, 2000 to 5000 a soft mud',
  ),
  suction: fromZero.describe(
    'Pa, a mud: what holds a body that comes out of it; 0, water, by default, 5000 to 10000 a mud',
  ),
  overlapPriority: z
    .number()
    .int()
    .min(-1000)
    .max(1000)
    .optional()
    .describe(
      'Its rank: the highest of the scene is the one water the bodies float in, whose waves are drawn, and the one a camera inside several is under; 0 by default',
    ),
})

export const WaterExclusionMode = z.enum(['allExceptListed', 'onlyListed'])

/**
 * A Water Exclusion: a box where no water is drawn and no camera is under water, the inside of a
 * boat (the engine's `object.waterExclusion`). Its sides in metres are the actor's scale.
 */
const WaterExclusionActor = ActorBase.extend({
  kind: z.literal('waterExclusion'),
  mode: WaterExclusionMode.describe(
    'Which waters it cuts: "allExceptListed" every one but those of `waters`; "onlyListed" those of `waters` alone',
  ),
  waters: z
    .array(z.string().min(1))
    .optional()
    .describe('The Water actors `mode` speaks of, by id. The whole list at once'),
})

/** When a sequence player starts its sequence. */
const SequencePlayerStart = z.enum(['start', 'trigger', 'event', 'script'])
export const SEQUENCE_PLAYER_STARTS = SequencePlayerStart.options

/** What a sequence player does once its sequence has ended. */
const SequencePlayerEnd = z.enum(['nothing', 'openScene', 'playSequence'])
export const SEQUENCE_PLAYER_ENDS = SequencePlayerEnd.options

/** The fastest a sequence player runs its sequence's head. */
export const MAX_PLAY_RATE = 16

/**
 * A Sequence Player: what plays a Level Sequence (`.seq.json`) in its scene, as the professional
 * editors' Level Sequence Actor — when it starts, how it plays, what it does to the game while it
 * plays and once it has ended, and which actors of the scene stand in for the sequence's bindings.
 * Seen in the editor, never in the game.
 */
const SequencePlayerActor = ActorBase.extend({
  kind: z.literal('sequencePlayer'),
  sequence: z
    .string()
    .optional()
    .describe(
      'The Level Sequence it plays, a .seq.json project path (Sequences/Intro.seq.json); absent or empty, it plays nothing',
    ),
  when: SequencePlayerStart.optional().describe(
    "When it plays: start (the default) as the scene starts; trigger as the player enters the trigger actor `trigger` names (each time they enter); event each time `event` is put on the game's bus (game.emit(name) from a script, or a sequence's event); script never by itself, a script plays it with game.sequence(its name, or its sequence's)",
  ),
  trigger: z
    .string()
    .optional()
    .describe('when trigger: the id of the trigger actor of this scene the player enters'),
  event: z
    .string()
    .optional()
    .describe("when event: the name of the event of the game's bus that starts it"),
  loop: z
    .boolean()
    .optional()
    .describe('Starts over at its end instead of finishing; off by default'),
  playRate: z
    .number()
    .gt(0)
    .max(MAX_PLAY_RATE)
    .optional()
    .describe('How fast its head runs: 2 plays twice as fast, the sounds too; 1 by default'),
  pauseAtEnd: z
    .boolean()
    .optional()
    .describe(
      "Holds its last frame at its end, its tracks not completed and its camera cut kept on air (the engine's pauseAtEnd): a camera cut held so leaves a player on foot standing still, the game's camera off air, until a script stops the sequence (game.sequence(name).stop()). Off by default",
    ),
  lockControls: z
    .boolean()
    .optional()
    .describe(
      "While it plays, the player's controls do nothing — walk, jump, look, drive, fly —; scripts still read the keys. The body falls and lands as the physics carries it, but on foot while one of its camera cuts is on air: the character then stands where it was, neither falling nor walking, locked or not. Off by default",
    ),
  hidePlayer: z
    .boolean()
    .optional()
    .describe("While it plays, the player's avatar is hidden; off by default"),
  hideHud: z
    .boolean()
    .optional()
    .describe(
      "While it plays, the HUD's texts and messages (game.ui.text, game.ui.message) are hidden; the interfaces stay, a pause menu opened meanwhile shown. Off by default",
    ),
  carryOver: z
    .boolean()
    .optional()
    .describe(
      "Plays on through a change of scene (game.loadScene, a trigger's door, an end or an event opening a scene, game.restart) instead of stopping with the scene — never into game.newGame, which starts with nothing playing: once the next scene starts it plays on from where its head stood — the head waits while that scene loads —, the actors it carries (spawnables) and its camera cuts to them going on, its Player binding on that scene's avatar. Elsewhere its bindings to actors of the scene it began in, and the binding overrides, play nothing; back in that scene, they play again. A Sequence Player of the next scene playing the same sequence as that scene starts takes it on from its head: one play. game.sequence reaches it there. What it holds (controls, avatar, HUD) is held in the next scene too, given back at its end. Off by default: a change of scene stops it",
    ),
  skipKey: z
    .string()
    .optional()
    .describe(
      'A key that skips it while it plays, by KeyboardEvent.code (Space, Enter, KeyE; Escape also leaves the pointer lock in a browser): its head runs to its end, telling the events it passes, and it ends as if it had finished — what it does at its end included. The press that started it skips nothing. Absent or empty (the default), none',
    ),
  atEnd: SequencePlayerEnd.optional().describe(
    'Once it has ended (finished or skipped, not stopped by a script): nothing (the default); openScene takes the player to `endScene`; playSequence plays `endSequence` as game.sequence(that name) does — the first sequence player of this scene that plays it, with its own settings, else that sequence on its own. A loop never finishes by itself: only its skipKey ends it, its atEnd then running',
  ),
  endScene: SceneTravel.optional().describe(
    'atEnd openScene: the scene, and where the player arrives',
  ),
  endSequence: z
    .string()
    .optional()
    .describe(
      'atEnd playSequence: the sequence played next, as game.sequence finds it — its .seq.json project path, its file name (Intro), or the name of a sequence player of this scene',
    ),
  bindings: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      "Binding overrides, for this scene: a binding id of the sequence (levelSequence.get) → the id of the actor of this scene that takes its place, its camera cuts following it; a binding not named keeps its own actor. The sequence's Player binding always plays the player's avatar",
    ),
})

/**
 * How a sequence plays and what it does to the game, as a Sequence Player sets it: what a script
 * gives `game.playSequence`, each setting left out at the player's default. A key it does not
 * know is refused, as a misspelt setting would be lost.
 */
export const SequencePlaySettings = SequencePlayerActor.pick({
  loop: true,
  playRate: true,
  pauseAtEnd: true,
  lockControls: true,
  hidePlayer: true,
  hideHud: true,
  carryOver: true,
  skipKey: true,
  atEnd: true,
  endScene: true,
  endSequence: true,
}).strict()
export type SequencePlaySettings = z.infer<typeof SequencePlaySettings>

const ActorUnion = z.discriminatedUnion('kind', [
  MeshActor,
  LightObject,
  CameraActor,
  GroupActor,
  BoneActor,
  ArmCameraActor,
  CameraRailActor,
  CameraCraneActor,
  BodyCapsuleActor,
  PlayerStartActor,
  TriggerActor,
  ModelActor,
  ConstraintActor,
  ParticleEffectActor,
  AmbientSoundActor,
  AudioVolumeActor,
  FogSphereActor,
  PlanarReflectionActor,
  CubeCaptureActor,
  WaterActor,
  WaterExclusionActor,
  SequencePlayerActor,
])

/**
 * The keys that hold undefined dropped, as if never set (a file an agent took off with null
 * decodes to undefined). Every actor schema passes it — `Actor`, which every edit, add, paste and
 * load goes through, and `LightActor`, the one kind with such fields — so `'iesProfile' in actor`
 * is false whichever is parsed.
 */
function withoutUndefinedKeys<T extends object>(actor: T): T {
  // as: the same actor, minus the keys that hold nothing
  return Object.values(actor).includes(undefined) ? (defined(actor) as T) : actor
}

// A camera's lens written before it was its film camera's comes in as it is now (`upgradedCamera`):
// every load, paste, edit and patch goes through here.
export const Actor = z.preprocess(upgradedCamera, ActorUnion).transform(withoutUndefinedKeys)
export type Actor = z.infer<typeof Actor>
export type ActorKind = Actor['kind']

/** A field whose whole value is the engine's by its names, taken as it comes. */
const EngineTree = engineFields(z.unknown()).optional()

/**
 * A patch of an actor's fields as `level.updateActor` and `levelSequence.updateSpawn` take it:
 * checked once laid over its actor (`patchedActor`), so any field here. The fields an actor holds
 * of the engine's by its names — `engine`, `partition`, an arm's or a body's `character`, a
 * camera's `cine` and `postProcess`, a model's `ragdoll` — are read under the names they hold now,
 * as its file is (`engineFields`); the rest — its name, its tags, its components' props — as given.
 */
export const ActorPatch = z.looseObject({
  engine: EngineTree,
  partition: EngineTree,
  character: EngineTree,
  cine: EngineTree,
  postProcess: EngineTree,
  ragdoll: EngineTree,
})
export type MeshActor = z.infer<typeof MeshActor>
export type LightActor = z.infer<typeof LightActor>
export type CameraActor = z.infer<typeof CameraActor>
export type TriggerActor = z.infer<typeof TriggerActor>
type ModelActor = z.infer<typeof ModelActor>
export type ConstraintActor = z.infer<typeof ConstraintActor>
export type ActorOf<K extends ActorKind> = Extract<Actor, { kind: K }>

/** One part of the engine's sky module: on, off, or on with fields (`engine.schema` sky). */
const SkyPart = z.union([z.boolean(), engineFields(z.record(z.string(), JsonValue))])

/** The sky said part by part: a part left unnamed is on, as the engine reads it. */
const SkyByPart = z.object({
  atmosphere: SkyPart.optional(),
  sun: SkyPart.optional(),
  skyLight: SkyPart.optional(),
  heightFog: SkyPart.optional(),
  clouds: SkyPart.optional(),
})

/** The engine's sky module exactly as `scene.sky` takes it: every part on, off, or by part. */
export const Sky = z.union([z.boolean(), SkyByPart])
export type Sky = z.infer<typeof Sky>
export const SKY_PARTS = [
  'atmosphere',
  'sun',
  'skyLight',
  'heightFog',
  'clouds',
] satisfies (keyof Exclude<Sky, boolean>)[]
export type SkyPartName = (typeof SKY_PARTS)[number]

/** How the game is played: a walking body seen from its eyes, behind it or from above, or a machine. */
export const PlayerMode = z.enum(['firstPerson', 'thirdPerson', 'topDown', 'vehicle', 'aircraft'])
export type PlayerMode = z.infer<typeof PlayerMode>

/** The modes a project plays every scene with: a vehicle or an aircraft drives an actor of one scene. */
export const OnFootMode = z.enum(['firstPerson', 'thirdPerson', 'topDown'])

/**
 * Whether the player walks a body rather than drives an actor. A scene naming no mode plays its
 * project's, which is always on foot.
 */
export const isOnFoot = (mode: PlayerMode | undefined): boolean =>
  mode === undefined || OnFootMode.safeParse(mode).success

/**
 * The engine's character fields a project or a scene sets (`engine.schema` objects=character),
 * by name, in the engine's own units; the engine's defaults where none is set. Checked against the
 * schema by the engine as they are written (`character.ts`).
 */
export const CharacterFields = engineFields(z.record(z.string(), JsonValue))
export type CharacterFields = z.infer<typeof CharacterFields>

/** The arm's length, offset, pitch, pivot and parent: where the arm camera and the avatar's camera
 *  actor stand say them (`armOfSeat`), so neither a row nor a setting does. */
export const SEATED_ARM_FIELDS: readonly string[] = [
  'armLength',
  'armOffset',
  'armPitch',
  'armPivot',
  'armParent',
]

/** A number field of the character, as set; undefined where none is, or not a number. */
export function characterNumber(
  fields: CharacterFields | undefined,
  field: string,
): number | undefined {
  const value = fields?.[field]
  return typeof value === 'number' ? value : undefined
}

/** The mode a project that names none plays: through the eyes. */
export const DEFAULT_PLAYER_MODE = 'firstPerson' satisfies PlayerMode

/** Where a vehicle's or an aircraft's chase camera hangs off what is driven or flown. */
export const PlayCamera = z.object({
  /** Metres from the aimed point back to the camera. */
  distance: z.number().min(0),
  /** Metres above the played body's origin (a character's feet, a machine's centre) it aims at. */
  height: z.number(),
  /** Fixed tilt of the view in degrees (top down); absent, the player's look or the avatar's pitch. */
  pitch: z.number().min(-89).max(89).optional(),
  /** Seconds the camera trails what it follows; 0 welds it. */
  lag: z.number().min(0).optional(),
  /** Whether a wall between the body and the camera pulls the camera in. */
  collision: z.boolean().optional(),
})
export type PlayCamera = z.infer<typeof PlayCamera>

/** A welded camera with no length: the avatar's own nose, 4 m back, as ADS's third person. */
export const CHASE_DEFAULTS: PlayCamera = { distance: 4, height: 1.7 }

/** The display curve a post pass draws through: none, or the engine's filmic one. */
export const ToneMapping = z.enum(['none', 'filmic'])

/** The picture's own look: world members and effect passes the engine settings by field miss. */
export const PostSettings = z.object({
  /** `world.exposure`: a fixed multiplier of the light, or `auto` (the engine's default). */
  exposure: z.union([z.number().positive(), z.literal('auto')]).optional(),
  /** `world.toneMapping`: the display curve; its method is `colorGrading`'s `tonemappingMethod`. */
  toneMapping: ToneMapping.optional(),
  /** `world.vignette`: 0 none, 0.4 the engine's default. */
  vignette: z.number().min(0).optional(),
  /** `world.sharpness`, 0 to 10. */
  sharpness: z.number().min(0).max(10).optional(),
  /** The options of `effect.bloom` (`intensity`, `threshold`, `sizeScale`…), on the world's bloom pass. */
  bloom: engineFields(z.record(z.string(), JsonValue)).optional(),
  /**
   * The picture of how a point of light spreads, by project path: the kernel the bloom's
   * `convolution` method draws with (`effect.bloom`'s `convolution.kernel`), which needs one.
   */
  bloomKernel: z.string().min(1).optional(),
  /** The options of `effect.motionBlur` (`amount`, `max`…), on the world's motion blur pass. */
  motionBlur: engineFields(z.record(z.string(), JsonValue)).optional(),
  /** The options of `effect.depthOfField` (`focusDistance` in metres, `aperture` f-stop…), added as a pass. */
  depthOfField: engineFields(z.record(z.string(), JsonValue)).optional(),
  /** The post-process materials: material files (`.mtlx`) joined to the image. */
  materials: z
    .array(
      z.object({
        path: z.string().min(1),
        /** How much of the material joins the image, above 0 and at most 1. */
        weight: z.number().gt(0).max(1).default(1),
      }),
    )
    .optional(),
})
export type PostSettings = z.infer<typeof PostSettings>

export const LevelSettings = z.object({
  /** The engine's physical sky: air, sun, sky light, height fog, clouds. */
  sky: Sky,
  /** Background colour where there is no sky. */
  background: Color,
  /**
   * What hangs behind the level beside the sky's parts, by project path: a sky document (a `.gltf`
   * under the skyboxes folder), a picture or a 360° video. `null`, or absent as in every level
   * written before it, hangs nothing.
   */
  skybox: z.string().min(1).nullable().optional(),
  /**
   * The parts of the sky turned as a picture came to stand alone, each as it stood before
   * (`withSkyParts`): an engine part has no « off with its fields », so they wait here, given back
   * as the picture comes down. Empty for a picture behind the physical sky; absent while nothing
   * hangs, and in every level written before it.
   */
  skyAside: SkyByPart.optional(),
  /** Gravity along -Y in m/s². */
  gravity: z.number(),
  /**
   * How the player plays, and the body or machine they play. The mode, the speeds and the jumps
   * are the project's game mode (`gameMode.ts`) wherever the scene holds none of its own.
   */
  player: z.object({
    /** Absent: the project's, first person in a project that names none. */
    mode: PlayerMode.optional(),
    character: CharacterFields.optional().describe(
      'On foot: the engine character fields this scene sets over its project’s game mode (engine.schema objects=character: walk, jump, body, look, crouch, swim, fly, the follow camera’s lag and collision…), each in the engine’s units, radians for an angle; a field given null takes the project’s again. The arm camera’s length, offset and pitch are the Player Start’s camera actor’s place, not fields',
    ),
    /** Degrees a second the body turns toward where it walks, or looks in first person; absent,
     *  the project's, else at once. */
    turnSpeed: z.number().min(0).optional(),
    /** Vehicle and aircraft: the chase camera off the actor driven or flown. */
    camera: PlayCamera.optional(),
    /** Vehicle and aircraft: the name of the actor driven or flown, a vehicle or an aeroplane in
     *  its own Details. */
    avatar: z.string().optional(),
    /** The label (tag) of the Player Start the game begins at; absent, or
     *  naming none, the first start. */
    start: z.string().optional(),
  }),
  /** Below this height the player respawns at the player start. */
  killZ: z.number(),
  /** This level's engine settings, over the project's. */
  engine: EngineSettings.optional(),
  /** Exposure, display curve, vignette, bloom, motion blur and depth of field of this level. */
  post: PostSettings.optional(),
  /**
   * The interfaces (`.ui.json` project paths) shown over the game when it starts, bottom first.
   * Absent: the project's; empty: none, whatever the project shows.
   */
  gui: z.array(z.string()).optional(),
  /**
   * The player's control map (a `.input.json` project path). Absent: the project's; null: the
   * built-in keys, whatever the project chose.
   */
  controls: z.string().nullable().optional(),
})
export type LevelSettings = z.infer<typeof LevelSettings>

type NullableShape<T extends z.ZodRawShape> = { [K in keyof T]: z.ZodNullable<T[K]> }

/** Each field of `shape` that may also be given null, which a patch reads as « take it away ». */
export function nullableFields<T extends z.ZodRawShape>(shape: T): z.ZodObject<NullableShape<T>> {
  const fields = Object.entries(shape).map(([key, field]) => [key, z.nullable(field)])
  // `as`: built key by key from `shape`, which `Object.fromEntries` widens to strings.
  return z.object(Object.fromEntries(fields) as NullableShape<T>)
}

/** A change of a scene's player: only the fields it names change; one given null is taken away. */
export const PlayerPatch = nullableFields(LevelSettings.shape.player.shape)
export type PlayerPatch = z.infer<typeof PlayerPatch>

/** How many bookmarks a level holds: one per digit key, 0 to 9. */
export const BOOKMARK_SLOTS = 10

/** Where the editor camera stood and looked when a bookmark was placed, in metres. */
export const CameraBookmark = z.object({
  slot: z
    .number()
    .int()
    .min(0)
    .max(BOOKMARK_SLOTS - 1),
  position: Vec3,
  target: Vec3,
})
export type CameraBookmark = z.infer<typeof CameraBookmark>

export const Level = z.object({
  format: z.literal(LEVEL_FORMAT),
  version: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(LEVEL_VERSION),
  ]),
  id: z.string(),
  name: z.string(),
  settings: LevelSettings,
  /** Flat list, parents before their children; the hierarchy is read from `parentId`. */
  actors: z.array(Actor),
  /**
   * Its HLOD layers and streaming grids, in the compiler's form (`hlod`, `partitionGrids`). Kept for
   * the scene's build; each actor's own rule stands on it.
   */
  partition: engineFields(z.record(z.string(), JsonValue)).optional(),
  /** The editor camera, kept so a level reopens where it was left. */
  editorCamera: z.object({ position: Vec3, target: Vec3 }).optional(),
  /** The camera bookmarks, saved with the level. */
  bookmarks: z.array(CameraBookmark).optional(),
  /** Terrains and prop scatters, in AI Desktop Studio's `world.layers` shape (`world.ts`). */
  world: LevelWorld.optional(),
  /** Painted foliage and procedural volumes, the Foliage mode's (`foliage.ts`). */
  foliage: LevelFoliage.optional(),
  /** Landscape splines and paint layers' Layer Infos, which ADS's world has no room for. */
  landscape: LevelLandscape.optional(),
})
export type Level = z.infer<typeof Level>

export const DEFAULT_SETTINGS: LevelSettings = {
  sky: true,
  background: '#33363b',
  gravity: 9.81,
  // Everything the project's game mode says: a new scene plays as the project does.
  player: {},
  killZ: -30,
}

/**
 * A level read from disk or from an agent: validated, with a readable reason when refused, and
 * brought to this version (`levelUpgrade.ts`): a scene of version 1 holds outright what it played.
 */
export function parseLevel(
  input: unknown,
): { ok: true; level: Level } | { ok: false; error: string } {
  const parsed = Level.safeParse(upgradedLevel(input))
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) }
  return { ok: true, level: parsed.data }
}
