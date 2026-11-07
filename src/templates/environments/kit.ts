import { directionFromAngles } from '@shared/domain/angles'
import { DEG } from '@shared/vec3'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { createRandom } from '@shared/random'
import { createComponent } from '@/model/factory'
import type {
  Actor,
  ActorOf,
  EngineOverrides,
  JsonValue,
  Level,
  MaterialDesc,
  MeshActor,
  Vec3,
} from '@/model/level'
import { PARTICLE_SYSTEM_EXTENSION } from '@/model/particleSystem'
import { particleTemplate, type ParticleTemplate } from '@/model/particleTemplates'
import { aimed, box, camera, group, level, light, mesh, type MeshOptions } from '../build'
import { standBack } from '../framing'
import { mood, type Mood } from '../look'

/**
 * What the editor's scene moods and sets are made of: what is in the level is plain actors and
 * settings, so an author takes any of it apart. The camera looks down −Z from +Z: an azimuth of 0
 * stands behind it, 90 on its right, 180 in the picture. Lamps are in candelas, the sun in lux, so
 * a surface gets `candelas / distance²` lux and shows `albedo × lux / π` under an exposure of 1.
 */
export type Environment = {
  id: string
  icon: string
  mood: Mood
  /** Where the camera stands and what it frames. */
  eye: Vec3
  at: Vec3
  /** Vertical field of view in degrees; absent, the templates' 50. */
  lens?: number
  /** m/s²; absent, the Earth's. */
  gravity?: number
  actors: () => Actor[]
  /** The project files its actors name (a particle system). */
  files?: () => Record<string, string>
}

export function environmentLevel(environment: Environment): Level {
  const { eye, at, lens, gravity } = environment
  const view = camera('Camera', { position: eye, rotation: aimed(eye, at) })
  return level(
    'Main',
    [...environment.actors(), lens === undefined ? view : { ...view, fov: lens }],
    { ...mood(environment.mood), ...(gravity === undefined ? {} : { gravity }) },
    standBack(eye, at),
  )
}

/** The engine's sky drawn: the air colours the sun by its height, and any haze left black. */
export const OPEN_AIR = { background: 'environment', toneMapping: 'aces' } satisfies Partial<Mood>

/** A haze the air colours: half the light gone every `1 / density` metres, thinning upward. */
export const haze = (density: number, falloff = 0.02) => ({
  baseDensity: density,
  falloff,
  baseHeight: 0,
})

/** A plain sky the fog closes into, so the ground has no horizon; `fog` for one a little lighter. */
export const closedIn = (colour: string, near: number, far: number, fog = colour) =>
  ({
    background: colour,
    fog: { color: fog, near, far },
    toneMapping: 'aces',
  }) satisfies Partial<Mood>

/** A plain background and no fog: a closed room, a studio, the void. */
export const plain = (colour: string, envIntensity: number, exposure: number) =>
  ({ background: colour, envIntensity, exposure, toneMapping: 'aces' }) satisfies Mood

export const matte = (color: string, roughness = 0.9): MaterialDesc => ({
  color,
  roughness,
  metalness: 0,
})

export const metal = (color: string, roughness = 0.25): MaterialDesc => ({
  color,
  roughness,
  metalness: 1,
})

/** Lit from within: black but for what it gives off, which the bloom catches past its threshold. */
export const glow = (color: string, strength = 3): MaterialDesc => ({
  color: '#000000',
  roughness: 0.6,
  metalness: 0,
  emissive: color,
  emissiveIntensity: strength,
})

/** Water's or wet ground's clear coat over a colour: `transmission` is left out, it costs a pass. */
export const wet = (color: string, roughness = 0.1): MaterialDesc => ({
  kind: 'physical',
  color,
  roughness,
  metalness: 0,
  clearcoat: 1,
  clearcoatRoughness: roughness,
})

/** Far from anything: drawn as it is, never shaded, for a star or a moon. */
const unlit = (color: string): MaterialDesc => ({
  kind: 'basic',
  color,
  roughness: 1,
  metalness: 0,
})

/** The floor: a static slab whose top is at zero, wide enough to stand on when played. */
export const ground = (size: number | [number, number], material: MaterialDesc): Actor => {
  const [width, depth] = typeof size === 'number' ? [size, size] : size
  return box('Floor', [width, 1, depth], {
    position: [0, -0.5, 0],
    material,
    castShadow: false,
    physics: 'static',
  })
}

export const block = (
  name: string,
  size: Vec3,
  position: Vec3,
  material: MaterialDesc,
  options: MeshOptions = {},
): MeshActor => box(name, size, { position, material, ...options })

/** A block a body cannot walk through. */
export const wall = (name: string, size: Vec3, position: Vec3, material: MaterialDesc): MeshActor =>
  block(name, size, position, material, { physics: 'static' })

export const ball = (
  name: string,
  radius: number,
  position: Vec3,
  material: MaterialDesc,
): MeshActor => mesh('sphere', name, { radius }, { position, material })

/** A sphere stretched to `scale`: a dune, a rock, a crown of leaves. */
export const blob = (
  name: string,
  scale: Vec3,
  position: Vec3,
  material: MaterialDesc,
): MeshActor => mesh('sphere', name, { radius: 1 }, { position, scale, material })

/** A cylinder whose foot is at that point. */
export const post = (
  name: string,
  radius: number,
  height: number,
  [x, y, z]: Vec3,
  material: MaterialDesc,
): MeshActor =>
  mesh(
    'cylinder',
    name,
    { radiusTop: radius, radiusBottom: radius, height },
    { position: [x, y + height / 2, z], material },
  )

/** A cone whose foot is at that point; `downward` hangs it from there instead. */
export const peak = (
  name: string,
  radius: number,
  height: number,
  [x, y, z]: Vec3,
  material: MaterialDesc,
  downward = false,
): MeshActor =>
  mesh(
    'cone',
    name,
    { radius, height },
    {
      position: [x, downward ? y - height / 2 : y + height / 2, z],
      rotation: downward ? [180, 0, 0] : [0, 0, 0],
      material,
    },
  )

export const turned = (actor: MeshActor, rotation: Vec3): MeshActor => ({
  ...actor,
  transform: { ...actor.transform, rotation },
})

/** Pieces gathered under one group: selected, moved and thrown away as one. */
export function gathered(name: string, pieces: readonly Actor[], at?: Vec3): Actor[] {
  const root = group(name, at && { position: at })
  return [root, ...pieces.map(piece => (piece.parentId ? piece : { ...piece, parentId: root.id }))]
}

/** A point `distance` metres toward a sun of that elevation and azimuth, in degrees. */
export const toward = (elevation: number, azimuth: number, distance: number): Vec3 => {
  const { x, y, z } = directionFromAngles({ elevation: elevation * DEG, azimuth: azimuth * DEG })
  return [x * distance, y * distance, z * distance]
}

/** A sun or a moon: the air takes the brightest directional light for its sun. */
export function sunlight(
  name: string,
  color: string,
  lux: number,
  elevation: number,
  azimuth: number,
  fields?: Record<string, JsonValue>,
): Actor {
  const position = toward(elevation, azimuth, 60)
  return light('directional', name, color, lux, {
    position,
    rotation: aimed(position, [0, 0, 0]),
    ...(fields ? { engine: { light: fields } } : {}),
  })
}

/** What fills the shadows of a scene whose sky is a plain colour, sky above and ground below. */
export const fill = (sky: string, below: string, intensity: number): Actor =>
  light('hemisphere', 'Fill', sky, intensity, {
    position: [0, 12, 0],
    engine: { light: { groundColor: below } },
  })

const inCandelas = (fields?: Record<string, JsonValue>): EngineOverrides => ({
  light: { intensityUnits: 'candelas', ...fields },
})

export const lamp = (
  name: string,
  color: string,
  candelas: number,
  position: Vec3,
  options: { reach?: number; shadow?: boolean } = {},
): Actor =>
  light('point', name, color, candelas, {
    position,
    distance: options.reach ?? 0,
    castShadow: options.shadow ?? false,
    engine: inCandelas(),
  })

export const spot = (
  name: string,
  color: string,
  candelas: number,
  from: Vec3,
  to: Vec3,
  /** Half-angle of the cone, degrees. */
  angle: number,
  options: { shadow?: boolean; fields?: Record<string, JsonValue> } = {},
): Actor =>
  light('spot', name, color, candelas, {
    position: from,
    rotation: aimed(from, to),
    distance: 0,
    angle,
    castShadow: options.shadow ?? true,
    engine: inCandelas(options.fields),
  })

/** A rectangle of light; by default it faces straight down. */
export const softbox = (
  name: string,
  color: string,
  candelas: number,
  position: Vec3,
  [width, height]: [number, number],
  to?: Vec3,
): Actor =>
  light('rectArea', name, color, candelas, {
    position,
    // A rectangle lights along its own −Z.
    rotation: to ? aimed(position, to) : [-90, 0, 0],
    distance: 0,
    engine: inCandelas({ width, height }),
  })

/** A sphere, a block and a mirror ball: what a light is judged on, thrown away with their group. */
export const testObjects = (colour = '#b0563c'): Actor[] =>
  gathered('Test Objects', [
    ball('Sphere', 0.75, [-1.3, 0.75, 0], matte('#d9d4c8', 0.7)),
    block('Block', [1.2, 1.2, 1.2], [1.3, 0.6, -0.5], matte(colour), {
      rotation: [0, 25, 0],
    }),
    ball('Mirror Ball', 0.35, [0, 0.35, 1.7], metal('#e6e8ec', 0.08)),
  ])

/** A conifer standing at `(x, z)`: its needles are three cones up a trunk. */
export function fir(name: string, x: number, z: number, height: number, needles: string): Actor[] {
  return gathered(
    name,
    [
      post('Trunk', height * 0.03, height * 0.3, [0, 0, 0], matte('#4a3a2c')),
      ...[0.2, 0.42, 0.64].map((share, at) =>
        peak(
          `Needles ${at + 1}`,
          height * (0.26 - at * 0.06),
          height * 0.42,
          [0, height * share, 0],
          matte(needles, 0.85),
        ),
      ),
    ],
    [x, 0, z],
  )
}

/** A leafy tree at `(x, z)`: a crown stretched over a trunk. */
export function leafy(name: string, x: number, z: number, height: number, leaves: string): Actor[] {
  return gathered(
    name,
    [
      post('Trunk', height * 0.035, height * 0.72, [0, 0, 0], matte('#4b3b2d')),
      blob(
        'Crown',
        [height * 0.3, height * 0.26, height * 0.3],
        [0, height * 0.78, 0],
        matte(leaves, 0.8),
      ),
    ],
    [x, 0, z],
  )
}

/** A street lamp at `(x, z)`: post, bulb and the spot it throws straight down. */
export function streetLamp(
  name: string,
  x: number,
  z: number,
  color: string,
  candelas: number,
): Actor[] {
  const height = 5
  return [
    post(`${name} Post`, 0.07, height, [x, 0, z], metal('#22252a', 0.5)),
    ball(`${name} Bulb`, 0.16, [x, height + 0.05, z], glow(color, 8)),
    spot(`${name} Light`, color, candelas, [x, height, z], [x, 0, z], 55),
  ]
}

/** `count` things round a ring, irregularly spaced and set back, always the same for a seed. */
export function scattered(
  count: number,
  from: number,
  to: number,
  seed: number,
  make: (at: number, x: number, z: number, size: number) => Actor[],
): Actor[] {
  const random = createRandom(seed)
  const pieces: Actor[] = []
  for (let at = 0; at < count; at++) {
    const angle = ((at + random.next() * 0.6) / count) * 2 * Math.PI
    const radius = from + (to - from) * random.next()
    pieces.push(
      ...make(at, Math.cos(angle) * radius, Math.sin(angle) * radius, 0.75 + random.next() * 0.5),
    )
  }
  return pieces
}

/** Points of light on a shell above the horizon, under one group. */
export function stars(count: number, radius: number, seed: number): Actor[] {
  const random = createRandom(seed)
  const pieces: Actor[] = []
  for (let at = 0; at < count; at++) {
    const position = toward(4 + random.next() * 84, random.next() * 360, radius)
    const size = radius * (0.0006 + random.next() * 0.0008)
    const star = ball(`Star ${at + 1}`, size, position, unlit('#e8eeff'))
    pieces.push({ ...star, castShadow: false })
  }
  return gathered('Stars', pieces)
}

/** A far body drawn as it is, seen up there whatever the lights do. */
export function moonDisc(name: string, radius: number, position: Vec3, color: string): Actor {
  return { ...ball(name, radius, position, unlit(color)), castShadow: false }
}

type RoomMaterials = { floor: MaterialDesc; walls: MaterialDesc; ceiling: MaterialDesc }

const THICK = 0.3

/** A closed room, its floor's top at zero and its middle under the origin. */
export function room(width: number, depth: number, height: number, skin: RoomMaterials): Actor[] {
  const across = width + THICK * 2
  return [
    ground([across, depth + THICK * 2], skin.floor),
    wall('Back Wall', [across, height, THICK], [0, height / 2, -(depth + THICK) / 2], skin.walls),
    wall('Front Wall', [across, height, THICK], [0, height / 2, (depth + THICK) / 2], skin.walls),
    wall('Left Wall', [THICK, height, depth], [-(width + THICK) / 2, height / 2, 0], skin.walls),
    wall('Right Wall', [THICK, height, depth], [(width + THICK) / 2, height / 2, 0], skin.walls),
    wall('Ceiling', [across, THICK, depth + THICK * 2], [0, height + THICK / 2, 0], skin.ceiling),
  ]
}

/** A turning part: the engine's rotator, which plays in the game. */
export const turning = (degreesPerSecond: number) =>
  createComponent('rotator', { speed: [0, degreesPerSecond, 0] })

const effectPath = (name: string) =>
  `${DEFAULT_ROLE_PATHS.effects}/${name}${PARTICLE_SYSTEM_EXTENSION}`

/** A Particle Effect where it stands; particles are drawn in the game, not while editing. */
export const effect = (name: string, position: Vec3): ActorOf<'particleEffect'> => ({
  ...group(name, { position }),
  kind: 'particleEffect',
  system: effectPath(name),
})

/** The files its effects name: each a copy of a library system, under the name `effect` gave it. */
export const effectFiles =
  (systems: Record<string, ParticleTemplate>) => (): Record<string, string> =>
    Object.fromEntries(
      Object.entries(systems).map(([name, template]) => [
        effectPath(name),
        `${JSON.stringify(particleTemplate(template), null, 2)}\n`,
      ]),
    )
