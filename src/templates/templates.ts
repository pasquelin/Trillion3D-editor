import {
  mdiAirplane,
  mdiAutoFix,
  mdiCarHatchback,
  mdiCubeOutline,
  mdiEyeOutline,
  mdiGrid,
  mdiGridLarge,
  mdiHomeOutline,
  mdiMovieOpenOutline,
  mdiSpotlightBeam,
  mdiVideoOutline,
} from '@mdi/js'
import type { Actor, Component, Level, LevelSettings, Vec3 } from '@/model/level'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { SCENE_EXTENSION } from '@/model/project'
import type { TemplateFamily } from '@/model/templateFamily'
import {
  aimed,
  box,
  camera,
  degrees,
  group,
  level,
  light,
  LYING_FLAT,
  mesh,
  model,
  playerStart,
  surface,
  type Placement,
} from './build'
import { car, CAR_ARM, CAR_NAME, carCamera, circuit, VEHICLE, WHEEL_NAMES } from './circuit'
import { ENVIRONMENT_FAMILIES } from './environments/families'
import { environmentLevel, type Environment } from './environments/kit'
import { AIRCRAFT, airfield, MOUNTAIN_WORLD, mountains, plane, PLANE_NAME } from './flight'
import { standBack } from './framing'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { CHARACTER_GRAPH, HERO_ASSETS, HERO_MANIFEST, type TemplateAsset } from './hero'
import { inputMapFile } from './inputMaps'
import { look, NEW_SCENE, PRESETS, type World } from './look'
import { behaviour, playground, STAND_IN_Z } from './playground'
import {
  CAR_SCRIPT,
  FOLLOW_SCRIPT,
  LOOK_AT_SCRIPT,
  ORBIT_SCRIPT,
  PATH_SCRIPT,
  PATROL_SCRIPT,
  PLANE_SCRIPT,
  PLAYER_SCRIPT,
  scriptPath,
  SHOT_SCRIPT,
} from './scripts'

/**
 * What a new project starts from: AI Desktop Studio's eleven scene templates, the same ids in the
 * same order, each the same level (`sceneTemplates.ts` and the levels it lays), then the editor's
 * own moods and sets (`environments/`). Agents list them with `project.templates`.
 */
export type ProjectTemplate = {
  id: string
  /** i18n keys. */
  title: string
  description: string
  icon: string
  levels: () => Record<string, Level>
  scripts: Record<string, string>
  /** Other text files of the new project, by path (an animation graph…). */
  files: Record<string, string>
  /** Folders of the app copied into the new project (the mascot). */
  assets: TemplateAsset[]
}

/** A new project's scene, in the folder the scenes role starts in. */
export const MAIN = `${DEFAULT_ROLE_PATHS.scenes}/Main${SCENE_EXTENSION}`

const ORIGIN: Vec3 = [0, 0, 0]
const KEY_LIGHT: Vec3 = [5, 10, 7.5]

/** ADS's `sun`: a white directional light aimed at the origin, throwing the shadows. */
const sun = (intensity: number, position: Vec3 = KEY_LIGHT): Actor =>
  light('directional', 'DirectionalLight', '#ffffff', intensity, {
    position,
    rotation: aimed(position, ORIGIN),
  })

const ambient = (intensity: number): Actor =>
  light('ambient', 'AmbientLight', '#404040', intensity, { position: ORIGIN })

/** Sky above, bounced pale ground below: ADS's `skyLight`. */
const skyLight = (intensity: number): Actor =>
  light('hemisphere', 'HemisphereLight', '#c2d8f2', intensity, {
    position: [0, 24, 0],
    engine: { light: { groundColor: '#9a9384' } },
  })

/** three.js's physical point light is in candelas, with the inverse square: so is this one. */
const pointLight = (intensity: number, position: Vec3): Actor =>
  light('point', 'PointLight', '#ffffff', intensity, {
    position,
    distance: 0,
    engine: { light: { intensityUnits: 'candelas' } },
  })

/** ADS's `aimedCamera`: on the +Z axis, `distance` from what it frames, tilted by its pitch. */
function aimedCamera(height: number, distance: number, targetHeight = 0, targetZ = 0): Actor {
  return camera('Camera', {
    position: [0, height, targetZ + distance],
    rotation: [degrees(Math.atan2(targetHeight - height, distance)), 0, 0],
  })
}

/** The editor's view of what an ADS camera frames. */
const framing = (height: number, distance: number, targetHeight = 0, targetZ = 0) =>
  standBack([0, height, targetZ + distance], [0, targetHeight, targetZ])

/** ADS's working floor: a plane wearing the default material, catching shadows, throwing none. */
const floor = (size: number): Actor =>
  mesh('plane', 'Floor', { width: size, height: size }, { rotation: LYING_FLAT, castShadow: false })

/**
 * ADS's world ground (`SceneWorld.ground`): a drawn square at y = 0 and a 5 m slab under it. Here
 * one static box, its top a centimetre under zero so a floor laid at zero never fights it.
 */
const ground = (size: number, color: string): Actor =>
  box('Ground', [size, 5, size], {
    position: [0, -2.5 - 0.01, 0],
    material: { color, roughness: 0.9, metalness: 0 },
    castShadow: false,
    physics: 'static',
  })

/** ADS's rail (`pathNode` at `DEFAULT_PATH`): its points as actors an author moves. */
function path(): Actor[] {
  const rail = group('Path')
  return [
    rail,
    group('Path Point 1', { position: [0, 0, 0], parentId: rail.id }),
    group('Path Point 2', { position: [0, 0, -5], parentId: rail.id }),
  ]
}

const script = (name: string): Component => behaviour(name, {})

const BEHAVIOURS = {
  [scriptPath('Path')]: PATH_SCRIPT,
  [scriptPath('Patrol')]: PATROL_SCRIPT,
  [scriptPath('Orbit')]: ORBIT_SCRIPT,
  [scriptPath('LookAt')]: LOOK_AT_SCRIPT,
  [scriptPath('Follow')]: FOLLOW_SCRIPT,
}

function settings(world: World, patch: Partial<LevelSettings> = {}): Partial<LevelSettings> {
  return { ...look(world), ...patch }
}

/** ADS's `WALKING` and `CharacterController` defaults: feet on the ground, eyes at 1.70 m. */
const WALKER = {
  walkSpeed: 4,
  jumpSpeed: 2.8,
  jumps: 1,
  eyeHeight: 1.7,
  capsuleHeight: 1.8,
  capsuleRadius: 0.3,
  stepHeight: 0.5,
  maxSlope: 45,
  airControl: 0.35,
} satisfies LevelSettings['player']

/** The character templates' sky: the outdoor haze before a plain sky the colour of the haze. */
const CHARACTER_WORLD: World = { ...PRESETS.outdoor, background: '#b6c6d8' }

/** The level, its light, and what the view adds: the three character templates differ by that. */
function characterLevel(
  view: Actor[],
  player: LevelSettings['player'],
  editor: Level['editorCamera'],
): Level {
  return level(
    'Main',
    [...playground(), sun(2.2, [22, 26, 16]), skyLight(1.3), ...view],
    settings(CHARACTER_WORLD, { player }),
    editor,
  )
}

/**
 * ADS's player module, put down on the start pad: the body (Hero, the mascot), and the arm the
 * camera hangs from, seated where the arm will put it on the first frame of play.
 */
function playerModule(seat: Placement): Actor[] {
  const module = playerStart('Player_Module', {
    position: [0, 0, STAND_IN_Z],
    components: [script('player')],
  })
  const capsule = group('Capsule', { position: [0, 0.9, 0], parentId: module.id })
  const arm = group('SpringArm', { parentId: module.id })
  return [
    module,
    capsule,
    // Its origin is at its feet and it faces +Z; the capsule's node is its centre, walking −Z.
    model(
      'Character',
      HERO_MANIFEST,
      { position: [0, -0.9, 0], rotation: [0, 180, 0], parentId: capsule.id },
      {
        graph: CHARACTER_GRAPH,
        body: 'Capsule',
      },
    ),
    arm,
    camera('Camera', { ...seat, parentId: arm.id }),
  ]
}

const CHARACTER_FILES = {
  scripts: { [scriptPath('player')]: PLAYER_SCRIPT, ...BEHAVIOURS },
  files: {
    // ADS's `seedTemplateFiles`: the preset, written as its JSON store writes every graph.
    [CHARACTER_GRAPH]: `${JSON.stringify(animationGraphPreset('character'), null, 2)}\n`,
    ...inputMapFile('character'),
  },
}

const CHARACTER_EDITOR: Level['editorCamera'] = { position: [16, 14, 30], target: [0, 0, 4] }

const TEMPLATE_LIST: ProjectTemplate[] = [
  {
    id: 'empty',
    title: 'documents.templates.empty',
    description: 'documents.templateHints.empty',
    icon: mdiCubeOutline,
    // ADS's `createDefaultScene`: three lights, at three.js's editor defaults.
    levels: () => ({
      [MAIN]: level(
        'Main',
        [
          light('ambient', 'AmbientLight', '#222222', 1, { position: ORIGIN }),
          light('directional', 'DirectionalLight', '#ffffff', 1, {
            position: KEY_LIGHT,
            rotation: aimed(KEY_LIGHT, ORIGIN),
          }),
          light('hemisphere', 'HemisphereLight', '#00aaff', 1, {
            position: [0, 10, 0],
            engine: { light: { groundColor: '#ffaa00' } },
          }),
        ],
        settings(NEW_SCENE),
        { position: [6, 5, 8], target: [0, 0.5, 0] },
      ),
    }),
    scripts: {},
    files: {},
    assets: [],
  },
  {
    id: 'basic',
    title: 'documents.templates.basic',
    description: 'documents.templateHints.basic',
    icon: mdiGridLarge,
    levels: () => ({
      [MAIN]: level(
        'Main',
        [
          floor(20),
          box('Box', [1, 1, 1], { position: [0, 0.5, 0] }),
          sun(2),
          ambient(0.6),
          aimedCamera(2, 6, 0.5),
        ],
        settings(NEW_SCENE),
        framing(2, 6, 0.5),
      ),
    }),
    scripts: {},
    files: {},
    assets: [],
  },
  {
    id: 'firstPerson',
    title: 'documents.templates.firstPerson',
    description: 'documents.templateHints.firstPerson',
    icon: mdiEyeOutline,
    // ADS's first-person arm: no length, the camera at eye height (1.70 − 0.90 above the capsule).
    levels: () => ({
      [MAIN]: characterLevel(
        playerModule({ position: [0, 1.7, 0] }),
        { ...WALKER, mode: 'firstPerson', turnSpeed: 720 },
        CHARACTER_EDITOR,
      ),
    }),
    ...CHARACTER_FILES,
    assets: HERO_ASSETS,
  },
  {
    id: 'thirdPerson',
    title: 'documents.templates.thirdPerson',
    description: 'documents.templateHints.thirdPerson',
    icon: mdiVideoOutline,
    // The SpringArm's defaults: four metres back, 1.60 above the capsule, looking at its pivot.
    levels: () => ({
      [MAIN]: characterLevel(
        playerModule({ position: [0, 2.5, 4] }),
        {
          ...WALKER,
          mode: 'thirdPerson',
          turnSpeed: 720,
          camera: { distance: 4, height: 1.6, lag: 0.08, collision: true, follow: 'look' },
        },
        CHARACTER_EDITOR,
      ),
    }),
    ...CHARACTER_FILES,
    assets: HERO_ASSETS,
  },
  {
    id: 'topDown',
    title: 'documents.templates.topDown',
    description: 'documents.templateHints.topDown',
    icon: mdiGrid,
    // ADS's stand-in, a capsule the size of the controller, and a camera high over the pad; in
    // play the view stands 12 m over the feet and 4 m back, aimed at eye height.
    levels: () => {
      const character = playerStart('Character', {
        position: [0, 0, STAND_IN_Z],
        components: [script('player')],
      })
      return {
        [MAIN]: characterLevel(
          [
            character,
            mesh(
              'capsule',
              'Capsule',
              { radius: 0.3, length: 1.2 },
              { position: [0, 0.9, 0], parentId: character.id },
            ),
            aimedCamera(16, 11, 0.9, STAND_IN_Z),
          ],
          {
            ...WALKER,
            walkSpeed: 6,
            mode: 'topDown',
            turnSpeed: 0,
            camera: {
              distance: Math.round(Math.hypot(12 - 1.7, 4) * 1e4) / 1e4,
              height: 1.7,
              pitch: -degrees(Math.atan2(12 - 1.7, 4)),
              lag: 0,
              collision: false,
            },
          },
          framing(16, 11, 0.9, STAND_IN_Z),
        ),
      }
    },
    scripts: { [scriptPath('player')]: PLAYER_SCRIPT, ...BEHAVIOURS },
    files: { ...CHARACTER_FILES.files },
    assets: [],
  },
  {
    id: 'car',
    title: 'documents.templates.car',
    description: 'documents.templateHints.car',
    icon: mdiCarHatchback,
    // No walker on the pad: it would win the camera over the car.
    levels: () => {
      const seat = carCamera()
      return {
        [MAIN]: level(
          'Main',
          [
            ...circuit(),
            sun(2.4, [60, 70, 40]),
            skyLight(1.3),
            ...car([script('car')]),
            group('Camera Rig'),
            camera('Camera', { position: seat.position, rotation: seat.rotation }),
            // ADS's world ground: 400 m of green under the circuit's own grass.
            ground(400, '#5c6b4f'),
          ],
          settings(
            {
              ...PRESETS.outdoor,
              background: '#b6c6d8',
              fog: { color: '#b6c6d8', near: 60, far: 420 },
            },
            {
              player: {
                ...WALKER,
                mode: 'vehicle',
                pawn: CAR_NAME,
                camera: { ...CAR_ARM, lag: 0.08, collision: true, follow: 'pawn' },
                vehicle: { wheels: WHEEL_NAMES, ...VEHICLE },
              },
            },
          ),
          standBack(seat.position, seat.target),
        ),
      }
    },
    scripts: { [scriptPath('car')]: CAR_SCRIPT },
    files: inputMapFile('vehicle'),
    assets: [],
  },
  {
    id: 'plane',
    title: 'documents.templates.plane',
    description: 'documents.templateHints.plane',
    icon: mdiAirplane,
    levels: () => ({
      [MAIN]: level(
        'Main',
        [
          ...airfield(),
          ...mountains(),
          sun(2.6, [40, 50, 20]),
          skyLight(1.4),
          ...plane([0, CRUISE_ALTITUDE, 60], [script('plane')]),
          aimedCamera(CRUISE_ALTITUDE + 6, 30, CRUISE_ALTITUDE, 60),
          ground(MOUNTAIN_WORLD, '#6f7f63'),
        ],
        settings(
          // The haze closes just short of the camera's far plane (1000 m), so the horizon fades.
          {
            ...PRESETS.outdoor,
            background: '#9fc0e0',
            fog: { color: '#9fc0e0', near: 250, far: 900 },
          },
          {
            player: {
              ...WALKER,
              mode: 'aircraft',
              pawn: PLANE_NAME,
              camera: { distance: 30, height: 1.7, lag: 0, collision: false, follow: 'pawn' },
              aircraft: AIRCRAFT,
            },
          },
        ),
        framing(CRUISE_ALTITUDE + 6, 30, CRUISE_ALTITUDE, 60),
      ),
    }),
    scripts: { [scriptPath('plane')]: PLANE_SCRIPT },
    files: inputMapFile('flight'),
    assets: [],
  },
  {
    id: 'photoStudio',
    title: 'documents.templates.photoStudio',
    description: 'documents.templateHints.photoStudio',
    icon: mdiSpotlightBeam,
    levels: () => {
      const spot: Vec3 = [3, 5, 4]
      return {
        [MAIN]: level(
          'Main',
          [
            mesh(
              'plane',
              'Plane',
              { width: 12, height: 8 },
              {
                position: [0, 4, -5],
                material: surface('#f2f2f4'),
                castShadow: false,
              },
            ),
            floor(12),
            // three's spot: 0.6 rad cone, a penumbra of 0.4 (the editor's inner cone is 0.6 of it).
            light('spot', 'SpotLight', '#ffffff', 60, {
              position: spot,
              rotation: aimed(spot, ORIGIN),
              distance: 0,
              angle: degrees(0.6),
              engine: { light: { intensityUnits: 'candelas' } },
            }),
            pointLight(20, [-4, 2, 3]),
            pointLight(15, [0, 3, -3]),
            aimedCamera(1.2, 4, 0.8),
            ground(40, '#d8d8dc'),
          ],
          settings(PRESETS.product),
          framing(1.2, 4, 0.8),
        ),
      }
    },
    scripts: {},
    files: {},
    assets: [],
  },
  {
    id: 'cinematic',
    title: 'documents.templates.cinematic',
    description: 'documents.templateHints.cinematic',
    icon: mdiMovieOpenOutline,
    levels: () => ({
      [MAIN]: level(
        'Main',
        [floor(60), sun(1.6, [-8, 6, 4]), ambient(0.3), aimedCamera(1.6, 8, 1.2), ...path()],
        settings({ ...PRESETS.night, fog: { color: '#1b2029', near: 12, far: 90 } }),
        framing(1.6, 8, 1.2),
      ),
    }),
    scripts: {},
    files: {},
    assets: [],
  },
  {
    id: 'archvis',
    title: 'documents.templates.archvis',
    description: 'documents.templateHints.archvis',
    icon: mdiHomeOutline,
    levels: () => ({
      [MAIN]: level(
        'Main',
        [floor(200), sun(3, [-30, 25, 15]), aimedCamera(1.7, 14, 3)],
        settings(PRESETS.outdoor, { player: { ...WALKER, mode: 'firstPerson' } }),
        framing(1.7, 14, 3),
      ),
    }),
    scripts: {},
    files: {},
    assets: [],
  },
  {
    id: 'postProcessing',
    title: 'documents.templates.postProcessing',
    description: 'documents.templateHints.postProcessing',
    icon: mdiAutoFix,
    levels: () => ({ [MAIN]: postProcessingLevel() }),
    scripts: { [scriptPath('Shot')]: SHOT_SCRIPT },
    files: {},
    assets: [],
  },
]

/** Metres: high enough that a plane finding its speed has room to dip while it does. */
const CRUISE_ALTITUDE = 120

/**
 * ADS's demonstration: a set, its post stack, and the shot keyed on its timeline, which the
 * camera's `Shot` script plays (the editor has no timeline).
 */
function postProcessingLevel(): Level {
  const metal = { color: '#dfe3ea', roughness: 0.14, metalness: 1 }
  const base = look(PRESETS.studio)
  return level(
    'Main',
    [
      floor(40),
      mesh('sphere', 'Metal Sphere', { radius: 1 }, { position: [0, 1, 0], material: metal }),
      mesh(
        'cylinder',
        'Foreground Post',
        { radiusTop: 0.12, radiusBottom: 0.12, height: 2.4 },
        {
          position: [-1.6, 1.2, 5],
        },
      ),
      mesh(
        'plane',
        'Backdrop',
        { width: 60, height: 16 },
        {
          position: [0, 7, -9],
          material: surface('#8c8c92'),
          castShadow: false,
        },
      ),
      sun(1.6, [-6, 7, 5]),
      ambient(0.2),
      pointLight(12, [1.8, 2.2, 1.6]),
      {
        ...aimedCamera(1.5, 9, 1),
        components: [
          behaviour('Shot', {
            rail: 'Path',
            duration: 5,
            easing: 'easeInOut',
            from: 0,
            to: 1,
            target: [0, 1, 0],
          }),
        ],
      },
      ...path(),
    ],
    {
      ...base,
      engine: {
        values: {
          ...base.engine?.values,
          // gtao: radius 0.3 m, blended at 0.85.
          ambientOcclusion: true,
          ambientOcclusionIntensity: 0.85,
          ambientOcclusionRadius: 0.3,
          ambientOcclusionRadiusInWorldSpace: true,
          // dof: three's `maxBlur` 0.012 is a share of the image, as these radii are.
          depthOfFieldMaxForegroundRadius: 0.012,
          depthOfFieldMaxBackgroundRadius: 0.012,
          // colorGrading: contrast 1.15, saturation 0.98.
          colorContrastMaster: 1.15,
          colorSaturationMaster: 0.98,
          // smaa: the engine's own antialiasing, at its best.
          temporalAntialiasing: 'max',
        },
      },
      post: {
        ...base.post,
        // vignette offset 0.9, darkness 1.1: the corners keep ~55 % of the centre, as 0.4 does.
        vignette: 0.4,
        // bloom: strength 0.35, threshold 0.9 (three's radius 0.5 is the engine's default spread).
        bloom: { intensity: 0.35, threshold: 0.9 },
        // dof: focused at 15 m; f/1, the engine's widest, for three's aperture 0.004.
        depthOfField: { focusDistance: 15, aperture: 1 },
      },
    },
    framing(1.5, 9, 1),
  )
}

const environmentTemplate = (environment: Environment): ProjectTemplate => ({
  id: environment.id,
  title: `documents.templates.${environment.id}`,
  description: `documents.templateHints.${environment.id}`,
  icon: environment.icon,
  levels: () => ({ [MAIN]: environmentLevel(environment) }),
  scripts: {},
  // Read when a project is made: they hold built particle systems, nothing a start-up needs.
  get files() {
    return environment.files?.() ?? {}
  },
  assets: [],
})

export const TEMPLATES: readonly ProjectTemplate[] = [
  ...TEMPLATE_LIST,
  ...ENVIRONMENT_FAMILIES.flatMap(family => family.environments.map(environmentTemplate)),
]

/** As the library lists them: ADS's eleven first, what the « Nouveau document » row shows. */
export const SCENE_FAMILIES: readonly TemplateFamily[] = [
  { id: 'essentials', templates: TEMPLATE_LIST.map(template => template.id) },
  ...ENVIRONMENT_FAMILIES.map(family => ({
    id: family.id,
    templates: family.environments.map(environment => environment.id),
  })),
]

/** Ids of the editor's first templates, still named by projects and agents made with them. */
const FORMER_IDS: Record<string, string> = { blank: 'empty' }

export const templateById = (id: string) =>
  TEMPLATES.find(template => template.id === (FORMER_IDS[id] ?? id))

/** The template named `id`, refused with the names there are. */
export function requireTemplate(id: string): ProjectTemplate {
  const template = templateById(id)
  if (template) return template
  throw new Error(`No template named ${id}. Templates: ${TEMPLATES.map(one => one.id).join(', ')}`)
}
