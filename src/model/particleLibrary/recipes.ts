import type { Vec3 } from '@/model/level'
import {
  emptyParticleSystem,
  newModule,
  type ParticleEmitter,
  type ParticleModule,
  type ParticleParameter,
  type ParticleSystem,
} from '@/model/particleSystem'

/**
 * The few lines that make a layer of an effect what it is; the rest is each module's defaults.
 * Only what the engine plays: round camera-facing discs, a constant force, a two-stop colour, so
 * an effect's richness comes from layering emitters (`docs/fr/ecarts-moteur.md`, Particules).
 */
export type Layer = {
  name: string
  /** Plays once, over these seconds. */
  once?: number
  /** Loops with this period, its bursts repeating. */
  every?: number
  rate?: number
  /** The rate multiplied over the loop: `[share of the loop, multiplier]`. */
  ramp?: readonly (readonly [number, number])[]
  /** `[seconds into the loop, particles]`. */
  bursts?: readonly (readonly [number, number])[]
  life: readonly [number, number]
  size: number
  color: string
  opacity?: number
  /** Multiplier of the colour: past 1 it glows under bloom. */
  glow?: number
  /** Born inside a sphere: `[radius, places]`. Each place is one pool: keep them few. */
  sphere?: readonly [number, number]
  /** Born inside a box: `[full size, places]`. */
  box?: readonly [Vec3, number]
  dir?: Vec3
  /** The cone's half angle in degrees: 0 a jet, 180 every direction. */
  angle?: number
  speed?: readonly [number, number]
  /** A share of the Earth's gravity. */
  gravity?: number
  push?: Vec3
  end?: readonly [string, number]
  /** Light that adds up, fading before a surface over this many metres. */
  add?: number
  /** Matter that covers, fading before a surface over this many metres. */
  cover?: number
  linkRate?: string
  linkColor?: string
}

export const EARTH_GRAVITY = 9.81

/** How a speed grows with an effect's size, and a fall with its height. */
export const root = Math.sqrt

const links = (name: 'rate' | 'color', parameter: string | undefined) =>
  parameter ? { links: { [name]: parameter } } : {}

function emitterState(spec: Layer): ParticleModule {
  const base = newModule('emitterState')
  if (spec.once) return { ...base, loop: 'once', loopDuration: spec.once }
  return spec.every ? { ...base, loopDuration: spec.every } : base
}

export function layer(spec: Layer): ParticleEmitter {
  const modules: ParticleModule[] = [emitterState(spec)]
  if (spec.rate !== undefined)
    modules.push({
      ...newModule('spawnRate'),
      rate: spec.rate,
      ...(spec.ramp ? { curve: spec.ramp.map(([t, value]) => ({ t, value })) } : {}),
      ...links('rate', spec.linkRate),
    })
  for (const [time, count] of spec.bursts ?? [])
    modules.push({ ...newModule('spawnBurst'), time, count })
  modules.push({
    ...newModule('initializeParticle'),
    lifetimeMin: spec.life[0],
    lifetimeMax: spec.life[1],
    size: spec.size,
    color: spec.color,
    opacity: spec.opacity ?? 1,
    intensity: spec.glow ?? 1,
    ...links('color', spec.linkColor),
  })
  if (spec.sphere)
    modules.push({
      ...newModule('shapeLocation'),
      shape: 'sphere',
      sphereRadius: spec.sphere[0],
      points: spec.sphere[1],
    })
  if (spec.box)
    modules.push({
      ...newModule('shapeLocation'),
      shape: 'box',
      boxSize: spec.box[0],
      points: spec.box[1],
    })
  modules.push({
    ...newModule('addVelocityInCone'),
    direction: spec.dir ?? [0, 1, 0],
    angle: spec.angle ?? 0,
    speedMin: spec.speed?.[0] ?? 0,
    speedMax: spec.speed?.[1] ?? 0,
  })
  if (spec.gravity)
    modules.push({ ...newModule('gravityForce'), gravity: [0, -EARTH_GRAVITY * spec.gravity, 0] })
  if (spec.push) modules.push({ ...newModule('accelerationForce'), acceleration: spec.push })
  if (spec.end)
    modules.push({ ...newModule('colorOverLife'), endColor: spec.end[0], endOpacity: spec.end[1] })
  modules.push({
    ...newModule('spriteRenderer'),
    blend: spec.cover === undefined ? 'additive' : 'premultiplied',
    softness: spec.add ?? spec.cover ?? 0.05,
  })
  const id = spec.name.toLowerCase().replace(/\W+/g, '-')
  return { id, name: spec.name, enabled: true, determinism: true, seed: 1, modules }
}

/**
 * Past about this radius, in metres, a particle of light is no longer a spark but a body of flame or
 * glare: its own intensity is lowered, or the tone curve flattens its soft edge into a hard disc.
 */
const SPARK_SIZE = 0.04
/** What a very large disc keeps of the intensity asked for. */
const LEAST_GLOW_SHARE = 0.22

/** The intensity a layer's disc can hold before it reads as a flat plate. */
const unsaturated = (intensity: number, size: number): number =>
  1 + (intensity - 1) * Math.max(LEAST_GLOW_SHARE, Math.min(1, (SPARK_SIZE / size) ** 0.6))

/**
 * A finished effect as the engine draws it best: bodies of light under the point where the tone
 * curve would flatten them. Matter is drawn before light whatever the order (`effectInstance.ts`).
 */
export function settled(system: ParticleSystem): ParticleSystem {
  const covers = (emitter: ParticleEmitter): boolean =>
    emitter.modules.some(module => module.type === 'spriteRenderer' && module.blend !== 'additive')
  return {
    ...system,
    emitters: system.emitters.map(emitter => ({
      ...emitter,
      modules: emitter.modules.map(module =>
        module.type === 'initializeParticle' && module.intensity > 1 && !covers(emitter)
          ? { ...module, intensity: unsaturated(module.intensity, module.size) }
          : module,
      ),
    })),
  }
}

/**
 * A system from its layers, with what gameplay sets. Each layer has its own places: on one seed,
 * shaped layers would stack their columns.
 */
export const effect = (
  layers: readonly Layer[],
  parameters: ParticleParameter[] = [],
): ParticleSystem => ({
  ...emptyParticleSystem(layers.map((one, at) => ({ ...layer(one), seed: at + 1 }))),
  parameters,
})

/** Layers meant to rise from the same places: a dense base under a wide top, a nozzle's two jets. */
export const samePlaces = (system: ParticleSystem): ParticleSystem => ({
  ...system,
  emitters: system.emitters.map(emitter => ({ ...emitter, seed: 1 })),
})

/** An emitter whose colour at death follows a parameter too, so its hue holds whatever is set. */
export const fadingTo = (emitter: ParticleEmitter, parameter: string): ParticleEmitter => ({
  ...emitter,
  modules: emitter.modules.map(module =>
    module.type === 'colorOverLife' ? { ...module, links: { endColor: parameter } } : module,
  ),
})

export const FORWARD: Vec3 = [0, 0, 1]
export const BACK: Vec3 = [0, 0, -1]

/** A `Color` parameter, the one a tinted effect reads. */
export const tintable = (value: string): ParticleParameter[] => [
  { name: 'Color', type: 'color', value },
]

/** A float parameter a live script or an actor sets without making a new pool. */
export const rateParameter = (value: number): ParticleParameter[] => [
  { name: 'Rate', type: 'float', value },
]

/** Every layer repeating with this period. */
export const looped = (seconds: number, layers: readonly Layer[]): Layer[] =>
  layers.map(one => ({ ...one, every: seconds }))

/**
 * A system a `Color` parameter tints whatever its value. `wearing` layers hold the tint from birth
 * to death; `cooling` ones are born in their own colour (white-hot, usually) and die in it; `plain`
 * ones ignore it. The colour at death is linked too: left fixed, every tint would die in the
 * default's hue.
 */
export function tinted(
  value: string,
  wearing: readonly Layer[],
  cooling: readonly Layer[] = [],
  plain: readonly Layer[] = [],
  more: ParticleParameter[] = [],
): ParticleSystem {
  const system = effect(
    [...wearing.map(one => ({ ...one, linkColor: 'Color' })), ...cooling, ...plain],
    [...tintable(value), ...more],
  )
  const reached = wearing.length + cooling.length
  return {
    ...system,
    emitters: system.emitters.map((emitter, at) =>
      at < reached ? fadingTo(emitter, 'Color') : emitter,
    ),
  }
}

/** How a shot plays: once, or over and over with this period. */
export const firing = (every?: number): Pick<Layer, 'once' | 'every'> =>
  every ? { every } : { once: 0.8 }

/** Every layer of `layers` played once over `seconds`. */
export const playedOnce = (seconds: number, layers: readonly Layer[]): Layer[] =>
  layers.map(one => ({ ...one, once: seconds }))

/** Rising flames: light that adds up, narrowing as it reddens. */
export const flames = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Flames',
  life: [0.25, 0.7],
  size: 0.1 * s,
  color: '#ff7a24',
  opacity: 0.42,
  glow: 4,
  sphere: [0.2 * s, 4],
  angle: 18,
  speed: [0.1 * root(s), 0.8 * root(s)],
  push: [0, 1.6 * root(s), 0],
  end: ['#c01a00', 0],
  add: 0.2 * s,
  ...over,
  // Thin and many, so they blend into a body instead of stacking as separate discs.
  rate: (over.rate ?? 140) * 1.8,
})

/** A hot heart under the flames: it keeps the base of a fire from reading as separate discs. */
export const flameCore = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Core',
  life: [0.14, 0.34],
  size: 0.07 * s,
  color: '#ffc460',
  opacity: 0.35,
  glow: 5,
  sphere: [0.1 * s, 2],
  angle: 10,
  speed: [0.1 * root(s), 0.5 * root(s)],
  push: [0, 1 * root(s), 0],
  end: ['#ff6a10', 0],
  add: 0.1 * s,
  ...over,
  rate: (over.rate ?? 60) * 1.8,
})

/** Bright crumbs that fly up and go out. */
export const embers = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Embers',
  rate: 12,
  life: [1.2, 2.4],
  size: 0.018 * root(s),
  color: '#ffc266',
  glow: 12,
  angle: 25,
  speed: [1.2 * root(s), 2.6 * root(s)],
  push: [0.3, 0.8, 0],
  end: ['#ff3a00', 0],
  add: 0.02,
  ...over,
})

/** Slow matter drifting up and thinning out. */
export const plume = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Smoke',
  rate: 14,
  life: [3, 5],
  size: 0.4 * s,
  color: '#6e6e6e',
  opacity: 0.4,
  sphere: [0.2 * s, 3],
  angle: 12,
  speed: [0.35 * root(s), 0.7 * root(s)],
  push: [0.2, 0.3, 0],
  end: ['#bdbdbd', 0],
  cover: 0.6 * s,
  ...over,
})

/** Sparks flung out and falling: the thinner, the brighter. */
export const sparkBurst = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Sparks',
  bursts: [[0, 60]],
  life: [0.4, 1.1],
  size: 0.016 * root(s),
  color: '#ffd27a',
  glow: 14,
  angle: 70,
  speed: [2.5 * root(s), 6.5 * root(s)],
  gravity: 1,
  end: ['#ff4d00', 0],
  add: 0.02,
  ...over,
})

/** One instant of light, over before the eye reads its shape. */
export const flash = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Flash',
  bursts: [[0, 3]],
  life: [0.07, 0.13],
  size: 0.6 * s,
  color: '#fff1cc',
  glow: 8,
  angle: 180,
  speed: [0, 0.1],
  end: ['#ff8a30', 0],
  add: 0.3 * s,
  ...over,
})

/** A puff of matter thrown out once: dust, a dirt clod's cloud, a smoke grenade's first breath. */
export const puff = (s: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Puff',
  bursts: [[0, 16]],
  life: [0.5, 1.2],
  size: 0.16 * s,
  color: '#a89f8f',
  opacity: 0.45,
  angle: 70,
  speed: [0.3 * root(s), 1.1 * root(s)],
  push: [0, 0.15, 0],
  end: ['#c9c2b4', 0],
  cover: 0.2 * s,
  ...over,
})

export type BlastColors = {
  flash: string
  /** The fireball, born and at death. */
  fire: readonly [string, string]
  /** The smoke, born and at death. */
  smoke: readonly [string, string]
  sparks: string
}

export const FUEL: BlastColors = {
  flash: '#fff1cc',
  fire: ['#ffb347', '#d42a00'],
  smoke: ['#2b2a29', '#6a6864'],
  sparks: '#ffd27a',
}

/**
 * An explosion, `s` times the small one: a flash, a hot core flung out, a slower fireball that
 * rises, a smoke that outlives them, sparks and dark debris. Staged by bursts at their own time,
 * since nothing grows over its life: the wider layers simply arrive later.
 */
export function blast(
  s: number,
  colors: BlastColors = FUEL,
  over: { debris?: number; smoke?: number; seconds?: number } = {},
): Layer[] {
  const smoke = over.smoke ?? 1
  const debris = over.debris ?? 1
  return playedOnce(over.seconds ?? 1 + root(s) * 0.5, [
    flash(1.1 * s, { color: colors.flash, end: [colors.fire[1], 0], bursts: [[0, 4]] }),
    {
      name: 'Core',
      bursts: [[0, 44]],
      life: [0.18, 0.42],
      size: 0.2 * s,
      color: colors.fire[0],
      opacity: 0.85,
      glow: 6,
      angle: 180,
      speed: [0.8 * s, 3 * s],
      end: [colors.fire[1], 0],
      add: 0.2 * s,
    },
    {
      name: 'Fireball',
      bursts: [
        [0.02, 24],
        [0.09, 18],
      ],
      life: [0.45, 0.95],
      size: 0.42 * s,
      color: colors.fire[0],
      opacity: 0.6,
      glow: 3,
      angle: 180,
      speed: [0.25 * s, 1.1 * s],
      push: [0, 1.1 * root(s), 0],
      end: [colors.fire[1], 0],
      add: 0.3 * s,
    },
    {
      name: 'Smoke',
      bursts: [
        [0.08, Math.round(22 * smoke)],
        [0.3, Math.round(16 * smoke)],
      ],
      life: [1.8 + root(s), 3 + 1.6 * root(s)],
      size: 0.62 * s,
      color: colors.smoke[0],
      opacity: 0.55,
      angle: 110,
      speed: [0.15 * s, 0.55 * s],
      push: [0.08 * s, 0.22 * s, 0],
      end: [colors.smoke[1], 0],
      cover: 0.5 * s,
    },
    sparkBurst(s, {
      bursts: [[0, 70]],
      color: colors.sparks,
      angle: 180,
      speed: [2 * root(s) * root(s), 6.5 * s],
      life: [0.45, 1.3],
    }),
    {
      name: 'Debris',
      bursts: [[0, Math.round(20 * debris)]],
      life: [0.8, 1.7],
      size: 0.024 * s,
      color: '#17130f',
      angle: 65,
      speed: [1.6 * s, 4.6 * s],
      gravity: 1,
      cover: 0.05 * s,
    },
  ])
}

type MuzzleOptions = {
  /** How big, 1 for a pistol. */
  s: number
  color?: string
  /** What it reddens to. */
  end?: string
  /** How many flame tongues, along the barrel. */
  tongues?: number
  /** How wide they open, in degrees. */
  angle?: number
  /** Smoke left in the air, 0 for none. */
  smoke?: number
  /** Repeats with this period instead of firing once. */
  every?: number
}

/** A shot along +Z: over in two or three frames, with what it leaves in the air. */
export function muzzle({
  s,
  color = '#ffd890',
  end = '#ff6a10',
  tongues = 16,
  angle = 9,
  smoke = 1,
  every,
}: MuzzleOptions): Layer[] {
  const loop = firing(every)
  const layers: Layer[] = [
    {
      name: 'Flash',
      bursts: [[0, 4]],
      life: [0.025, 0.05],
      size: 0.075 * s,
      color,
      glow: 16,
      angle: 180,
      speed: [0, 0.1],
      end: [end, 0],
      add: 0.03,
      ...loop,
    },
    {
      name: 'Tongues',
      bursts: [[0, tongues]],
      life: [0.02, 0.05],
      size: 0.024 * s,
      color,
      glow: 14,
      dir: FORWARD,
      angle,
      speed: [5 * s, 15 * s],
      end: [end, 0],
      add: 0.02,
      ...loop,
    },
    {
      name: 'Side blast',
      bursts: [[0, 6]],
      life: [0.02, 0.04],
      size: 0.018 * s,
      color,
      glow: 10,
      dir: FORWARD,
      angle: 75,
      speed: [2 * s, 6 * s],
      end: [end, 0],
      add: 0.02,
      ...loop,
    },
  ]
  if (smoke > 0)
    layers.push({
      name: 'Gun smoke',
      bursts: [[0.01, Math.round(5 * smoke)]],
      life: [0.5, 1.1],
      size: 0.05 * s,
      color: '#b9b6b0',
      opacity: 0.14,
      dir: FORWARD,
      angle: 28,
      speed: [0.2, 0.9],
      push: [0, 0.18, 0],
      end: ['#d2d0cb', 0],
      cover: 0.05,
      ...loop,
    })
  return layers
}

type ImpactOptions = {
  /** The cloud thrown up, born and at death; none, no cloud. */
  cloud?: readonly [string, string]
  /** Hot sparks. */
  sparks?: number
  /** Chips of the surface that fall back. */
  chips?: { count: number; color: string; size?: number }
  /** How big, 1 for a bullet. */
  s?: number
}

/** A hit on a surface facing +Y, played once: rotate the actor to the surface's normal. */
export function impact({ cloud, sparks = 0, chips, s = 1 }: ImpactOptions): Layer[] {
  const layers: Layer[] = []
  if (cloud)
    layers.push(
      puff(s, {
        name: 'Cloud',
        bursts: [[0, 12]],
        life: [0.35, 0.9],
        size: 0.09 * s,
        color: cloud[0],
        opacity: 0.5,
        angle: 28,
        speed: [0.4, 1.8 * root(s)],
        end: [cloud[1], 0],
        cover: 0.08 * s,
      }),
    )
  if (sparks > 0)
    layers.push(
      flash(0.14 * s, { bursts: [[0, 2]], life: [0.03, 0.06], glow: 10, add: 0.03 }),
      sparkBurst(s, {
        bursts: [[0, sparks]],
        life: [0.15, 0.5],
        size: 0.008 * root(s),
        angle: 45,
        speed: [1.5 * root(s), 5 * root(s)],
        glow: 16,
      }),
    )
  if (chips)
    layers.push({
      name: 'Chips',
      bursts: [[0, chips.count]],
      life: [0.3, 0.8],
      size: (chips.size ?? 0.009) * s,
      color: chips.color,
      angle: 40,
      speed: [1.4 * root(s), 3.6 * root(s)],
      gravity: 1,
      cover: 0.01,
    })
  return playedOnce(1.2, layers)
}

type FallOptions = {
  /** How many a second. */
  rate: number
  /** Metres across the square it falls over. */
  across: number
  size: number
  speed: readonly [number, number]
  life: readonly [number, number]
  color: string
  opacity: number
  /** Blown this way as it falls. */
  wind?: Vec3
  /** Places it is born from: the more, the less it reads as columns, the more it costs. */
  places?: number
  spread?: number
  gravity?: number
  glow?: number
  name?: string
  cover?: boolean
}

/** What falls from a sky: a flat box of birthplaces, a cone wide enough to blend its columns. */
export const fall = ({
  rate,
  across,
  size,
  speed,
  life,
  color,
  opacity,
  wind,
  places = 16,
  spread = 16,
  gravity,
  glow,
  name = 'Fall',
  cover = false,
}: FallOptions): Layer => ({
  name,
  rate,
  life,
  size,
  color,
  opacity,
  glow,
  box: [[across, 0, across], places],
  dir: wind ? [wind[0], -1, wind[2]] : [0, -1, 0],
  angle: spread,
  speed,
  gravity,
  end: [color, opacity * 0.6],
  ...(cover ? { cover: size * 2 } : { add: size * 2 }),
})

/** A lingering bank of thin matter over a box: fog, a haze, a slow cloud. */
export const bank = (
  size: Vec3,
  over: Partial<Layer> & { particle: number; color: string },
): Layer => ({
  name: 'Bank',
  rate: 8,
  life: [7, 11],
  opacity: 0.05,
  box: [size, 8],
  angle: 180,
  speed: [0.02, 0.08],
  end: [over.color, 0],
  cover: over.particle,
  size: over.particle,
  ...over,
})
