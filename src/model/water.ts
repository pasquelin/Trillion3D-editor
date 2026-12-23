import { sameValues } from '@/helpers/objects'
import { hexToLinear } from '@shared/color'
import { DEG } from '@shared/vec3'
import { actorsById, showsWithParents } from './hierarchy'
import type { ActorOf, Level, Vec3 } from './level'
import { worldTransformOf } from './playerGround'

/** What a Water actor of the scene may set: every field absent keeps the value below. */
export type WaterSettings = {
  /** Metres along the actor's X and Z. */
  width: number
  length: number
  /** Metres to the bottom, for a camera under the surface; absent, the scene's ground under it. */
  depth?: number
  tint: string
  visibility: number
  cloudiness: number
  roughness: number
  underwater: boolean
  waveHeight: number
  waveLength: number
  waveDirection: number
  waveSteepness: number
  /** How far the smaller waves stray from the largest: 0 all run its way, 1 a natural sea. */
  waveSpread: number
  /** Degrees the waves are ahead by at the start. */
  wavePhase: number
  reflectivity: number
  refractionIndex: number
  forwardScattering: number
  behindColor: string
  cover: number
  coverColor: string
  density: number
  linearDrag: number
  angularDrag: number
  current: Vec3
  yield: number
  suction: number
  overlapPriority: number
}

/** The look and the waves of a water, which a preset writes and nothing else of it. */
type WaterLook = Pick<
  WaterSettings,
  | 'tint'
  | 'visibility'
  | 'cloudiness'
  | 'roughness'
  | 'waveHeight'
  | 'waveLength'
  | 'waveSteepness'
  | 'current'
>

/** The settings of the engine that draw every water of the scene (`world.thinWater`). */
export type WaterDrawing = {
  thinWaterCaustics: boolean
  thinWaterCausticsDepth: number
  thinWaterRipples: boolean
  thinWaterRipplesStrength: number
  thinWaterRipplesScale: number
  thinWaterRipplesSpeed: number
}

const STILL: Vec3 = [0, 0, 0]

const LAKE: WaterLook = {
  tint: '#a5d8da',
  visibility: 6,
  cloudiness: 0.03,
  roughness: 0.03,
  waveHeight: 0.03,
  waveLength: 3,
  waveSteepness: 0.3,
  current: STILL,
}

/**
 * A new water: a clear lake. Its density, its drags, its yield and its suction are the engine's own
 * (`createWater`), which its schema does not publish: `water.engine.test.ts` holds them to it.
 */
export const WATER_DEFAULTS: WaterSettings = {
  width: 20,
  length: 20,
  ...LAKE,
  underwater: true,
  waveDirection: 20,
  waveSpread: 1,
  wavePhase: 0,
  // The engine's specular of water: a reflectance of 2 %, with the index of clear water.
  reflectivity: 0.25,
  refractionIndex: 1.33,
  // Mostly forward, as in clear water.
  forwardScattering: 0.2,
  behindColor: '#ffffff',
  cover: 0,
  coverColor: '#ffffff',
  density: 1000,
  linearDrag: 0.5,
  angularDrag: 0.05,
  yield: 0,
  suction: 0,
  overlapPriority: 0,
}

const drawing = (
  thinWaterCausticsDepth: number,
  thinWaterRipplesStrength: number,
  thinWaterRipplesScale: number,
  thinWaterRipplesSpeed: number,
): WaterDrawing => ({
  thinWaterCaustics: true,
  thinWaterCausticsDepth,
  thinWaterRipples: true,
  thinWaterRipplesStrength,
  thinWaterRipplesScale,
  thinWaterRipplesSpeed,
})

export const WATER_PRESETS = {
  stream: {
    look: {
      tint: '#c4e2dc',
      visibility: 4,
      cloudiness: 0.02,
      roughness: 0.04,
      waveHeight: 0,
      waveLength: 3,
      waveSteepness: 0.3,
      current: [0.8, 0, 0],
    },
    drawing: drawing(6, 0.16, 2.5, 0.6),
  },
  lake: { look: LAKE, drawing: drawing(12, 0.1, 5, 0.25) },
  sea: {
    look: {
      tint: '#5fb4c4',
      visibility: 12,
      cloudiness: 0.05,
      roughness: 0.05,
      waveHeight: 0.6,
      waveLength: 18,
      waveSteepness: 0.5,
      current: STILL,
    },
    drawing: drawing(15, 0.12, 8, 0.5),
  },
  murky: {
    look: {
      tint: '#7d7a45',
      visibility: 1.5,
      cloudiness: 0.4,
      roughness: 0.08,
      waveHeight: 0,
      waveLength: 3,
      waveSteepness: 0.3,
      current: STILL,
    },
    drawing: drawing(2, 0.05, 4, 0.1),
  },
} satisfies Record<string, { look: WaterLook; drawing: WaterDrawing }>

type WaterPreset = keyof typeof WATER_PRESETS

// `WATER_PRESETS`' own keys, in the order they are offered.
export const WATER_PRESET_NAMES = Object.keys(WATER_PRESETS) as [WaterPreset, ...WaterPreset[]]

export type WaterActor = ActorOf<'water'>

/** The actor's fields over a new water's. */
export const waterSettings = (actor: WaterActor): WaterSettings => ({ ...WATER_DEFAULTS, ...actor })

/** The preset whose look the actor has, none once a field of it was changed. */
export function presetOf(actor: WaterActor): WaterPreset | null {
  const water = waterSettings(actor)
  const has = (look: WaterLook) =>
    // The look's own fields, which `water` has all of.
    (Object.keys(look) as (keyof WaterLook)[]).every(field => sameValues(water[field], look[field]))
  return WATER_PRESET_NAMES.find(name => has(WATER_PRESETS[name].look)) ?? null
}

/** Below this share of the light a channel counts as black: its logarithm would have no end. */
const DARKEST = 0.004
/** Centimetres in a metre: the engine counts the water's coefficients per centimetre. */
const CENTIMETRES = 100
/** What the cloudiest water throws back of the light over a centimetre. */
const CLOUDIEST = 0.01

/**
 * The water's volume as the engine reads it, per centimetre: what it takes of each colour, so that a
 * white floor `visibility` metres down keeps the tint of the light, and what it throws back of it.
 */
export function waterVolume({
  tint,
  visibility,
  cloudiness,
}: Pick<WaterSettings, 'tint' | 'visibility' | 'cloudiness'>): {
  absorption: Vec3
  scattering: Vec3
} {
  const [r, g, b] = hexToLinear(tint)
  const absorbed = (share: number) =>
    -Math.log(Math.min(1, Math.max(DARKEST, share))) / (visibility * CENTIMETRES)
  const thrown = (share: number) => share * cloudiness * CLOUDIEST
  return {
    absorption: [absorbed(r), absorbed(g), absorbed(b)],
    scattering: [thrown(r), thrown(g), thrown(b)],
  }
}

/** A wave as the engine's physics takes it (`WaveSpec`). */
export type Wave = {
  direction: [number, number]
  wavelength: number
  amplitude: number
  steepness: number
  phase: number
}

/** The waves of a wind: each one's length and height as shares of the asked ones — the heights add up
 *  to 1 —, and how far it strays from the wind, in degrees. */
const SEA_STATE = [
  { length: 1, height: 0.5, stray: 0 },
  { length: 0.62, height: 0.3, stray: 34 },
  { length: 0.41, height: 0.2, stray: -47 },
]

/** The waves the actor's fields ask: none where they have no height. */
export function wavesOf(water: WaterSettings): Wave[] {
  if (water.waveHeight === 0) return []
  return SEA_STATE.map(({ length, height, stray }, rank) => {
    const heading = (water.waveDirection + stray * water.waveSpread) * DEG
    return {
      direction: [Math.cos(heading), Math.sin(heading)],
      wavelength: water.waveLength * length,
      amplitude: water.waveHeight * height,
      steepness: water.waveSteepness,
      // Apart from the start, so that no crest of all three stands at the world's middle.
      phase: rank * 2.1 + water.wavePhase * DEG,
    }
  })
}

/** Quads to the shortest wave: fewer, and its crests show as facets. */
const QUADS_PER_WAVE = 8
/** Quads to a wave below which its drawing is another wave's. */
const FEWEST_QUADS = 4
/** The most quads along a side: 65 536 on the whole surface. */
const MOST_QUADS = 256

/** Whether `quads` along `side` metres of the world draw the wave as itself. */
export const drawsWave = ({ wavelength }: Wave, side: number, quads: number): boolean =>
  wavelength * quads >= side * FEWEST_QUADS

/**
 * `waves` without those a surface whose longest side is `side` metres in the world cannot draw: the
 * bodies float in none the eye does not see (`docs/fr/ecarts-moteur.md`).
 */
export const heldWaves = (waves: readonly Wave[], side: number): Wave[] =>
  waves.filter(wave => drawsWave(wave, side, MOST_QUADS))

/** The quads of a surface of `x` by `z` metres in the world that `waves` carry: one when none does. */
export function surfaceCuts(waves: readonly Wave[], x: number, z: number): [number, number] {
  const quad = Math.min(...waves.map(wave => wave.wavelength)) / QUADS_PER_WAVE
  const cuts = (side: number) => Math.min(MOST_QUADS, Math.max(1, Math.ceil(side / quad)))
  return [cuts(x), cuts(z)]
}

/**
 * The one of `waters` the bodies float in. The engine's physics holds one for the whole world
 * (`docs/fr/ecarts-moteur.md`): of those that show, the highest `overlapPriority`, the first of the
 * scene among equals.
 */
export function carryingWater<W>(
  waters: readonly W[],
  actorOf: (water: W) => WaterActor,
  shows: (water: W) => boolean,
): W | null {
  const rank = (water: W) => waterSettings(actorOf(water)).overlapPriority
  let best: W | null = null
  for (const water of waters)
    if (shows(water) && (best === null || rank(water) > rank(best))) best = water
  return best
}

/** The water of a scene as written the bodies float in (`carryingWater`). */
export function floatingWater(level: Pick<Level, 'actors'>): WaterActor | null {
  const waters = level.actors.filter((actor): actor is WaterActor => actor.kind === 'water')
  if (waters.length === 0) return null
  const byId = actorsById(level)
  return carryingWater(
    waters,
    water => water,
    water => showsWithParents(water, byId),
  )
}

/** Why a water has no wave: it is hidden, another water carries them, or it is too large for any of
 *  its own (`heldWaves`) — the bodies float in it all the same. */
export type WaterWait = 'hidden' | 'other' | 'large'

/** Two heights the waves cannot tell apart, in metres. */
export const SAME_LEVEL = 1e-3

/** Whether the waves asked of `floating` are all too short for the waters at its height. */
function wavesTooShort(level: Pick<Level, 'actors'>, floating: WaterActor): boolean {
  const waves = wavesOf(waterSettings(floating))
  if (waves.length === 0) return false
  const byId = actorsById(level)
  const height = worldTransformOf(level, floating).position[1]
  let longest = 0
  for (const actor of level.actors) {
    if (actor.kind !== 'water' || !showsWithParents(actor, byId)) continue
    const { position, scale } = worldTransformOf(level, actor)
    if (Math.abs(position[1] - height) >= SAME_LEVEL) continue
    const { width, length } = waterSettings(actor)
    longest = Math.max(longest, Math.abs(width * scale[0]), Math.abs(length * scale[2]))
  }
  return heldWaves(waves, longest).length === 0
}

/** What the water `id` of the scene waits on to carry the waves and the bodies, null when it does. */
export function waterWait(level: Pick<Level, 'actors'>, id: string): WaterWait | null {
  const byId = actorsById(level)
  const water = byId.get(id)
  if (!water) return null
  const floating = floatingWater(level)
  if (floating?.id === id) return wavesTooShort(level, floating) ? 'large' : null
  return showsWithParents(water, byId) ? 'other' : 'hidden'
}

/** How many waters the scene holds, shown or not. */
export const watersIn = ({ actors }: Pick<Level, 'actors'>): number =>
  actors.filter(actor => actor.kind === 'water').length

/** The settings that light a new water's floor and ruffle its surface, those `held` already says —
 *  the scene's or the project's — left out. */
export function newWaterDrawing(
  held: Readonly<Record<string, unknown>>,
): Partial<Record<keyof WaterDrawing, boolean>> {
  return {
    ...('thinWaterCaustics' in held ? {} : { thinWaterCaustics: true }),
    ...('thinWaterRipples' in held ? {} : { thinWaterRipples: true }),
  }
}
