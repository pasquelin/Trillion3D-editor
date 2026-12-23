import { newId as mintId } from '@/helpers/ids'
import {
  DEFAULT_SETTINGS,
  LEVEL_FORMAT,
  LEVEL_VERSION,
  type Actor,
  type ActorKind,
  type ActorOf,
  type Component,
  type ComponentType,
  type Level,
  type LightType,
  type Shape,
  type Transform,
  type Vec3,
} from './level'

/** A level's ids default to the `a_` prefix; the generator itself is the shared one. */
export const newId = (prefix = 'a'): string => mintId(prefix)

export const IDENTITY: Transform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }

export const at = (position: Vec3, rest: Partial<Transform> = {}): Transform => ({
  ...IDENTITY,
  ...rest,
  position,
})

/** Each shape's dimensions, by the names the engine's geometry family takes them in. */
export const SHAPE_SIZES: Record<Shape, Record<string, number>> = {
  box: { width: 1, height: 1, depth: 1 },
  sphere: { radius: 0.5 },
  cylinder: { radiusTop: 0.5, radiusBottom: 0.5, height: 1 },
  cone: { radius: 0.5, height: 1 },
  torus: { radius: 0.5, tube: 0.2 },
  plane: { width: 4, height: 4 },
  capsule: { radius: 0.35, length: 1 },
}

/** Where a new shape stands: on the grid, not through it. */
const RESTING_HEIGHT: Record<Shape, number> = {
  box: 0.5,
  sphere: 0.5,
  cylinder: 0.5,
  cone: 0.5,
  torus: 0.2,
  plane: 0,
  capsule: 0.85,
}

/**
 * Physical units and their usual defaults: a sun of 10 lux, a lamp of 8 candelas reaching 10 m
 * (its Intensity Units set to candelas, the factory default). ADS's three.js has no physical
 * camera, so its intensities of 1 do not carry over. Ambient and sky lights have no unit.
 */
const LIGHT_DEFAULTS: Record<LightType, { intensity: number; position: Vec3; rotation: Vec3 }> = {
  directional: { intensity: 10, position: [3, 6, 2], rotation: [-50, 30, 0] },
  point: { intensity: 8, position: [0, 2.5, 0], rotation: [0, 0, 0] },
  spot: { intensity: 8, position: [2, 4, 2], rotation: [-60, 45, 0] },
  // Facing down: a rectangle lights along its own -Z.
  rectArea: { intensity: 8, position: [0, 3, 0], rotation: [-90, 0, 0] },
  ambient: { intensity: 0.3, position: [0, 3, 0], rotation: [0, 0, 0] },
  hemisphere: { intensity: 0.6, position: [0, 3, 0], rotation: [0, 0, 0] },
}

/** How far a new lamp reaches, in metres. */
const LAMP_REACH = 10

/** The lights whose intensity has a unit to choose (`intensityUnits`). */
const LAMPS: readonly LightType[] = ['point', 'spot', 'rectArea']

type Base = Pick<Actor, 'id' | 'name' | 'parentId' | 'visible' | 'tags' | 'components'>

const base = (name: string): Base => ({
  id: newId(),
  name,
  parentId: null,
  visible: true,
  tags: [],
  components: [],
})

export function meshActor(shape: Shape, name: string, transform?: Transform): ActorOf<'mesh'> {
  return {
    ...base(name),
    kind: 'mesh',
    transform:
      transform ??
      at([0, RESTING_HEIGHT[shape], 0], {
        rotation: shape === 'plane' ? [-90, 0, 0] : [0, 0, 0],
      }),
    shape,
    size: { ...SHAPE_SIZES[shape] },
    material: { color: '#b8c4d6', roughness: 0.6, metalness: 0 },
    castShadow: true,
    physics: 'none',
  }
}

const cameraActor = (name: string, transform: Transform): ActorOf<'camera'> => ({
  ...base(name),
  kind: 'camera',
  transform,
  fov: 60,
  main: false,
})

export function lightActor(light: LightType, name: string): ActorOf<'light'> {
  const first = LIGHT_DEFAULTS[light]
  return {
    ...base(name),
    kind: 'light',
    transform: at(first.position, { rotation: first.rotation }),
    light,
    color: '#ffffff',
    intensity: first.intensity,
    distance: LAMPS.includes(light) ? LAMP_REACH : undefined,
    angle: light === 'spot' ? 30 : undefined,
    castShadow: light === 'directional' || light === 'spot',
    // A light saved before names no unit: it keeps the engine's unitless scale, and its look.
    ...(LAMPS.includes(light) ? { engine: { light: { intensityUnits: 'candelas' } } } : {}),
  }
}

/**
 * The patch that turns a light into another type: a lamp keeps its unit or takes candelas, as a
 * new one does; the sun and the unitless lights drop it, which the engine refuses on them.
 */
export function lightTypePatch(actor: ActorOf<'light'>, light: LightType): Record<string, unknown> {
  const unit = actor.engine?.light?.intensityUnits
  const lamp = LAMPS.includes(light)
  if (lamp && unit === undefined)
    return { light, engine: { light: { intensityUnits: 'candelas' } } }
  if (!lamp && unit !== undefined) return { light, engine: { light: { intensityUnits: null } } }
  return { light }
}

/** A new actor of `kind` with the defaults the Place Actors panel and the agents start from. */
export function createActor(
  kind: ActorKind,
  options: { shape?: Shape; light?: LightType; name?: string } = {},
): Actor {
  switch (kind) {
    case 'mesh':
      return meshActor(options.shape ?? 'box', options.name ?? capitalised(options.shape ?? 'box'))
    case 'light':
      return lightActor(
        options.light ?? 'point',
        options.name ?? `${capitalised(options.light ?? 'point')} Light`,
      )
    case 'camera':
      return cameraActor(options.name ?? 'Camera', at([0, 2, 6]))
    case 'group':
      return { ...base(options.name ?? 'Group'), kind, transform: IDENTITY }
    case 'bone':
      return { ...base(options.name ?? 'Bone'), kind, transform: IDENTITY }
    // Four metres back from where it hangs, as a camera seen from behind stands by default.
    case 'armCamera':
      return {
        ...base(options.name ?? 'ArmCamera'),
        kind,
        transform: IDENTITY,
        character: { armLength: 4 },
      }
    // A straight rail of four metres on the floor, running away along −Z, its mount at its start.
    case 'cameraRail':
      return {
        ...base(options.name ?? 'Camera Rail'),
        kind,
        transform: IDENTITY,
        points: [
          [0, 0, 0],
          [0, 0, -2],
          [0, 0, -4],
        ],
        mountPosition: 0,
      }
    // The crane at rest: an arm of five metres, level, reaching out along −Z.
    case 'cameraCrane':
      return {
        ...base(options.name ?? 'Camera Crane'),
        kind,
        transform: IDENTITY,
        armLength: 5,
        armPitch: 0,
        armYaw: 0,
      }
    case 'bodyCapsule':
      return { ...base(options.name ?? 'Capsule'), kind, transform: at([0, 0.9, 0]) }
    case 'playerStart':
      return { ...base(options.name ?? 'Player Start'), kind, transform: at([0, 0, 4]) }
    case 'trigger':
      return {
        ...base(options.name ?? 'Trigger'),
        kind,
        transform: at([0, 1, 0]),
        extent: [1, 1, 1],
      }
    case 'model':
      return { ...base(options.name ?? 'Model'), kind, transform: IDENTITY, source: '' }
    // A physics constraint: a hinge with no body yet, its pin upright where it stands.
    case 'constraint':
      return {
        ...base(options.name ?? 'Constraint'),
        kind,
        transform: at([0, 1, 0]),
        joint: 'hinge',
        actorA: '',
      }
    // A Particle Effect: no system yet, a metre up so its particles clear the floor.
    case 'particleEffect':
      return {
        ...base(options.name ?? 'Particle Effect'),
        kind,
        transform: at([0, 1, 0]),
        system: '',
      }
    // An Ambient Sound: no sound yet, heard round it as the default attenuation says.
    case 'ambientSound':
      return {
        ...base(options.name ?? 'Ambient Sound'),
        kind,
        transform: at([0, 1, 0]),
        sound: '',
        attenuation: {},
      }
    // An Audio Volume: a room of 10 × 6 × 10 metres standing on the floor.
    case 'audioVolume':
      return {
        ...base(options.name ?? 'Audio Volume'),
        kind,
        transform: at([0, 3, 0]),
        extent: [5, 3, 5],
      }
    // A Fog Sphere: the engine's own fog, five metres round, half of it above the floor.
    case 'fogSphere':
      return { ...base(options.name ?? 'Fog Sphere'), kind, transform: IDENTITY }
    // A Planar Reflection: lying flat, facing up, as a floor or a pool reads it.
    case 'planarReflection':
      return { ...base(options.name ?? 'Planar Reflection'), kind, transform: IDENTITY }
    // A Cube Capture: a room of 10 × 6 × 10 metres standing on the floor, as an Audio Volume's.
    case 'cubeCapture':
      return {
        ...base(options.name ?? 'Cube Capture'),
        kind,
        transform: { position: [0, 3, 0], rotation: [0, 0, 0], scale: [5, 3, 5] },
        shape: 'box',
      }
    // A Water: a clear lake 20 metres square, a metre over the ground it is placed on.
    case 'water':
      return { ...base(options.name ?? 'Water'), kind, transform: at([0, 1, 0]) }
    // A Water Exclusion: the inside of a small boat, half of it under the water.
    case 'waterExclusion':
      return {
        ...base(options.name ?? 'Water Exclusion'),
        kind,
        transform: { position: [0, 1, 0], rotation: [0, 0, 0], scale: [2, 2, 5] },
        mode: 'allExceptListed',
      }
    // A Sequence Player: no sequence yet, a metre up where its mark is seen.
    case 'sequencePlayer':
      return { ...base(options.name ?? 'Sequence Player'), kind, transform: at([0, 1, 0]) }
  }
}

/** A camera rig: an actor a new camera comes on, its mount carrying it (`rigCamera`). */
type CameraRig = ActorOf<'cameraRail' | 'cameraCrane'>

export const isCameraRig = (actor: Actor): actor is CameraRig =>
  actor.kind === 'cameraRail' || actor.kind === 'cameraCrane'

/**
 * The camera a new camera rig comes with, on its mount (`mountOf`), looking along −Z: a rail's at a
 * person's eye height above it — a dolly shot as soon as its mount position is keyed —, a crane's
 * on the mount itself, out ahead with the arm at rest.
 */
export const rigCamera = (rig: CameraRig): ActorOf<'camera'> => ({
  ...cameraActor('Camera', rig.kind === 'cameraRail' ? at([0, 1.6, 0]) : IDENTITY),
  parentId: rig.id,
})

/** What each component carries when it is added: what the Details panel's resets go back to. */
export const COMPONENT_DEFAULTS: Record<ComponentType, Component['props']> = {
  script: { source: '' },
  rotator: { speed: [0, 90, 0] },
  oscillator: { offset: [0, 1, 0], period: 2 },
  // The engine's own defaults (`objects.streamingSource` of its schema): its props hold what moved.
  streamingSource: {},
}

export function createComponent(type: ComponentType, props: Component['props'] = {}): Component {
  return { id: newId('c'), type, enabled: true, props: { ...COMPONENT_DEFAULTS[type], ...props } }
}

/** Where a new scene's eye stands, three quarters above and in front of the origin. */
export const EDITOR_LOOK: { position: Vec3; target: Vec3 } = {
  position: [6, 5, 8],
  target: [0, 0.5, 0],
}

export function emptyLevel(name: string): Level {
  return {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    id: newId('lvl'),
    name,
    settings: structuredClone(DEFAULT_SETTINGS),
    actors: [],
    editorCamera: EDITOR_LOOK,
  }
}

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

type UniqueNameOptions = {
  /** Between the stem and its number: `Cube 2` (the default), `Float2`, `stem-2`. */
  separator?: string
  /** The first number tried. */
  from?: number
  /** Whether the stem alone is a name (`Cube`), or every one is numbered (`m1`, `hlod3`). */
  bare?: boolean
}

/** Whether a name is worn, asked of `taken`: the names (read once), or a test already. */
function wornTest(taken: Iterable<string> | ((name: string) => boolean)) {
  if (typeof taken === 'function') return taken
  const names = new Set(taken)
  return (name: string) => names.has(name)
}

/**
 * A name not yet worn in `taken` — the names, or a test of each name tried —: `Cube`, then
 * `Cube 2`, `Cube 3`… A numbered name is counted on from its stem: a copy of `Cube 3` is `Cube 4`,
 * not `Cube 3 2`.
 */
export function uniqueName(
  name: string,
  taken: Iterable<string> | ((name: string) => boolean),
  { separator = ' ', from = 2, bare = true }: UniqueNameOptions = {},
): string {
  const worn = wornTest(taken)
  if (bare && !worn(name)) return name
  const cut = separator ? name.lastIndexOf(separator) : -1
  const numbered = cut > 0 && /^\d+$/.test(name.slice(cut + separator.length))
  const stem = bare && numbered ? name.slice(0, cut) : name
  let n = from
  while (worn(`${stem}${separator}${n}`)) n++
  return `${stem}${separator}${n}`
}
