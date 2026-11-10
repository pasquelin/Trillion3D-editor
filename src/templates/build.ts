import { newId } from '@/model/factory'
import {
  DEFAULT_SETTINGS,
  LEVEL_FORMAT,
  LEVEL_VERSION,
  type Actor,
  type ActorOf,
  type Component,
  type EngineOverrides,
  type Level,
  type LevelSettings,
  type MaterialDesc,
  type PhysicsType,
  type Shape,
  type Vec3,
} from '@/model/level'
import { DEG } from '@shared/vec3'

/**
 * The builders every template shares. They speak AI Desktop Studio's vocabulary (a node per
 * part, named in English, a material per node) so each level reads like the ADS template it ports.
 */

/** ADS writes its angles in radians; a level holds degrees. */
export const degrees = (radians: number): number => round((radians * 180) / Math.PI)

/** The engine's character fields hold radians: a template's angle in degrees, as they hold it. */
export const radians = (degrees: number): number => degrees * DEG

/** Six decimals: enough for a millimetre at a kilometre, and a level file stays readable. */
export const round = (value: number): number => Math.round(value * 1e6) / 1e6 || 0

/** An angle in degrees brought into [-180, 180). */
export const wrapDegrees = (angle: number): number =>
  round(((((angle + 180) % 360) + 360) % 360) - 180)

export type Placement = {
  position?: Vec3
  /** Degrees, XYZ. */
  rotation?: Vec3
  scale?: Vec3
  parentId?: string | null
  components?: Component[]
}

type Base = Pick<
  ActorOf<'group'>,
  'id' | 'name' | 'parentId' | 'transform' | 'visible' | 'tags' | 'components'
>

function base(name: string, at: Placement): Base {
  const [px, py, pz] = at.position ?? [0, 0, 0]
  const [rx, ry, rz] = at.rotation ?? [0, 0, 0]
  const [sx, sy, sz] = at.scale ?? [1, 1, 1]
  return {
    id: newId(),
    name,
    parentId: at.parentId ?? null,
    transform: {
      position: [round(px), round(py), round(pz)],
      rotation: [round(rx), round(ry), round(rz)],
      scale: [round(sx), round(sy), round(sz)],
    },
    visible: true,
    tags: [],
    components: at.components ?? [],
  }
}

export function group(name: string, at: Placement = {}): ActorOf<'group'> {
  return { ...base(name, at), kind: 'group' }
}

/** What ADS paints a mesh it gives no colour: its palette's `--color-mesh`, at roughness 1. */
export const MESH_COLOUR = '#868a91'

/** ADS's default material, in a colour: fully rough, not metal. A fresh object per call. */
export const surface = (color: string = MESH_COLOUR): MaterialDesc => ({
  color,
  roughness: 1,
  metalness: 0,
})

export type MeshOptions = Placement & {
  material?: MaterialDesc
  castShadow?: boolean
  physics?: PhysicsType
  mass?: number
  engine?: EngineOverrides
  aircraft?: ActorOf<'mesh'>['aircraft']
}

export function mesh(
  shape: Shape,
  name: string,
  size: Record<string, number>,
  options: MeshOptions = {},
): ActorOf<'mesh'> {
  const rounded = Object.fromEntries(
    Object.entries(size).map(([key, value]) => [key, round(value)]),
  )
  return {
    ...base(name, options),
    kind: 'mesh',
    shape,
    size: rounded,
    material: options.material ?? surface(),
    castShadow: options.castShadow ?? true,
    physics: options.physics ?? 'none',
    ...(options.mass === undefined ? {} : { mass: options.mass }),
    ...(options.engine ? { engine: options.engine } : {}),
    ...(options.aircraft ? { aircraft: options.aircraft } : {}),
  }
}

export function box(name: string, [width, height, depth]: Vec3, options: MeshOptions = {}) {
  return mesh('box', name, { width, height, depth }, options)
}

/** A plane lies in its own XY; this one lies on the ground, as ADS's `LYING_FLAT` does. */
export const LYING_FLAT: Vec3 = [-90, 0, 0]

/**
 * The XYZ rotation (degrees) that points an actor's −Z, as a light and a camera look, along
 * `from` → `to`, upright: a yaw then a pitch, `Ry(ψ)·Rx(θ)`, written in the XYZ order.
 */
export function aimed(from: Vec3, to: Vec3): Vec3 {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const dz = to[2] - from[2]
  const yaw = Math.atan2(-dx, -dz)
  const pitch = Math.atan2(dy, Math.hypot(dx, dz))
  if (Math.abs(pitch) < 1e-9) return [0, wrapDegrees(degrees(yaw)), 0]
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)]
  // Three.js's `Euler.setFromRotationMatrix` for XYZ, on the matrix of that yaw and pitch.
  const m13 = sy * cp
  if (Math.abs(m13) >= 0.9999999)
    return [degrees(Math.atan2(cy * sp, cp)), degrees(Math.asin(Math.sign(m13))), 0]
  return [
    degrees(Math.atan2(sp, cy * cp)),
    degrees(Math.asin(m13)),
    degrees(Math.atan2(-sy * sp, cy)),
  ]
}

type LightOptions = Placement & {
  distance?: number
  /** Spot: half-angle of the cone, degrees. */
  angle?: number
  castShadow?: boolean
  engine?: EngineOverrides
}

export function light(
  kind: ActorOf<'light'>['light'],
  name: string,
  color: string,
  intensity: number,
  options: LightOptions = {},
): ActorOf<'light'> {
  return {
    ...base(name, options),
    kind: 'light',
    light: kind,
    color,
    intensity,
    ...(options.distance === undefined ? {} : { distance: options.distance }),
    ...(options.angle === undefined ? {} : { angle: round(options.angle) }),
    // ADS's shadow default: a directional light throws one, nothing else does.
    castShadow: options.castShadow ?? kind === 'directional',
    ...(options.engine ? { engine: options.engine } : {}),
  }
}

/** ADS's camera: three's 50° vertical field of view. */
export const FIELD_OF_VIEW = 50

export function camera(name: string, at: Placement, main = true): ActorOf<'camera'> {
  return { ...base(name, at), kind: 'camera', fov: FIELD_OF_VIEW, main }
}

export function model(
  name: string,
  source: string,
  at: Placement,
  animator?: ActorOf<'model'>['animator'],
): ActorOf<'model'> {
  return { ...base(name, at), kind: 'model', source, ...(animator ? { animator } : {}) }
}

export function playerStart(name: string, at: Placement): ActorOf<'playerStart'> {
  return { ...base(name, at), kind: 'playerStart' }
}

export function level(
  name: string,
  actors: Actor[],
  settings: Partial<LevelSettings>,
  editorCamera: Level['editorCamera'],
): Level {
  return {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    id: newId('lvl'),
    name,
    settings: { ...structuredClone(DEFAULT_SETTINGS), ...settings },
    actors,
    ...(editorCamera ? { editorCamera } : {}),
  }
}
