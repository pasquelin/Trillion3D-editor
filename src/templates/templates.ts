import { z } from 'zod'
import {
  mdiAutoFix,
  mdiCubeOutline,
  mdiGridLarge,
  mdiHomeOutline,
  mdiMovieOpenOutline,
  mdiSpotlightBeam,
} from '@mdi/js'
import {
  Actor,
  type CharacterFields,
  type Component,
  type Level,
  type LevelSettings,
  type Vec3,
} from '@/model/level'
import { emptyLevel } from '@/model/factory'
import { PLAYER_MODE_GLYPHS } from '@/model/playerModeGlyphs'
import { partsOf } from '@/model/levelUpgrade'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { avatarPath, avatarText, splitStart } from '@/model/avatar'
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
  radians,
  surface,
  type Placement,
} from './build'
import { car, CAR_ARM, CAR_NAME, carCamera, circuit } from './circuit'
import { ENVIRONMENT_FAMILIES } from './environments/families'
import { environmentLevel, type Environment } from './environments/kit'
import { airfield, MOUNTAIN_WORLD, mountains, plane, PLANE_NAME } from './flight'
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

/**
 * ADS's `WALKING` and `CharacterController` defaults, as the engine's character fields (radians
 * for an angle): feet on the ground, eyes at 1.70 m. The jump is the engine's, 4.2 m/s, a 0.9 m
 * apex: ADS's 2.8 m/s rose 0.40 m, under the playground's jump blocks (0.6 to 0.9 m), which a body
 * against them could then never take.
 */
const WALKER = {
  walkSpeed: 4,
  jumpSpeed: 4.2,
  eyeHeight: 1.7,
  stepHeight: 0.5,
  maxSlope: radians(45),
  airControl: 0.35,
} satisfies CharacterFields

/** ADS's body, 1.80 m high and 0.30 m round: the avatar capsule's size. */
const WALKER_BODY = { capsuleHeight: 1.8, capsuleRadius: 0.3 } satisfies CharacterFields

/** Hero standing, feet to the top of its head: 2.15 m (the compiled model's bounds). */
const HERO_HEIGHT = 2.15

/**
 * Hero's body: the capsule its whole height, feet to the top of its head. At ADS's 1.80 m the head
 * stood 35 cm out of it, and what passed at its height went through it drawn, felt by nothing.
 */
const HERO_BODY = { ...WALKER_BODY, capsuleHeight: HERO_HEIGHT } satisfies CharacterFields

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
 * camera hangs from, seated where the arm will put it on the first frame of play. Each view names
 * its own (`name`, its avatar file's): a scene laid into a project keeps the files already there,
 * and a third-person scene took the first-person avatar of the same name, its camera in the head.
 */
function playerModule(name: string, seat: Placement): Actor[] {
  const module = playerStart(name, {
    position: [0, 0, STAND_IN_Z],
    components: [script('player')],
  })
  const capsule = group('Capsule', { position: [0, HERO_HEIGHT / 2, 0], parentId: module.id })
  const arm = group('ArmCamera', { parentId: module.id })
  return [
    module,
    capsule,
    // Its origin is at its feet and it faces +Z; the capsule's node is its centre, walking −Z.
    model(
      'Character',
      HERO_MANIFEST,
      { position: [0, -HERO_HEIGHT / 2, 0], rotation: [0, 180, 0], parentId: capsule.id },
      {
        graph: CHARACTER_GRAPH,
        body: 'Capsule',
      },
    ),
    arm,
    camera('Camera', { ...seat, parentId: arm.id }),
  ]
}

/**
 * A player module laid as the game plays it: its Player Start a mark on the pad, the module — the
 * body, the arm and its camera, the script — the project's avatar file, spawned there at play. Its
 * groups named Capsule and ArmCamera are its parts (`partsOf`), holding `fields`.
 */
function asAvatar(
  laid: Actor[],
  fields: CharacterFields,
): { mark: Actor; path: string; file: Record<string, string> } {
  const [start, ...under] = z.array(Actor).parse(partsOf(laid, fields))
  if (start?.kind !== 'playerStart') throw new Error('A player module begins with its Player Start')
  const { mark, avatar } = splitStart(start, under, start.name)
  const path = avatarPath(avatar.name)
  return { mark, path, file: { [path]: avatarText(avatar) } }
}

/** `make`'s answer, made the first time it is asked: a template's avatar is laid for a project made
 *  from it, never as the editor starts. */
function madeOnce<T>(make: () => T): () => T {
  let made: [T] | undefined
  return () => (made ??= [make()])[0]
}

// Through the eyes the camera stands where its actor sits on the body (`character.ts`): at Hero's
// eyes, its visor 1.52 m up, and 30 cm ahead, just before its face (28 cm from the head's centre).
// Another model's eyes are another place: its camera actor is moved there.
const firstPerson = madeOnce(() =>
  asAvatar(playerModule('Player_FirstPerson', { position: [0, 1.52, -0.3] }), HERO_BODY),
)
// The ArmCamera's defaults: the camera four metres back at 1.60, on an arm off the eye that trails
// it by 0.08 s (`armOfSeat`) and keeps off the walls (the engine's default).
const thirdPerson = madeOnce(() =>
  asAvatar(playerModule('Player_ThirdPerson', { position: [0, 1.6, 4] }), {
    ...HERO_BODY,
    armLag: true,
    armLagSpeed: 1 / 0.08,
  }),
)

/** The top-down view's eye, 1.7 m over the feet, and its camera 12 m over them and 4 m back. */
const TOP_DOWN_EYE = 1.7
const TOP_DOWN_RISE = 12 - TOP_DOWN_EYE
const TOP_DOWN_BACK = 4

/**
 * ADS's stand-in, a capsule the size of the controller, and its camera 12 m over the feet and 4 m
 * back, looking down at eye height: the arm stands at the eye, turned down to the camera at its
 * end — the tilt Play holds it at (`armOfSeat`) —, stiff, above the walls.
 */
function topDownModule(): Actor[] {
  const character = playerStart('Character', {
    position: [0, 0, STAND_IN_Z],
    components: [script('player')],
  })
  const arm = group('ArmCamera', {
    position: [0, TOP_DOWN_EYE, 0],
    rotation: [-degrees(Math.atan2(TOP_DOWN_RISE, TOP_DOWN_BACK)), 0, 0],
    parentId: character.id,
  })
  // The body the physics holds, and the shape that shows it, the one in the other.
  const body = group('Capsule', { position: [0, 0.9, 0], parentId: character.id })
  return [
    character,
    body,
    mesh('capsule', 'Body', { radius: 0.3, length: 1.2 }, { parentId: body.id }),
    arm,
    camera(
      'Camera',
      { position: [0, 0, Math.hypot(TOP_DOWN_RISE, TOP_DOWN_BACK)], parentId: arm.id },
      false,
    ),
  ]
}
// Kept off the walls by nothing: from above, no wall comes between the camera and the body.
const topDown = madeOnce(() => asAvatar(topDownModule(), { ...WALKER_BODY, armCollision: false }))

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
    // A new scene, as « New scene » makes one: the engine's own sky and its sun, nothing else.
    levels: () => ({ [MAIN]: emptyLevel('Main') }),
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
    icon: PLAYER_MODE_GLYPHS.firstPerson,
    levels: () => ({
      [MAIN]: characterLevel(
        [firstPerson().mark],
        {
          avatar: firstPerson().path,
          mode: 'firstPerson',
          // No lower than 60° under the horizon: the body under the eyes stays out of sight.
          character: { ...WALKER, minPitch: radians(-60) },
          turnSpeed: 720,
        },
        CHARACTER_EDITOR,
      ),
    }),
    ...CHARACTER_FILES,
    get files() {
      return { ...CHARACTER_FILES.files, ...firstPerson().file }
    },
    assets: HERO_ASSETS,
  },
  {
    id: 'thirdPerson',
    title: 'documents.templates.thirdPerson',
    description: 'documents.templateHints.thirdPerson',
    icon: PLAYER_MODE_GLYPHS.thirdPerson,
    levels: () => ({
      [MAIN]: characterLevel(
        [thirdPerson().mark],
        {
          avatar: thirdPerson().path,
          mode: 'thirdPerson',
          character: WALKER,
          turnSpeed: 720,
        },
        CHARACTER_EDITOR,
      ),
    }),
    ...CHARACTER_FILES,
    get files() {
      return { ...CHARACTER_FILES.files, ...thirdPerson().file }
    },
    assets: HERO_ASSETS,
  },
  {
    id: 'topDown',
    title: 'documents.templates.topDown',
    description: 'documents.templateHints.topDown',
    icon: PLAYER_MODE_GLYPHS.topDown,
    levels: () => ({
      [MAIN]: characterLevel(
        [topDown().mark],
        {
          avatar: topDown().path,
          mode: 'topDown',
          character: { ...WALKER, walkSpeed: 6 },
          turnSpeed: 0,
        },
        framing(16, 11, 0.9, STAND_IN_Z),
      ),
    }),
    scripts: { [scriptPath('player')]: PLAYER_SCRIPT, ...BEHAVIOURS },
    get files() {
      return { ...CHARACTER_FILES.files, ...topDown().file }
    },
    assets: [],
  },
  {
    id: 'car',
    title: 'documents.templates.car',
    description: 'documents.templateHints.car',
    icon: PLAYER_MODE_GLYPHS.vehicle,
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
                character: WALKER,
                mode: 'vehicle',
                avatar: CAR_NAME,
                camera: { ...CAR_ARM, lag: 0.08, collision: true },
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
    icon: PLAYER_MODE_GLYPHS.aircraft,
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
              character: WALKER,
              mode: 'aircraft',
              avatar: PLANE_NAME,
              camera: { distance: 30, height: 1.7, lag: 0, collision: false },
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
        settings(PRESETS.outdoor, { player: { character: WALKER, mode: 'firstPerson' } }),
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
