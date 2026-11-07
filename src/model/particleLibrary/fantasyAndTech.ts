import type { Vec3 } from '@/model/level'
import type { ParticleSystem } from '@/model/particleSystem'
import type { BlastColors, Layer } from './recipes'
import {
  blast,
  effect,
  embers,
  flameCore,
  flames,
  flash,
  playedOnce,
  plume,
  puff,
  samePlaces,
  sparkBurst,
  BACK,
  FORWARD,
  looped,
  rateParameter,
  tinted,
} from './recipes'

export const DOWN: Vec3 = [0, -1, 0]

/** A bright point, so small only bloom makes it read: a spark, a mote, a star. */
export const glint = (
  name: string,
  color: string,
  end: string,
  over: Partial<Layer> = {},
): Layer => ({
  name,
  life: [0.3, 0.8],
  size: 0.012,
  color,
  glow: 12,
  angle: 180,
  speed: [0.2, 0.8],
  end: [end, 0],
  add: 0.02,
  ...over,
})

/** A wide soft light: a halo, a beam's body, a glow on a floor. */
export const halo = (
  name: string,
  color: string,
  end: string,
  over: Partial<Layer> = {},
): Layer => ({
  name,
  life: [0.3, 0.7],
  size: 0.18,
  color,
  opacity: 0.3,
  glow: 3,
  angle: 180,
  speed: [0, 0.1],
  end: [end, 0],
  add: 0.15,
  ...over,
})

/** Matter that covers and thins out: smoke, dust, mist. */
export const cloud = (
  name: string,
  color: string,
  end: string,
  over: Partial<Layer> = {},
): Layer => ({
  name,
  life: [0.8, 1.6],
  size: 0.2,
  color,
  opacity: 0.35,
  angle: 60,
  speed: [0.1, 0.5],
  end: [end, 0],
  cover: 0.15,
  ...over,
})

/** Solid crumbs that fall: chips, drops, shards. */
export const bits = (name: string, color: string, over: Partial<Layer> = {}): Layer => ({
  name,
  life: [0.5, 1.1],
  size: 0.012,
  color,
  angle: 50,
  speed: [1, 3.5],
  gravity: 1,
  end: [color, 0.5],
  cover: 0.02,
  ...over,
})

/** A halo that breathes. */
export const aura = (color: string, end: string, over: Partial<Layer> = {}): Layer => ({
  name: 'Aura',
  every: 1.6,
  rate: 26,
  ramp: [
    [0, 1],
    [0.5, 0.35],
    [1, 1],
  ],
  life: [0.6, 1.1],
  size: 0.18,
  color,
  opacity: 0.12,
  glow: 2,
  sphere: [0.2, 4],
  angle: 180,
  speed: [0.05, 0.2],
  end: [end, 0],
  add: 0.2,
  ...over,
})

/** Bright points that climb. */
export const motes = (color: string, end: string, over: Partial<Layer> = {}): Layer => ({
  name: 'Sparkles',
  rate: 50,
  life: [0.8, 1.6],
  size: 0.012,
  color,
  glow: 12,
  sphere: [0.5, 6],
  angle: 180,
  speed: [0.2, 0.6],
  push: [0, 0.6, 0],
  end: [end, 0],
  add: 0.02,
  ...over,
})

/** A column of light standing on the actor. */
const beam = (color: string, end: string, over: Partial<Layer> = {}): Layer => ({
  name: 'Beam',
  rate: 90,
  life: [0.5, 1],
  size: 0.09,
  color,
  opacity: 0.45,
  glow: 4,
  angle: 3,
  speed: [2.4, 4],
  end: [end, 0],
  add: 0.1,
  ...over,
})

/** A wide flat ring of birthplaces on the ground. */
const ground = (color: string, end: string, over: Partial<Layer> = {}): Layer => ({
  name: 'Ground glow',
  rate: 60,
  life: [0.5, 1.1],
  size: 0.1,
  color,
  opacity: 0.35,
  glow: 3,
  box: [[2.4, 0, 2.4], 8],
  angle: 10,
  speed: [0.2, 0.6],
  end: [end, 0],
  add: 0.1,
  ...over,
})

/** A palette: white-hot heart, the colour itself, what it cools to. */
export type Hues = { hot: string; main: string; deep: string }

/** Tints every layer: those born in the palette's hot colour cool into the tint, the rest wear it. */
export const tintedHues = (
  hues: Hues,
  layers: readonly Layer[],
  plain: readonly Layer[] = [],
): ParticleSystem =>
  tinted(
    hues.main,
    layers.filter(one => one.color !== hues.hot),
    layers.filter(one => one.color === hues.hot),
    plain,
  )

type BoltOptions = {
  /** Metres a second. */
  speed?: number
  /** Seconds of flight: the bolt's range is `speed × flight`. */
  flight?: number
  /** The head's radius, metres. */
  size?: number
  tail?: number
  shed?: number
  gravity?: number
  dir?: Vec3
  /** Seconds each shot leaves at. */
  shots?: readonly number[]
}

/**
 * A shot that flies on its own, so a fast spell needs no moving actor (which would re-pool in
 * steps): all born together, a narrow band of speeds keeps the head tight and a wider one draws
 * the tail behind it. Its range is fixed: play the impact where it lands.
 */
function bolt(
  hues: Hues,
  {
    speed = 18,
    flight = 0.75,
    size = 0.09,
    tail = 80,
    shed = 40,
    gravity,
    dir = FORWARD,
    shots = [0],
  }: BoltOptions = {},
): Layer[] {
  const fired = (count: number): [number, number][] => shots.map(time => [time, count])
  return playedOnce(flight + Math.max(...shots) + 0.05, [
    flash(size * 3, {
      bursts: fired(2),
      color: hues.hot,
      end: [hues.main, 0],
      life: [0.05, 0.1],
      glow: 6,
      add: 0.1,
    }),
    {
      name: 'Head',
      bursts: fired(6),
      life: [flight, flight],
      size,
      color: hues.main,
      opacity: 0.9,
      glow: 7,
      dir,
      angle: 0.3,
      speed: [speed * 0.985, speed],
      gravity,
      end: [hues.main, 0.6],
      add: size,
    },
    {
      name: 'Heart',
      bursts: fired(3),
      life: [flight, flight],
      size: size * 0.45,
      color: hues.hot,
      glow: 14,
      dir,
      angle: 0.2,
      speed: [speed * 0.99, speed],
      gravity,
      end: [hues.hot, 0.7],
      add: size * 0.5,
    },
    {
      name: 'Tail',
      bursts: fired(tail),
      life: [flight * 0.7, flight],
      size: size * 0.55,
      color: hues.main,
      opacity: 0.6,
      glow: 4,
      dir,
      angle: 1,
      speed: [speed * 0.72, speed],
      gravity,
      end: [hues.deep, 0],
      add: size,
    },
    {
      name: 'Shed',
      bursts: fired(shed),
      life: [flight * 0.35, flight],
      size: 0.012,
      color: hues.hot,
      glow: 12,
      dir,
      angle: 5,
      speed: [speed * 0.2, speed * 0.95],
      gravity: (gravity ?? 0) + 0.12,
      end: [hues.deep, 0],
      add: 0.02,
    },
  ])
}

type NovaOptions = {
  /** Metres the shell reaches. */
  radius?: number
  /** Seconds it takes. */
  seconds?: number
  shell?: number
  sparks?: number
  /** Over a ground, up only: a dome rather than a ball. */
  dome?: boolean
}

/**
 * A blast of light: nothing grows over its life, so the shell is a narrow band of speeds thrown
 * out together, its wake a slower and wider band.
 */
export function nova(
  hues: Hues,
  { radius = 2.4, seconds = 0.32, shell = 220, sparks = 50, dome = false }: NovaOptions = {},
): Layer[] {
  const speed = radius / seconds
  const angle = dome ? 92 : 180
  return playedOnce(1.2, [
    flash(radius * 0.35, {
      color: hues.hot,
      end: [hues.main, 0],
      life: [0.07, 0.14],
      glow: 6,
    }),
    {
      name: 'Shell',
      bursts: [[0, shell]],
      life: [seconds * 0.85, seconds * 1.1],
      size: radius * 0.045,
      color: hues.main,
      opacity: 0.75,
      glow: 6,
      angle,
      speed: [speed * 0.95, speed],
      end: [hues.deep, 0],
      add: radius * 0.05,
    },
    {
      name: 'Wake',
      bursts: [[0.05, Math.round(shell * 0.4)]],
      life: [seconds * 1.2, seconds * 2],
      size: radius * 0.1,
      color: hues.main,
      opacity: 0.2,
      glow: 2.5,
      angle,
      speed: [speed * 0.25, speed * 0.55],
      end: [hues.deep, 0],
      add: radius * 0.1,
    },
    glint('Rays', hues.hot, hues.deep, {
      bursts: [[0, sparks]],
      life: [0.2, 0.6],
      size: 0.014,
      glow: 14,
      angle,
      speed: [speed * 0.5, speed * 1.5],
      gravity: 0.2,
    }),
  ])
}

type ChargeOptions = {
  seconds?: number
  /** Metres around the actor the first points appear in. */
  reach?: number
  /** The heart's radius, metres. */
  size?: number
}

/**
 * A charge-up, then its release: nothing grows nor converges, so ever wider layers arrive one
 * after the other, each by its own ramp, and a flash ends it.
 */
export function charge(
  hues: Hues,
  { seconds = 1.6, reach = 0.35, size = 0.1 }: ChargeOptions = {},
): Layer[] {
  const release = seconds - 0.04
  return playedOnce(seconds, [
    glint('Gather', hues.hot, hues.main, {
      rate: 110,
      ramp: [
        [0, 0.15],
        [0.75, 1],
        [1, 1],
      ],
      life: [0.25, 0.55],
      sphere: [reach, 4],
      speed: [0.15, 0.5],
    }),
    halo('Glow', hues.main, hues.deep, {
      rate: 26,
      ramp: [
        [0, 0],
        [0.25, 0.15],
        [1, 1],
      ],
      life: [0.18, 0.34],
      size,
      opacity: 0.5,
      glow: 4,
      add: size,
    }),
    halo('Bloom', hues.main, hues.deep, {
      rate: 16,
      ramp: [
        [0, 0],
        [0.6, 0],
        [1, 1],
      ],
      life: [0.14, 0.28],
      size: size * 2.4,
      opacity: 0.22,
      add: size * 2,
    }),
    flash(size * 4, { bursts: [[release, 2]], color: hues.hot, end: [hues.main, 0], glow: 5 }),
    glint('Release', hues.hot, hues.main, {
      bursts: [[release, 30]],
      life: [0.15, 0.4],
      speed: [1.5, 5],
      glow: 16,
    }),
  ])
}

type ZoneOptions = {
  /** Metres across the square it covers. */
  across?: number
  rate?: number
  /** Metres a second the points climb. */
  rise?: readonly [number, number]
  life?: readonly [number, number]
}

/** What stands on a square of ground: a floor of light, and points that climb from it. */
function zone(
  hues: Hues,
  { across = 5, rate = 80, rise = [0.3, 0.9], life = [0.8, 1.6] }: ZoneOptions = {},
): Layer[] {
  return [
    halo('Floor glow', hues.main, hues.deep, {
      every: 2.4,
      rate: 26,
      ramp: [
        [0, 1],
        [0.5, 0.6],
        [1, 1],
      ],
      life: [0.9, 1.5],
      size: across * 0.18,
      opacity: 0.08,
      glow: 1.6,
      box: [[across, 0, across], 6],
      speed: [0, 0.05],
      add: across * 0.1,
    }),
    glint('Rising', hues.hot, hues.main, {
      rate,
      life,
      box: [[across, 0, across], 8],
      angle: 20,
      speed: rise,
      push: [0, 0.2, 0],
    }),
  ]
}

const blade = (places: number, thickness = 0.03): readonly [Vec3, number] => [
  [thickness, 1, thickness],
  places,
]

const PLASMA = {
  flash: '#ecd8ff',
  fire: ['#b67aff', '#3a12c0'],
  smoke: ['#1a1038', '#50408a'],
  sparks: '#d8c4ff',
} satisfies BlastColors

/** The default of the spells a `Color` retints: they share it so a set reads as one spell. */
const SKY: Hues = { hot: '#ffffff', main: '#5cb4ff', deep: '#1a4bdf' }
const VIOLET: Hues = { hot: '#ffffff', main: '#a06aff', deep: '#3a12c0' }

/** Spells by use: most carry a `Color`, which makes each another school. */
export const MAGIC_SYSTEMS = {
  healAura: () =>
    tinted(
      '#5cff8a',
      [aura('#5cff8a', '#1e8a4a')],
      [motes('#ffffff', '#2adf7a', { push: [0, 1.1, 0] })],
    ),
  healPulse: () =>
    tinted(
      '#5cff8a',
      [],
      [
        flash(0.8, {
          once: 1.6,
          color: '#ffffff',
          end: ['#2adf7a', 0],
          life: [0.2, 0.35],
          glow: 3,
        }),
        motes('#ffffff', '#2adf7a', {
          once: 1.6,
          rate: undefined,
          bursts: [[0, 60]],
          push: [0, 1.4, 0],
        }),
      ],
    ),
  shieldAura: () =>
    tinted(
      '#5cb4ff',
      [aura('#5cb4ff', '#1a4bdf', { sphere: [0.9, 8], size: 0.32, opacity: 0.14, rate: 40 })],
      [motes('#ffffff', '#2a7bff', { sphere: [0.9, 6], push: [0, 0.1, 0], rate: 26 })],
    ),
  arcaneOrb: () =>
    tinted(
      '#a06aff',
      [aura('#a06aff', '#3a12c0', { size: 0.1, sphere: [0.08, 2] })],
      [motes('#ffffff', '#6a3aff', { sphere: [0.3, 4], push: [0, 0, 0] })],
    ),
  arcaneBurst: () =>
    effect(blast(1.3, PLASMA, { debris: 0, smoke: 0.5 }).filter(one => one.name !== 'Debris')),
  poisonCloud: () =>
    tinted(
      '#6ea82a',
      [
        plume(1.3, {
          rate: 12,
          color: '#6ea82a',
          opacity: 0.32,
          end: ['#b4e070', 0],
          speed: [0.1, 0.4],
          angle: 180,
          life: [2.5, 4.5],
        }),
      ],
      [motes('#ffffff', '#4a8a10', { rate: 16, sphere: [1, 4], push: [0, 0.2, 0] })],
    ),
  frostAura: () =>
    tinted(
      '#9ce4ff',
      [aura('#9ce4ff', '#2a7bdf', { rate: 20 })],
      [motes('#ffffff', '#9ce4ff', { rate: 30, push: [0, -0.3, 0], sphere: [0.8, 4] })],
      [
        plume(0.5, {
          rate: 6,
          color: '#d8f0ff',
          opacity: 0.16,
          end: ['#ffffff', 0],
          push: [0, -0.1, 0],
          speed: [0.05, 0.2],
        }),
      ],
    ),
  iceShards: () =>
    effect([
      flash(0.6, { once: 1.2, color: '#e4f6ff', end: ['#4aa8ff', 0] }),
      sparkBurst(1.6, {
        name: 'Shards',
        once: 1.2,
        bursts: [[0, 44]],
        size: 0.022,
        color: '#c4ecff',
        end: ['#4a9bdf', 0.1],
        angle: 180,
        glow: 4,
        speed: [2, 7],
        life: [0.35, 0.9],
      }),
      puff(1, { once: 1.2, color: '#e4f6ff', opacity: 0.3, end: ['#ffffff', 0] }),
    ]),
  lightningSpell: () =>
    effect([
      sparkBurst(1.3, {
        name: 'Arcs',
        every: 0.5,
        bursts: [
          [0, 22],
          [0.22, 18],
        ],
        color: '#d4ecff',
        end: ['#3a6bff', 0],
        gravity: 0,
        angle: 180,
        speed: [5, 12],
        life: [0.04, 0.14],
        size: 0.012,
        glow: 20,
      }),
      flash(0.5, { every: 0.5, bursts: [[0, 1]], color: '#c4e4ff', end: ['#2a5bff', 0], glow: 3 }),
    ]),
  fireSpell: () =>
    effect([
      flames(0.5, {
        sphere: [0.08, 3],
        angle: 180,
        speed: [0.1, 0.4],
        push: [0, 0.7, 0],
        rate: 120,
      }),
      motes('#ffd27a', '#ff4d00', { sphere: [0.3, 3], rate: 34 }),
      embers(0.5, { rate: 8, angle: 180 }),
    ]),
  darkCurse: () =>
    effect([
      cloud('Shadow', '#150a26', '#3a1a6a', {
        rate: 20,
        life: [0.8, 1.6],
        size: 0.22,
        opacity: 0.55,
        sphere: [0.35, 4],
        angle: 180,
        speed: [0.05, 0.3],
        push: [0, 0.35, 0],
        cover: 0.2,
      }),
      motes('#b03aff', '#3a0a6a', { rate: 24, glow: 8 }),
    ]),
  holyBeam: () =>
    effect([
      beam('#fff2c8', '#ffcf5a', { box: [[0.4, 0, 0.4], 3] }),
      motes('#ffffff', '#ffcf5a', { rate: 26, sphere: [0.6, 3], push: [0, 1, 0] }),
      ground('#ffe08a', '#ffb030', { box: [[1.2, 0, 1.2], 4], rate: 30 }),
    ]),
  summonCircle: () =>
    tinted(
      '#a06aff',
      [ground('#a06aff', '#3a12c0')],
      [
        beam('#ffffff', '#6a3aff', {
          rate: 40,
          box: [[2.2, 0, 2.2], 5],
          size: 0.03,
          opacity: 0.9,
          glow: 8,
        }),
      ],
    ),
  teleportIn: () =>
    tinted(
      '#5cb4ff',
      [
        beam('#a8e0ff', '#2a7bff', {
          once: 1.4,
          rate: 160,
          box: [[0.5, 0, 0.5], 3],
          speed: [3, 5],
        }),
      ],
      [
        flash(1, { once: 1.4, color: '#ffffff', end: ['#2a7bff', 0] }),
        motes('#ffffff', '#2a7bff', {
          once: 1.4,
          rate: undefined,
          bursts: [[0, 50]],
          sphere: [0.5, 3],
        }),
      ],
    ),
  portal: () =>
    tinted('#7a5bff', [
      halo('Rim', '#7a5bff', '#2a1a8a', {
        rate: 240,
        life: [0.35, 0.7],
        size: 0.05,
        opacity: 0.8,
        glow: 5,
        box: [[2.2, 3, 0], 16],
        speed: [0.2, 0.7],
        add: 0.05,
      }),
      aura('#3a1aaa', '#150a50', {
        sphere: undefined,
        box: [[1.6, 2.4, 0], 6],
        size: 0.45,
        rate: 18,
      }),
    ]),
  soulWisps: () =>
    tinted(
      '#9cffe8',
      [
        motes('#9cffe8', '#2a8a7a', {
          rate: 8,
          size: 0.045,
          glow: 6,
          sphere: [0.8, 4],
          push: [0.04, 0.3, 0],
          life: [2, 4],
          speed: [0.05, 0.2],
        }),
      ],
      [
        motes('#ffffff', '#2a8a7a', {
          name: 'Trails',
          rate: 30,
          size: 0.012,
          sphere: [0.8, 4],
          push: [0.02, 0.2, 0],
        }),
      ],
    ),
  pixieDust: () =>
    tinted(
      '#ff7ac8',
      [],
      [
        motes('#ffe68a', '#ff7ac8', {
          rate: 70,
          sphere: [0.3, 3],
          gravity: 0.06,
          push: [0, 0, 0],
          speed: [0.1, 0.5],
        }),
      ],
    ),
  buffAura: () =>
    tinted(
      '#ffcf5a',
      [
        ground('#ffcf5a', '#ff7a1a', {
          box: [[1, 0, 1], 4],
          rate: 34,
          speed: [0.5, 1.1],
          size: 0.05,
        }),
      ],
      [motes('#fff2c8', '#ff9a30', { rate: 26, sphere: [0.4, 3], push: [0, 1.4, 0] })],
    ),
  debuffAura: () =>
    tinted(
      '#b03aff',
      [
        ground('#b03aff', '#3a0a6a', {
          box: [[1, 0, 1], 4],
          rate: 28,
          speed: [0.3, 0.8],
          size: 0.06,
        }),
      ],
      [motes('#ecdcff', '#50108a', { rate: 18, sphere: [0.4, 3], push: [0, -0.1, 0] })],
    ),
  castCharge: () => tintedHues(VIOLET, charge(VIOLET)),
  channelLoop: () =>
    tinted(
      SKY.main,
      [
        halo('Glow', SKY.main, SKY.deep, {
          every: 1.2,
          rate: 30,
          ramp: [
            [0, 1],
            [0.5, 0.4],
            [1, 1],
          ],
          size: 0.14,
          opacity: 0.4,
          glow: 4,
          life: [0.2, 0.4],
          speed: [0, 0.04],
        }),
      ],
      [
        motes('#ffffff', SKY.deep, {
          rate: 70,
          sphere: [0.4, 4],
          life: [0.35, 0.7],
          speed: [0.1, 0.4],
          push: [0, 0.3, 0],
        }),
        glint('Arcs', '#ffffff', SKY.deep, {
          every: 0.4,
          bursts: [[0, 8]],
          life: [0.05, 0.12],
          size: 0.008,
          glow: 18,
          speed: [1.5, 4],
        }),
      ],
    ),
  castGround: () =>
    tinted(
      '#ffcf5a',
      [
        ground('#ffcf5a', '#ff7a1a', {
          box: [[1.6, 0, 1.6], 6],
          rate: 44,
          size: 0.32,
          opacity: 0.12,
          speed: [0.02, 0.1],
        }),
      ],
      [
        motes('#ffffff', '#ff9a30', {
          sphere: undefined,
          box: [[1.6, 0, 1.6], 4],
          rate: 40,
          angle: 5,
          speed: [0.5, 1.1],
          push: [0, 0.3, 0],
          life: [0.5, 1.1],
        }),
      ],
    ),
  spellBolt: () => tintedHues(SKY, bolt(SKY)),
  spellImpact: () => tintedHues(SKY, nova(SKY)),
  spellArea: () => tintedHues(SKY, zone(SKY)),
  summonBurst: () =>
    tinted(
      VIOLET.main,
      playedOnce(2.4, [
        ground(VIOLET.main, VIOLET.deep, {
          rate: 90,
          ramp: [
            [0, 0.2],
            [0.55, 1],
            [0.6, 0],
            [1, 0],
          ],
          box: [[2.2, 0, 2.2], 6],
          size: 0.16,
          opacity: 0.3,
        }),
        beam(VIOLET.main, VIOLET.deep, {
          rate: undefined,
          bursts: [[1.35, 220]],
          box: [[1, 0, 1], 4],
          size: 0.1,
          speed: [3, 9],
          life: [0.35, 0.7],
        }),
      ]),
      playedOnce(2.4, [
        flash(1.4, {
          bursts: [[1.35, 3]],
          color: '#ffffff',
          end: [VIOLET.deep, 0],
          life: [0.12, 0.24],
          glow: 5,
        }),
        sparkBurst(1.4, {
          bursts: [[1.35, 70]],
          color: '#ffffff',
          end: [VIOLET.deep, 0],
          angle: 180,
          gravity: 0.3,
          speed: [2, 6.5],
        }),
      ]),
      playedOnce(2.4, [
        puff(1.6, {
          bursts: [[1.38, 24]],
          color: '#2a2438',
          opacity: 0.4,
          end: ['#5a5070', 0],
          angle: 180,
          speed: [0.4, 1.5],
          life: [0.9, 1.8],
        }),
      ]),
    ),
  teleportOut: () =>
    tinted(
      SKY.main,
      playedOnce(1.4, [
        beam(SKY.main, SKY.deep, {
          rate: 200,
          ramp: [
            [0, 1],
            [0.55, 1],
            [0.58, 0],
            [1, 0],
          ],
          box: [[0.5, 0, 0.5], 3],
          speed: [3, 5.5],
          life: [0.25, 0.5],
        }),
      ]),
      playedOnce(1.4, [
        motes('#ffffff', SKY.deep, {
          rate: 120,
          ramp: [
            [0, 0.4],
            [0.55, 1],
            [0.58, 0],
            [1, 0],
          ],
          sphere: undefined,
          box: [[0.6, 1.8, 0.6], 5],
          angle: 10,
          speed: [0.6, 1.6],
          push: [0, 1, 0],
          life: [0.4, 0.8],
        }),
        flash(1.1, {
          bursts: [[0.8, 3]],
          color: '#ffffff',
          end: [SKY.deep, 0],
          life: [0.08, 0.16],
        }),
        glint('Last sparks', '#ffffff', SKY.deep, {
          bursts: [[0.82, 40]],
          speed: [0.5, 2.4],
          push: [0, 0.8, 0],
        }),
      ]),
    ),
  resurrection: () =>
    tinted(
      '#ffe08a',
      playedOnce(4, [
        ground('#ffe08a', '#ffb030', {
          rate: 70,
          ramp: [
            [0, 0.1],
            [0.7, 1],
            [0.82, 0],
            [1, 0],
          ],
          box: [[2.4, 0, 2.4], 6],
          size: 0.22,
          opacity: 0.18,
          glow: 2,
          speed: [0.05, 0.25],
          life: [0.7, 1.2],
        }),
        beam('#ffe08a', '#ffb030', {
          rate: 160,
          ramp: [
            [0, 0],
            [0.35, 0.1],
            [0.8, 1],
            [0.84, 0],
            [1, 0],
          ],
          box: [[0.9, 0, 0.9], 4],
          size: 0.08,
          speed: [2.2, 4.4],
          life: [0.6, 1],
        }),
      ]),
      playedOnce(4, [
        motes('#ffffff', '#ffb030', {
          rate: 90,
          ramp: [
            [0, 0.1],
            [0.8, 1],
            [0.84, 0],
            [1, 0],
          ],
          sphere: undefined,
          box: [[1.6, 0, 1.6], 4],
          angle: 6,
          speed: [0.6, 1.6],
          push: [0, 0.7, 0],
          life: [1, 1.8],
        }),
        flash(2, {
          bursts: [[3.3, 3]],
          color: '#ffffff',
          end: ['#ffb030', 0],
          life: [0.2, 0.4],
          glow: 4,
        }),
        sparkBurst(1.6, {
          bursts: [[3.3, 90]],
          color: '#ffffff',
          end: ['#ffb030', 0],
          angle: 180,
          gravity: 0.12,
          speed: [1.5, 6],
          life: [0.7, 1.6],
        }),
      ]),
    ),
  weaponGlow: () =>
    tinted(
      SKY.main,
      [
        halo('Sheen', SKY.main, SKY.deep, {
          rate: 90,
          box: blade(5),
          size: 0.045,
          opacity: 0.35,
          life: [0.18, 0.36],
          angle: 3,
          speed: [0.3, 0.7],
          add: 0.03,
        }),
      ],
      [
        glint('Sparkles', '#ffffff', SKY.deep, {
          rate: 26,
          box: blade(3, 0.05),
          size: 0.006,
          speed: [0.2, 0.6],
          push: [0, 0.12, 0],
        }),
      ],
    ),
  weaponFire: () =>
    effect([
      flames(0.45, {
        rate: 130,
        sphere: undefined,
        box: blade(5),
        life: [0.2, 0.42],
        speed: [0.1, 0.4],
        push: [0, 1.1, 0],
        add: 0.05,
      }),
      embers(0.3, { rate: 10, box: blade(2), speed: [0.2, 0.6], push: [0.05, 0.5, 0] }),
    ]),
  weaponFrost: () =>
    effect([
      halo('Sheen', '#bdeaff', '#2a7bdf', {
        rate: 70,
        box: blade(4),
        size: 0.035,
        glow: 2.5,
        angle: 3,
        speed: [0.3, 0.7],
        add: 0.03,
      }),
      glint('Frost', '#ffffff', '#7ac8ff', {
        rate: 22,
        box: blade(3),
        life: [0.5, 1],
        size: 0.005,
        gravity: 0.03,
        angle: 20,
        speed: [0.2, 0.7],
        glow: 10,
      }),
      cloud('Cold breath', '#dff4ff', '#ffffff', {
        rate: 7,
        box: blade(2),
        size: 0.06,
        opacity: 0.14,
        gravity: 0.02,
        life: [0.7, 1.3],
        speed: [0, 0.08],
        angle: 180,
        cover: 0.05,
      }),
    ]),
  weaponLightning: () =>
    effect([
      halo('Sheen', '#bcd8ff', '#3a6bff', {
        rate: 40,
        box: blade(3),
        size: 0.12,
        opacity: 0.1,
        life: [0.08, 0.18],
        add: 0.03,
      }),
      glint('Arcs', '#ffffff', '#3a6bff', {
        every: 0.3,
        bursts: [
          [0, 12],
          [0.13, 8],
        ],
        box: blade(4),
        life: [0.03, 0.08],
        size: 0.006,
        speed: [1.5, 5],
        glow: 22,
      }),
    ]),
  weaponPoison: () =>
    tinted('#7ae04a', [
      halo('Sheen', '#7ae04a', '#2a7a1a', {
        rate: 50,
        box: blade(3),
        size: 0.12,
        opacity: 0.12,
        life: [0.2, 0.4],
        add: 0.03,
      }),
      bits('Drips', '#7ae04a', {
        rate: 5,
        box: blade(3, 0.02),
        dir: DOWN,
        angle: 8,
        speed: [0, 0.1],
        size: 0.008,
        glow: 2.2,
        life: [0.4, 0.8],
      }),
      cloud('Fumes', '#7ae04a', '#b4e070', {
        rate: 8,
        box: blade(2),
        size: 0.07,
        opacity: 0.12,
        angle: 40,
        speed: [0.05, 0.2],
        push: [0, 0.2, 0],
        life: [0.6, 1.1],
        cover: 0.05,
      }),
    ]),
  potionBubbles: () =>
    tinted('#ff5ac8', [
      glint('Bubbles', '#ff5ac8', '#ff5ac8', {
        rate: 22,
        box: [[0.06, 0, 0.06], 2],
        size: 0.007,
        opacity: 0.8,
        glow: 2.5,
        angle: 10,
        speed: [0.06, 0.16],
        push: [0, 0.05, 0],
        life: [0.4, 0.9],
      }),
      cloud('Vapour', '#ff5ac8', '#ff5ac8', {
        rate: 4,
        size: 0.04,
        opacity: 0.12,
        angle: 12,
        speed: [0.05, 0.14],
        push: [0, 0.06, 0],
        life: [0.8, 1.4],
        cover: 0.03,
      }),
    ]),
  cauldron: () =>
    tinted(
      '#7ae04a',
      [
        glint('Bubbles', '#7ae04a', '#7ae04a', {
          rate: 60,
          box: [[0.7, 0, 0.7], 6],
          size: 0.03,
          opacity: 0.8,
          glow: 2,
          angle: 20,
          speed: [0.05, 0.22],
          life: [0.25, 0.6],
          add: 0.03,
        }),
        halo('Glow', '#7ae04a', '#7ae04a', {
          rate: 20,
          box: [[0.6, 0, 0.6], 3],
          size: 0.35,
          opacity: 0.12,
          glow: 1.6,
          life: [0.6, 1],
          add: 0.2,
        }),
        plume(0.55, {
          name: 'Vapour',
          rate: 10,
          color: '#7ae04a',
          opacity: 0.2,
          speed: [0.2, 0.5],
          life: [2, 3.4],
          push: [0.05, 0.15, 0],
        }),
      ],
      [
        glint('Pops', '#ffffff', '#7ae04a', {
          every: 0.6,
          bursts: [
            [0, 10],
            [0.25, 7],
          ],
          box: [[0.6, 0, 0.6], 3],
          size: 0.007,
          speed: [0.4, 1.4],
          angle: 50,
          gravity: 0.5,
          life: [0.2, 0.5],
        }),
      ],
    ),
  potionSplash: () =>
    tinted(
      '#ff5ac8',
      playedOnce(2.5, [
        bits('Liquid', '#ff5ac8', {
          bursts: [[0, 70]],
          size: 0.014,
          angle: 70,
          speed: [1.2, 4.2],
          life: [0.35, 0.8],
        }),
        cloud('Cloud', '#ff5ac8', '#ff5ac8', {
          bursts: [[0.02, 22]],
          size: 0.28,
          opacity: 0.32,
          angle: 85,
          speed: [0.3, 1.1],
          life: [1.2, 2.4],
        }),
      ]),
      playedOnce(2.5, [
        glint('Glints', '#ffffff', '#ff5ac8', {
          bursts: [[0, 26]],
          speed: [0.6, 2.6],
          push: [0, 0.4, 0],
          life: [0.4, 1],
        }),
      ]),
      playedOnce(2.5, [
        bits('Glass', '#dff0ff', {
          bursts: [[0, 26]],
          size: 0.008,
          angle: 75,
          speed: [1.4, 3.8],
          life: [0.3, 0.7],
        }),
      ]),
    ),
  breathSpell: () =>
    tinted(
      '#7ac8ff',
      [
        halo('Breath', '#7ac8ff', '#1a4bdf', {
          rate: 420,
          linkRate: 'Rate',
          life: [0.35, 0.6],
          size: 0.16,
          opacity: 0.55,
          glow: 5,
          dir: FORWARD,
          angle: 11,
          speed: [7, 13],
          push: [0, 1.2, 0],
          add: 0.2,
        }),
      ],
      [
        halo('Heart', '#ffffff', '#7ac8ff', {
          rate: 160,
          life: [0.12, 0.24],
          size: 0.08,
          opacity: 1,
          glow: 9,
          dir: FORWARD,
          angle: 6,
          speed: [8, 12],
          add: 0.1,
        }),
        glint('Sparks', '#ffffff', '#7ac8ff', {
          rate: 40,
          dir: FORWARD,
          angle: 16,
          speed: [6, 13],
          life: [0.4, 0.9],
          push: [0, 1.4, 0],
        }),
      ],
      [],
      rateParameter(420),
    ),
  graveRise: () =>
    tinted(
      '#7affc8',
      playedOnce(3, [
        motes('#7affc8', '#2a8a7a', {
          name: 'Wisps',
          rate: 26,
          ramp: [
            [0, 1],
            [0.5, 0.6],
            [1, 0],
          ],
          size: 0.05,
          glow: 4,
          opacity: 0.7,
          sphere: undefined,
          box: [[0.8, 0, 0.8], 4],
          angle: 8,
          speed: [0.4, 1],
          push: [0, 0.25, 0],
          life: [1.2, 2.2],
          add: 0.05,
        }),
        cloud('Ghost mist', '#7affc8', '#7affc8', {
          rate: 10,
          ramp: [
            [0, 1],
            [0.5, 0.6],
            [1, 0],
          ],
          box: [[1, 0, 1], 3],
          size: 0.26,
          opacity: 0.16,
          angle: 30,
          speed: [0.1, 0.4],
          life: [1.4, 2.4],
        }),
      ]),
      [],
      playedOnce(3, [
        bits('Dirt', '#3a2c1e', {
          bursts: [[0, 40]],
          size: 0.016,
          angle: 40,
          speed: [1, 3.6],
          box: [[0.7, 0, 0.7], 3],
          life: [0.35, 0.8],
        }),
        puff(0.9, {
          bursts: [[0, 14]],
          color: '#5a4a38',
          opacity: 0.35,
          end: ['#8a7a64', 0],
        }),
      ]),
    ),
  wandSparkle: () =>
    tinted(
      '#ffe68a',
      [
        halo('Tip', '#ffe68a', '#ff9a30', {
          rate: 14,
          size: 0.035,
          opacity: 0.35,
          life: [0.12, 0.24],
          add: 0.03,
        }),
      ],
      [
        glint('Fizz', '#ffffff', '#ffe68a', {
          rate: 70,
          life: [0.12, 0.4],
          size: 0.005,
          glow: 16,
        }),
      ],
    ),
  starfall: () =>
    tinted(
      '#bcd8ff',
      [],
      [
        glint('Stars', '#ffffff', '#bcd8ff', {
          rate: 16,
          box: [[9, 0, 9], 8],
          dir: DOWN,
          angle: 5,
          speed: [7, 10],
          life: [0.8, 1.1],
          size: 0.035,
          glow: 16,
        }),
        glint('Stardust', '#ffffff', '#bcd8ff', {
          rate: 50,
          box: [[9, 0, 9], 6],
          dir: DOWN,
          angle: 8,
          speed: [1.5, 4],
          life: [1, 1.8],
          size: 0.008,
          glow: 9,
        }),
      ],
    ),
  powerAura: () =>
    tinted(
      '#ffcf5a',
      [
        halo('Tongues', '#ffcf5a', '#ff7a1a', {
          rate: 240,
          life: [0.22, 0.5],
          size: 0.085,
          opacity: 0.5,
          glow: 5,
          box: [[0.7, 0, 0.7], 6],
          angle: 6,
          speed: [1.6, 3.4],
          add: 0.08,
        }),
        halo('Body glow', '#ffcf5a', '#ff7a1a', {
          rate: 12,
          size: 0.6,
          opacity: 0.08,
          glow: 2,
          box: [[0.2, 1.2, 0.2], 2],
          life: [0.25, 0.4],
          add: 0.3,
        }),
      ],
      [
        glint('Rising', '#ffffff', '#ff9a30', {
          rate: 50,
          box: [[0.9, 0, 0.9], 3],
          angle: 10,
          speed: [1.6, 4],
          life: [0.4, 0.9],
        }),
        glint('Arcs', '#ffffff', '#ff9a30', {
          every: 0.6,
          bursts: [
            [0, 10],
            [0.28, 8],
          ],
          box: [[0.6, 1.6, 0.6], 3],
          life: [0.03, 0.08],
          size: 0.008,
          glow: 20,
          speed: [2, 6],
        }),
      ],
    ),
  transformPoof: () =>
    tinted(
      '#ff7ac8',
      playedOnce(1.4, [
        cloud('Poof', '#ff7ac8', '#ff7ac8', {
          bursts: [[0, 26]],
          size: 0.3,
          opacity: 0.75,
          angle: 180,
          speed: [0.5, 1.6],
          life: [0.4, 0.8],
          cover: 0.2,
        }),
      ]),
      playedOnce(1.4, [
        flash(0.9, { color: '#ffffff', end: ['#ff7ac8', 0], life: [0.08, 0.16], glow: 5 }),
        glint('Sparkles', '#ffffff', '#ff7ac8', {
          bursts: [[0.02, 36]],
          speed: [1, 3.2],
          gravity: 0.2,
          life: [0.4, 1],
        }),
      ]),
    ),
  shieldShatter: () =>
    tinted(
      SKY.main,
      playedOnce(1.6, [
        glint('Shards', SKY.main, SKY.deep, {
          bursts: [[0, 70]],
          size: 0.03,
          glow: 4,
          sphere: [0.9, 6],
          speed: [1.5, 5],
          gravity: 0.7,
          life: [0.4, 1],
          add: 0.03,
        }),
      ]),
      playedOnce(1.6, [
        flash(1.2, { color: '#ffffff', end: [SKY.deep, 0], life: [0.06, 0.12] }),
        glint('Glitter', '#ffffff', SKY.deep, {
          bursts: [[0.02, 50]],
          sphere: [0.9, 4],
          speed: [0.3, 1.6],
          gravity: 0.25,
          life: [0.5, 1.2],
        }),
      ]),
    ),
  dispelPuff: () =>
    tinted(
      '#d8f0ff',
      playedOnce(1.2, [
        halo('Ripple', '#d8f0ff', '#7ac8ff', {
          bursts: [[0, 120]],
          size: 0.06,
          opacity: 0.6,
          speed: [4, 4.4],
          life: [0.25, 0.34],
          add: 0.05,
        }),
      ]),
      playedOnce(1.2, [
        flash(0.7, { color: '#ffffff', end: ['#7ac8ff', 0] }),
        glint('Falling', '#ffffff', '#7ac8ff', {
          bursts: [[0.06, 40]],
          speed: [0.3, 1],
          gravity: 0.12,
          life: [0.5, 1],
        }),
      ]),
    ),
  spellFizzle: () =>
    tinted(
      VIOLET.main,
      [],
      playedOnce(1.2, [
        glint('Pops', '#ffffff', VIOLET.deep, {
          bursts: [
            [0, 8],
            [0.3, 5],
            [0.62, 3],
          ],
          speed: [0.4, 1.4],
          gravity: 0.4,
          life: [0.1, 0.3],
        }),
      ]),
      playedOnce(1.2, [
        cloud('Smoke', '#55525a', '#8a8890', {
          bursts: [[0.62, 7]],
          size: 0.07,
          opacity: 0.3,
          angle: 25,
          speed: [0.15, 0.45],
          life: [0.5, 1],
          cover: 0.05,
        }),
      ]),
    ),
  levitation: () =>
    tinted(
      '#9ce4ff',
      [
        aura('#9ce4ff', '#2a7bdf', {
          every: 1,
          rate: 22,
          size: 0.22,
          opacity: 0.2,
          sphere: undefined,
          box: [[0.35, 0, 0.35], 3],
          life: [0.3, 0.6],
          add: 0.15,
        }),
      ],
      [
        glint('Falling', '#ffffff', '#2a7bdf', {
          rate: 36,
          box: [[0.5, 0, 0.5], 3],
          dir: DOWN,
          angle: 14,
          speed: [0.3, 0.8],
          life: [0.4, 0.9],
        }),
      ],
    ),
  invisibilityFade: () =>
    tinted(
      '#bcd8ff',
      playedOnce(1.8, [
        halo('Sheen', '#bcd8ff', '#7a9aff', {
          rate: 60,
          ramp: [
            [0, 1],
            [0.6, 0.6],
            [1, 0],
          ],
          box: [[0.5, 1.7, 0.5], 5],
          size: 0.26,
          opacity: 0.06,
          glow: 1.4,
          life: [0.2, 0.4],
          add: 0.06,
        }),
      ]),
      playedOnce(1.8, [
        glint('Shimmer', '#ffffff', '#7a9aff', {
          rate: 120,
          ramp: [
            [0, 1],
            [0.8, 0.4],
            [1, 0],
          ],
          box: [[0.6, 1.8, 0.6], 8],
          life: [0.12, 0.35],
          size: 0.006,
          speed: [0.2, 0.9],
          glow: 10,
        }),
      ]),
    ),
  charmSparkles: () =>
    tinted(
      '#ff7ac8',
      [aura('#ff7ac8', '#c0107a', { rate: 16, size: 0.14, opacity: 0.22, sphere: [0.25, 3] })],
      [
        motes('#ffffff', '#ff7ac8', {
          rate: 30,
          sphere: [0.4, 3],
          speed: [0.1, 0.3],
          push: [0, 0.5, 0],
          size: 0.016,
          life: [0.7, 1.4],
        }),
      ],
    ),
  angelFeathers: () =>
    effect([
      bits('Feathers', '#f4f4f0', {
        rate: 10,
        box: [[1.2, 0, 1.2], 4],
        dir: DOWN,
        angle: 30,
        speed: [0.2, 0.5],
        gravity: 0.02,
        push: [0.12, 0, 0],
        size: 0.016,
        life: [2.4, 4],
        end: ['#f4f4f0', 0],
      }),
      glint('Light', '#ffffff', '#dff4ff', {
        rate: 12,
        box: [[1, 0, 1], 2],
        dir: DOWN,
        angle: 20,
        speed: [0.2, 0.5],
        size: 0.008,
        glow: 6,
        life: [1, 2],
      }),
    ]),
  soulRelease: () =>
    tinted(
      '#9cffe8',
      playedOnce(3, [
        glint('Soul', '#9cffe8', '#9cffe8', {
          bursts: [[0, 5]],
          size: 0.09,
          opacity: 0.8,
          glow: 5,
          angle: 2,
          speed: [0.95, 1],
          push: [0, 0.3, 0],
          life: [2.6, 3],
          add: 0.08,
        }),
        halo('Column', '#9cffe8', '#2a8a7a', {
          rate: 40,
          ramp: [
            [0, 1],
            [0.3, 0.8],
            [1, 0],
          ],
          size: 0.1,
          opacity: 0.18,
          angle: 3,
          speed: [0.7, 1.2],
          life: [0.9, 1.6],
          add: 0.08,
        }),
      ]),
      playedOnce(3, [
        glint('Motes', '#ffffff', '#2a8a7a', {
          rate: 50,
          ramp: [
            [0, 1],
            [0.3, 0.8],
            [1, 0],
          ],
          box: [[0.5, 0, 0.5], 3],
          angle: 6,
          speed: [0.4, 1.1],
          push: [0, 0.25, 0],
          life: [1, 2],
        }),
      ]),
    ),
}

const FIRE: Hues = { hot: '#fff0c0', main: '#ff8c2e', deep: '#d42a00' }
const FROST: Hues = { hot: '#ffffff', main: '#9ce4ff', deep: '#2a7bdf' }
const LIGHTNING: Hues = { hot: '#ffffff', main: '#bcd8ff', deep: '#3a6bff' }
const WATER: Hues = { hot: '#e4f8ff', main: '#5cc4ff', deep: '#0a5bbf' }
const NATURE: Hues = { hot: '#f0ffc0', main: '#7ae04a', deep: '#1e7a2a' }
const HOLY: Hues = { hot: '#fffbe8', main: '#ffe08a', deep: '#ffb030' }
const SACRED: Hues = { ...HOLY, hot: '#ffffff' }
const SHADOW: Hues = { hot: '#d8a0ff', main: '#7a2ae0', deep: '#1a0a3a' }
const BLOOD: Hues = { hot: '#ff8a7a', main: '#d01a1a', deep: '#4a0508' }
const ARCANE: Hues = { hot: '#ecd8ff', main: '#a06aff', deep: '#3a12c0' }
const TIME: Hues = { hot: '#fff6d8', main: '#ffd27a', deep: '#3a8a9a' }

/** The twelve schools, each with its bolt, its blast and what it leaves on the ground. */
export const ELEMENT_SYSTEMS = {
  fireBolt: () =>
    effect([
      ...bolt(FIRE, { speed: 16, flight: 0.85, size: 0.13, tail: 100, shed: 44 }),
      cloud('Smoke', '#2b2a29', '#6a6864', {
        once: 0.9,
        bursts: [[0, 26]],
        size: 0.1,
        opacity: 0.22,
        dir: FORWARD,
        angle: 2,
        speed: [4, 15],
        life: [0.5, 1.1],
        cover: 0.1,
      }),
    ]),
  fireNova: () =>
    effect([
      ...nova(FIRE, { radius: 3, dome: true }),
      embers(2, { once: 1.2, rate: undefined, bursts: [[0, 40]], angle: 80, speed: [2, 6] }),
      plume(1.4, {
        once: 1.2,
        rate: undefined,
        bursts: [[0.12, 16]],
        sphere: undefined,
        angle: 85,
        speed: [0.8, 2.2],
        life: [1.2, 2.2],
        color: '#2b2a29',
        opacity: 0.32,
        end: ['#6a6864', 0],
      }),
    ]),
  burningGround: () =>
    effect([
      flames(1.1, { rate: 320, sphere: undefined, box: [[4, 0, 4], 10], life: [0.3, 0.6] }),
      embers(0.8, { rate: 24, box: [[4, 0, 4], 3] }),
      plume(0.8, {
        rate: 6,
        sphere: undefined,
        box: [[3.5, 0, 3.5], 3],
        color: '#2b2a29',
        opacity: 0.16,
        end: ['#6a6864', 0],
        life: [2, 3.5],
      }),
    ]),
  fireRain: () =>
    effect([
      glint('Fire drops', '#ffd27a', '#ff3a00', {
        rate: 34,
        box: [[7, 0, 7], 10],
        dir: DOWN,
        angle: 4,
        speed: [6, 9],
        life: [0.7, 1],
        size: 0.05,
        opacity: 0.9,
        glow: 8,
        add: 0.05,
      }),
      embers(1, { rate: 40, box: [[7, 0, 7], 4], dir: DOWN, speed: [2, 5], push: [0.2, 0, 0] }),
    ]),
  meteorFall: () =>
    effect([
      ...bolt(FIRE, {
        speed: 26,
        flight: 1.2,
        size: 0.45,
        tail: 160,
        shed: 80,
        dir: [0, -1, 0.35],
      }),
      cloud('Smoke', '#2b2a29', '#6a6864', {
        once: 1.2,
        bursts: [[0, 44]],
        size: 0.5,
        opacity: 0.3,
        dir: [0, -1, 0.35],
        angle: 2,
        speed: [6, 24],
        life: [0.8, 1.8],
        cover: 0.4,
      }),
    ]),
  meteorImpact: () =>
    effect([
      ...blast(3.2, undefined, { debris: 2.4 }),
      bits('Rocks', '#3a342c', {
        once: 2,
        bursts: [[0, 22]],
        size: 0.14,
        angle: 45,
        speed: [5, 16],
        life: [1, 2.4],
        cover: 0.1,
      }),
      embers(3, { once: 2, rate: undefined, bursts: [[0.05, 60]], angle: 70, speed: [3, 10] }),
    ]),
  frostBolt: () =>
    effect([
      ...bolt(FROST, { speed: 15, flight: 0.85, size: 0.1 }),
      cloud('Cold mist', '#e4f6ff', '#ffffff', {
        once: 0.9,
        bursts: [[0, 22]],
        size: 0.09,
        opacity: 0.2,
        dir: FORWARD,
        angle: 2,
        speed: [3, 14],
        gravity: 0.03,
        life: [0.5, 1.1],
        cover: 0.08,
      }),
      bits('Flakes', '#e4f6ff', {
        once: 0.9,
        bursts: [[0, 24]],
        size: 0.008,
        dir: FORWARD,
        angle: 6,
        speed: [3, 13],
        gravity: 0.3,
        life: [0.5, 1],
      }),
    ]),
  frostNova: () =>
    effect([
      ...nova(FROST, { radius: 3, dome: true }),
      bits('Shards', '#c4ecff', {
        once: 1.2,
        bursts: [[0, 40]],
        size: 0.022,
        angle: 80,
        speed: [2, 7],
        life: [0.4, 1],
      }),
      cloud('Cold mist', '#e4f6ff', '#ffffff', {
        once: 1.2,
        bursts: [[0.08, 18]],
        size: 0.5,
        opacity: 0.2,
        angle: 88,
        speed: [0.8, 2.2],
        gravity: 0.02,
        life: [1, 2],
        cover: 0.3,
      }),
    ]),
  frozenGround: () =>
    effect([
      cloud('Low mist', '#d8f0ff', '#ffffff', {
        rate: 14,
        box: [[5, 0, 5], 6],
        size: 0.6,
        opacity: 0.12,
        angle: 88,
        speed: [0.02, 0.12],
        gravity: 0.002,
        life: [2, 3.6],
        cover: 0.3,
      }),
      glint('Twinkle', '#ffffff', '#9ce4ff', {
        rate: 60,
        box: [[5, 0, 5], 10],
        size: 0.008,
        speed: [0.3, 1.2],
        life: [0.3, 0.9],
        glow: 14,
      }),
      halo('Cold floor', '#9ce4ff', '#2a7bdf', {
        rate: 8,
        box: [[4, 0, 4], 3],
        size: 0.8,
        opacity: 0.06,
        glow: 1.5,
        life: [1, 1.8],
        add: 0.4,
      }),
    ]),
  iceStorm: () =>
    effect([
      bits('Hailstones', '#d8f0ff', {
        rate: 70,
        box: [[8, 0, 8], 10],
        dir: [0.25, -1, 0],
        angle: 5,
        speed: [9, 13],
        life: [0.5, 0.8],
        size: 0.018,
        glow: 1.4,
      }),
      glint('Frost', '#ffffff', '#9ce4ff', {
        rate: 90,
        box: [[8, 0, 8], 6],
        dir: [0.25, -1, 0],
        angle: 16,
        speed: [2, 6],
        life: [0.8, 1.4],
        size: 0.009,
        glow: 6,
      }),
    ]),
  lightningBolt: () =>
    effect([
      ...bolt(LIGHTNING, { speed: 60, flight: 0.22, size: 0.05, tail: 120, shed: 50 }),
      glint('Arcs', '#ffffff', '#3a6bff', {
        once: 0.3,
        bursts: [
          [0, 16],
          [0.1, 10],
        ],
        life: [0.03, 0.08],
        size: 0.008,
        speed: [3, 9],
        glow: 22,
      }),
    ]),
  thunderStrike: () =>
    effect(
      playedOnce(1.4, [
        halo('Bolt', '#d4ecff', '#3a6bff', {
          bursts: [
            [0, 90],
            [0.08, 60],
            [0.2, 50],
          ],
          life: [0.05, 0.1],
          size: 0.06,
          opacity: 1,
          glow: 20,
          angle: 0.6,
          speed: [30, 120],
          add: 0.05,
        }),
        flash(3, {
          bursts: [
            [0, 2],
            [0.08, 1],
            [0.2, 1],
          ],
          color: '#d4ecff',
          end: ['#3a6bff', 0],
          life: [0.05, 0.1],
        }),
        glint('Ground arcs', '#ffffff', '#3a6bff', {
          bursts: [
            [0, 40],
            [0.08, 24],
            [0.2, 24],
          ],
          angle: 88,
          speed: [3, 10],
          life: [0.05, 0.16],
          size: 0.012,
          glow: 20,
        }),
        puff(1.8, {
          bursts: [[0, 22]],
          angle: 88,
          speed: [0.8, 3],
          color: '#5a5650',
          opacity: 0.35,
          end: ['#8a8680', 0],
          life: [0.7, 1.4],
        }),
      ]),
    ),
  staticAura: () =>
    effect(
      looped(0.45, [
        glint('Crawl', '#ffffff', '#3a6bff', {
          bursts: [
            [0, 14],
            [0.17, 8],
            [0.3, 10],
          ],
          box: [[0.7, 1.8, 0.7], 4],
          life: [0.03, 0.09],
          size: 0.007,
          speed: [1.5, 5],
          glow: 22,
        }),
        halo('Hum', '#bcd8ff', '#3a6bff', {
          rate: 14,
          box: [[0.4, 1.6, 0.4], 2],
          size: 0.26,
          opacity: 0.07,
          glow: 2,
          life: [0.1, 0.2],
          add: 0.15,
        }),
      ]),
    ),
  lightningField: () =>
    effect(
      looped(0.7, [
        glint('Strikes', '#ffffff', '#3a6bff', {
          bursts: [
            [0, 42],
            [0.31, 30],
          ],
          box: [[6, 0, 6], 6],
          angle: 3,
          speed: [6, 40],
          life: [0.03, 0.08],
          size: 0.03,
          glow: 18,
          add: 0.03,
        }),
        halo('Flicker', '#bcd8ff', '#3a6bff', {
          bursts: [
            [0, 4],
            [0.31, 3],
          ],
          box: [[6, 0, 6], 3],
          size: 0.7,
          opacity: 0.16,
          glow: 2,
          life: [0.05, 0.12],
          add: 0.3,
        }),
      ]),
    ),
  stoneBolt: () =>
    effect(
      playedOnce(1.2, [
        bits('Boulder', '#4a4238', {
          bursts: [[0, 4]],
          size: 0.17,
          dir: FORWARD,
          angle: 0.5,
          speed: [13.8, 14],
          gravity: 0.3,
          life: [1, 1],
          end: ['#4a4238', 1],
          cover: 0.1,
        }),
        bits('Crumbs', '#6a6050', {
          bursts: [[0, 40]],
          size: 0.022,
          dir: FORWARD,
          angle: 4,
          speed: [6, 13.6],
          gravity: 0.45,
          life: [0.6, 1],
        }),
        cloud('Dust', '#a08a64', '#c9b898', {
          bursts: [[0, 24]],
          size: 0.14,
          opacity: 0.22,
          dir: FORWARD,
          angle: 3,
          speed: [3, 13],
          gravity: 0.1,
          life: [0.5, 1.1],
        }),
      ]),
    ),
  rockSpikes: () =>
    effect(
      playedOnce(1.8, [
        bits('Rocks', '#4a4238', {
          bursts: [
            [0, 14],
            [0.12, 14],
            [0.24, 14],
          ],
          box: [[1.6, 0, 1.6], 3],
          size: 0.08,
          angle: 18,
          speed: [4, 9],
          life: [0.7, 1.4],
          cover: 0.06,
        }),
        bits('Crumbs', '#6a6050', {
          bursts: [
            [0, 30],
            [0.12, 24],
            [0.24, 24],
          ],
          box: [[1.6, 0, 1.6], 3],
          size: 0.02,
          angle: 40,
          speed: [2, 6],
          life: [0.5, 1],
        }),
        cloud('Dust', '#8a7a60', '#b4a68a', {
          bursts: [
            [0, 14],
            [0.12, 12],
            [0.24, 12],
          ],
          box: [[1.8, 0, 1.8], 3],
          size: 0.4,
          opacity: 0.32,
          angle: 80,
          speed: [0.5, 1.6],
          life: [1, 2],
          cover: 0.3,
        }),
      ]),
    ),
  quakeDust: () =>
    effect(
      looped(0.9, [
        cloud('Dust', '#8a7a60', '#b4a68a', {
          bursts: [[0, 16]],
          box: [[6, 0, 6], 8],
          size: 0.35,
          opacity: 0.22,
          angle: 85,
          speed: [0.2, 0.9],
          life: [0.8, 1.6],
          cover: 0.3,
        }),
        bits('Hopping stones', '#4a4238', {
          bursts: [
            [0, 20],
            [0.14, 12],
          ],
          box: [[6, 0, 6], 4],
          size: 0.03,
          angle: 25,
          speed: [0.8, 2.2],
          life: [0.2, 0.45],
        }),
      ]),
    ),
  stoneSkin: () =>
    effect([
      bits('Crumbs', '#6a6050', {
        rate: 18,
        box: [[0.6, 1.7, 0.6], 6],
        angle: 180,
        speed: [0.2, 0.6],
        size: 0.01,
        life: [0.5, 0.9],
      }),
      cloud('Dust', '#a08a64', '#c9b898', {
        rate: 7,
        box: [[0.5, 1.7, 0.5], 2],
        size: 0.12,
        opacity: 0.14,
        angle: 180,
        speed: [0.02, 0.1],
        gravity: 0.02,
        life: [0.7, 1.3],
        cover: 0.1,
      }),
      glint('Glints', '#fff2c8', '#a08a64', {
        rate: 8,
        box: [[0.6, 1.7, 0.6], 2],
        size: 0.006,
        speed: [0.2, 0.8],
        life: [0.2, 0.5],
        glow: 8,
      }),
    ]),
  windSlash: () =>
    effect(
      playedOnce(0.9, [
        halo('Slash', '#dff4ee', '#8ac8c0', {
          bursts: [[0, 170]],
          size: 0.03,
          opacity: 0.5,
          glow: 1.6,
          dir: FORWARD,
          angle: 9,
          speed: [14, 22],
          life: [0.25, 0.4],
          add: 0.03,
        }),
        glint('Streaks', '#ffffff', '#8ac8c0', {
          bursts: [[0, 50]],
          size: 0.008,
          glow: 6,
          dir: FORWARD,
          angle: 12,
          speed: [18, 28],
          life: [0.15, 0.3],
        }),
        bits('Leaves', '#5a7a2a', {
          bursts: [[0.02, 14]],
          size: 0.018,
          dir: FORWARD,
          angle: 22,
          speed: [3, 8],
          gravity: 0.12,
          life: [0.5, 0.9],
          end: ['#5a7a2a', 0],
        }),
      ]),
    ),
  whirlwind: () =>
    effect([
      cloud('Funnel', '#b8ae9a', '#d4ccba', {
        rate: 150,
        size: 0.13,
        opacity: 0.16,
        angle: 16,
        speed: [3, 6],
        life: [0.9, 1.6],
        cover: 0.1,
      }),
      cloud('Skirt', '#a89f8f', '#c9c2b4', {
        rate: 24,
        size: 0.3,
        opacity: 0.2,
        angle: 88,
        speed: [0.5, 1.6],
        life: [0.6, 1.2],
        cover: 0.2,
      }),
      bits('Debris', '#4a4238', {
        rate: 22,
        size: 0.014,
        angle: 22,
        speed: [3, 7],
        gravity: 0.25,
        life: [1, 1.8],
      }),
    ]),
  gustAura: () =>
    tinted(
      '#dff4ee',
      [
        halo('Gusts', '#dff4ee', '#8ac8c0', {
          rate: 70,
          box: [[0.9, 0, 0.9], 4],
          size: 0.022,
          opacity: 0.4,
          glow: 2,
          angle: 12,
          speed: [1.8, 3.6],
          life: [0.3, 0.6],
          add: 0.02,
        }),
      ],
      [
        glint('Flecks', '#ffffff', '#8ac8c0', {
          rate: 26,
          box: [[1, 0, 1], 2],
          angle: 25,
          speed: [1, 3],
          size: 0.006,
          glow: 6,
        }),
      ],
    ),
  waterBolt: () =>
    effect([
      ...bolt(WATER, { speed: 13, flight: 0.85, gravity: 0.2 }),
      bits('Droplets', '#a8dcff', {
        once: 0.9,
        bursts: [[0, 44]],
        size: 0.012,
        dir: FORWARD,
        angle: 7,
        speed: [3, 12],
        life: [0.4, 0.9],
      }),
      cloud('Spray', '#dff0ff', '#ffffff', {
        once: 0.9,
        bursts: [[0, 16]],
        size: 0.08,
        opacity: 0.16,
        dir: FORWARD,
        angle: 4,
        speed: [2, 11],
        life: [0.4, 0.9],
        cover: 0.06,
      }),
    ]),
  tidalBurst: () =>
    effect(
      playedOnce(2.2, [
        halo('Column', '#7ac8ff', '#0a5bbf', {
          bursts: [
            [0, 90],
            [0.1, 60],
          ],
          size: 0.14,
          opacity: 0.5,
          glow: 1.4,
          angle: 9,
          speed: [3, 9],
          gravity: 1,
          life: [0.8, 1.5],
          add: 0.1,
        }),
        bits('Droplets', '#c4e8ff', {
          bursts: [
            [0, 90],
            [0.1, 70],
          ],
          size: 0.018,
          angle: 28,
          speed: [3, 9],
          life: [0.7, 1.6],
        }),
        cloud('Foam', '#f0f8ff', '#ffffff', {
          bursts: [[0.02, 22]],
          size: 0.36,
          opacity: 0.4,
          angle: 88,
          speed: [0.8, 2.6],
          gravity: 0.03,
          life: [0.8, 1.6],
          cover: 0.2,
        }),
      ]),
    ),
  healingRain: () =>
    tinted(
      '#7affc8',
      [
        halo('Rain', '#7affc8', '#2a8a7a', {
          rate: 220,
          box: [[5, 0, 5], 8],
          dir: DOWN,
          angle: 2,
          speed: [5, 6.5],
          life: [0.5, 0.6],
          size: 0.012,
          opacity: 0.6,
          glow: 2,
          add: 0.02,
        }),
      ],
      [
        glint('Motes', '#ffffff', '#2a8a7a', {
          rate: 26,
          box: [[5, 0, 5], 4],
          dir: DOWN,
          angle: 14,
          speed: [0.8, 1.6],
          life: [1.6, 2.6],
        }),
      ],
    ),
  bubbleShield: () =>
    tinted(
      '#7ac8ff',
      [
        halo('Bubbles', '#7ac8ff', '#2a7bff', {
          rate: 26,
          sphere: [0.95, 8],
          size: 0.03,
          opacity: 0.4,
          glow: 2,
          speed: [0.1, 0.3],
          push: [0, 0.2, 0],
          life: [0.8, 1.6],
          add: 0.03,
        }),
        aura('#7ac8ff', '#2a7bff', {
          rate: 12,
          size: 0.5,
          opacity: 0.05,
          sphere: [0.6, 4],
          add: 0.3,
        }),
      ],
      [
        glint('Glints', '#ffffff', '#2a7bff', {
          rate: 16,
          sphere: [1, 4],
          speed: [0.3, 1],
          size: 0.006,
          life: [0.2, 0.6],
        }),
      ],
    ),
  thornBurst: () =>
    effect(
      playedOnce(1.2, [
        bits('Thorns', '#3a4a1a', {
          bursts: [[0, 60]],
          size: 0.018,
          angle: 180,
          speed: [4, 11],
          gravity: 0.5,
          life: [0.25, 0.7],
        }),
        flash(0.5, { color: NATURE.hot, end: [NATURE.deep, 0], life: [0.06, 0.12], glow: 3 }),
        glint('Pollen', NATURE.hot, NATURE.deep, {
          bursts: [[0.03, 30]],
          speed: [0.3, 1.6],
          gravity: 0.08,
          life: [0.6, 1.2],
          size: 0.01,
          glow: 5,
        }),
      ]),
    ),
  leafBurst: () =>
    effect(
      playedOnce(3, [
        bits('Green leaves', '#4a8a2a', {
          bursts: [[0, 50]],
          size: 0.024,
          angle: 180,
          speed: [1.5, 5],
          gravity: 0.1,
          push: [0.15, 0, 0],
          life: [1.2, 2.6],
          end: ['#4a8a2a', 0],
        }),
        bits('Pale leaves', '#9ac84a', {
          bursts: [[0, 34]],
          size: 0.02,
          angle: 180,
          speed: [1, 4],
          gravity: 0.08,
          push: [0.15, 0, 0],
          life: [1, 2.4],
          end: ['#9ac84a', 0],
        }),
      ]),
    ),
  bloomCircle: () =>
    tinted(
      NATURE.main,
      [
        ground(NATURE.main, NATURE.deep, {
          rate: 30,
          size: 0.14,
          opacity: 0.16,
          speed: [0.05, 0.2],
        }),
      ],
      [
        motes(NATURE.hot, NATURE.deep, {
          name: 'Spores',
          rate: 24,
          sphere: undefined,
          box: [[2.4, 0, 2.4], 4],
          angle: 24,
          speed: [0.2, 0.6],
          push: [0, 0.1, 0],
          size: 0.014,
          glow: 5,
          life: [1.6, 3],
        }),
      ],
      [
        bits('Petals', '#ffb4d8', {
          rate: 6,
          box: [[2.2, 0, 2.2], 3],
          angle: 30,
          speed: [0.4, 1],
          gravity: 0.03,
          size: 0.016,
          life: [1.2, 2.2],
          end: ['#ffb4d8', 0],
        }),
      ],
    ),
  entangle: () =>
    effect(
      looped(1.1, [
        bits('Roots', '#3a2c1e', {
          bursts: [
            [0, 14],
            [0.5, 10],
          ],
          box: [[0.9, 0, 0.9], 3],
          size: 0.022,
          angle: 12,
          speed: [1, 2.2],
          life: [0.25, 0.5],
        }),
        glint('Sap', NATURE.hot, NATURE.deep, {
          bursts: [
            [0, 10],
            [0.5, 8],
          ],
          box: [[0.9, 0, 0.9], 2],
          angle: 12,
          speed: [0.5, 1.2],
          life: [0.4, 0.8],
          size: 0.012,
          glow: 7,
        }),
        cloud('Dust', '#6a5a44', '#8a7a64', {
          bursts: [[0, 6]],
          box: [[0.9, 0, 0.9], 2],
          size: 0.14,
          opacity: 0.2,
          angle: 60,
          life: [0.5, 1],
          cover: 0.1,
        }),
      ]),
    ),
  holyNova: () =>
    effect([
      ...nova(HOLY, { radius: 3.4 }),
      glint('Beams', '#ffffff', HOLY.deep, {
        once: 1.2,
        bursts: [[0, 60]],
        size: 0.022,
        glow: 11,
        speed: [10, 22],
        life: [0.12, 0.28],
      }),
      glint('Falling light', '#fffbe8', HOLY.deep, {
        once: 1.2,
        bursts: [[0.12, 50]],
        sphere: [1.8, 4],
        speed: [0.4, 1.4],
        gravity: 0.06,
        life: [0.8, 1.6],
      }),
    ]),
  smite: () =>
    effect(
      playedOnce(1.4, [
        halo('Column', HOLY.main, HOLY.deep, {
          bursts: [[0, 240]],
          box: [[0.5, 0, 0.5], 3],
          size: 0.16,
          opacity: 0.5,
          glow: 6,
          angle: 1.5,
          speed: [8, 30],
          life: [0.25, 0.4],
          add: 0.1,
        }),
        halo('White core', '#ffffff', HOLY.main, {
          bursts: [[0, 110]],
          size: 0.06,
          opacity: 1,
          glow: 14,
          angle: 0.6,
          speed: [10, 34],
          life: [0.14, 0.3],
          add: 0.05,
        }),
        flash(2.2, { color: '#ffffff', end: [HOLY.deep, 0], life: [0.08, 0.16] }),
        puff(1.4, {
          bursts: [[0, 16]],
          angle: 88,
          speed: [0.8, 2.6],
          color: '#c9bfa4',
          opacity: 0.3,
          end: ['#e4dcc4', 0],
        }),
        glint('Sparkles', '#ffffff', HOLY.deep, {
          bursts: [[0.05, 70]],
          box: [[1, 3, 1], 5],
          speed: [0.3, 1],
          gravity: 0.05,
          life: [0.5, 1.2],
        }),
      ]),
    ),
  blessing: () =>
    tinted(
      HOLY.main,
      [
        halo('Shaft', HOLY.main, HOLY.deep, {
          rate: 22,
          box: [[0.5, 0, 0.5], 3],
          dir: DOWN,
          angle: 4,
          size: 0.24,
          opacity: 0.09,
          glow: 2,
          speed: [0.8, 1.2],
          life: [1.4, 2],
          add: 0.2,
        }),
      ],
      [
        glint('Motes', '#ffffff', HOLY.deep, {
          rate: 40,
          box: [[0.9, 0, 0.9], 4],
          dir: DOWN,
          angle: 8,
          speed: [0.5, 1],
          life: [1.5, 2.4],
        }),
      ],
    ),
  divineShield: () =>
    effect([
      halo('Dome', HOLY.main, HOLY.deep, {
        rate: 60,
        sphere: [1.1, 10],
        size: 0.36,
        opacity: 0.07,
        glow: 2.4,
        speed: [0, 0.04],
        life: [0.3, 0.6],
        add: 0.1,
      }),
      glint('Sparkles', '#ffffff', HOLY.deep, {
        rate: 50,
        sphere: [1.15, 6],
        speed: [0.2, 0.7],
        push: [0, 0.15, 0],
        life: [0.3, 0.8],
        size: 0.008,
      }),
    ]),
  sacredGround: () =>
    tintedHues(SACRED, [
      ...zone(SACRED),
      beam('#ffffff', HOLY.deep, {
        rate: 26,
        box: [[4.5, 0, 4.5], 4],
        size: 0.022,
        opacity: 0.9,
        glow: 7,
        speed: [1.8, 3],
        life: [0.8, 1.4],
      }),
    ]),
  shadowBolt: () =>
    effect([
      ...bolt(SHADOW, { speed: 14, flight: 0.9, size: 0.11, shed: 30 }),
      cloud('Darkness', '#0a0614', '#2a1a4a', {
        once: 0.95,
        bursts: [[0, 40]],
        size: 0.13,
        opacity: 0.5,
        dir: FORWARD,
        angle: 1.6,
        speed: [7, 14],
        life: [0.5, 0.9],
        cover: 0.1,
      }),
    ]),
  shadowNova: () =>
    effect([
      ...nova(SHADOW, { radius: 2.6 }),
      cloud('Darkness', '#0a0614', '#2a1a4a', {
        once: 1.2,
        bursts: [[0, 40]],
        size: 0.34,
        opacity: 0.6,
        angle: 180,
        speed: [0.8, 3.2],
        life: [0.5, 1.1],
        cover: 0.25,
      }),
    ]),
  voidZone: () =>
    effect([
      cloud('Void', '#06030c', '#1a0a3a', {
        rate: 20,
        box: [[4, 0, 4], 6],
        size: 0.8,
        opacity: 0.45,
        angle: 88,
        speed: [0, 0.05],
        life: [1.2, 2.2],
        cover: 0.25,
      }),
      cloud('Wisps', '#150a26', '#3a1a6a', {
        rate: 16,
        box: [[3.6, 0, 3.6], 4],
        size: 0.14,
        opacity: 0.4,
        angle: 10,
        speed: [0.4, 1],
        push: [0, 0.3, 0],
        life: [1, 1.8],
        cover: 0.1,
      }),
      glint('Motes', SHADOW.hot, SHADOW.deep, {
        rate: 36,
        box: [[4, 0, 4], 4],
        angle: 8,
        speed: [0.3, 0.9],
        life: [0.7, 1.4],
        glow: 9,
      }),
    ]),
  shadowStep: () =>
    effect(
      playedOnce(1.4, [
        cloud('Darkness', '#0a0614', '#2a1a4a', {
          bursts: [[0, 26]],
          size: 0.3,
          opacity: 0.6,
          angle: 180,
          speed: [0.3, 1.2],
          life: [0.4, 0.9],
          box: [[0.4, 1.6, 0.4], 3],
          cover: 0.2,
        }),
        glint('Motes', SHADOW.hot, SHADOW.deep, {
          bursts: [[0, 40]],
          box: [[0.5, 1.7, 0.5], 3],
          speed: [0.3, 1.2],
          push: [0, 0.7, 0],
          life: [0.4, 1],
        }),
        cloud('Streaks', '#150a26', '#3a1a6a', {
          bursts: [[0, 14]],
          size: 0.08,
          opacity: 0.5,
          dir: BACK,
          angle: 8,
          speed: [3, 7],
          life: [0.2, 0.4],
          cover: 0.05,
        }),
      ]),
    ),
  bloodBolt: () =>
    effect([
      ...bolt(BLOOD, { speed: 13, flight: 0.85, gravity: 0.15 }),
      bits('Drops', '#6a0a0c', {
        once: 0.9,
        bursts: [[0, 40]],
        size: 0.012,
        dir: FORWARD,
        angle: 6,
        speed: [3, 12],
        life: [0.4, 0.9],
      }),
    ]),
  bloodNova: () =>
    effect([
      ...nova(BLOOD, { radius: 2.2 }),
      bits('Drops', '#6a0a0c', {
        once: 1.2,
        bursts: [[0, 80]],
        size: 0.014,
        angle: 180,
        speed: [2, 7],
        life: [0.4, 0.9],
      }),
      cloud('Red mist', '#7a0a10', '#a04048', {
        once: 1.2,
        bursts: [[0.03, 18]],
        size: 0.32,
        opacity: 0.3,
        angle: 180,
        speed: [0.4, 1.4],
        gravity: 0.02,
        life: [0.8, 1.6],
        cover: 0.2,
      }),
    ]),
  lifeDrain: () =>
    tinted(
      '#d01a1a',
      [
        halo('Stream', '#d01a1a', '#4a0508', {
          rate: 120,
          size: 0.03,
          opacity: 0.6,
          glow: 5,
          dir: FORWARD,
          angle: 1.4,
          speed: [5, 6],
          life: [0.95, 1.05],
          add: 0.03,
        }),
      ],
      [
        glint('Motes', '#ffffff', '#4a0508', {
          rate: 40,
          dir: FORWARD,
          angle: 5,
          speed: [3, 6],
          life: [0.6, 1.1],
        }),
      ],
    ),
  bloodRitual: () =>
    effect([
      ...zone(BLOOD, { across: 3.6, rate: 50, rise: [0.2, 0.6] }),
      cloud('Red mist', '#7a0a10', '#a04048', {
        rate: 7,
        box: [[3, 0, 3], 3],
        size: 0.4,
        opacity: 0.16,
        angle: 80,
        speed: [0.05, 0.25],
        life: [1.6, 3],
        cover: 0.25,
      }),
    ]),
  arcaneMissile: () =>
    effect(bolt(ARCANE, { speed: 20, flight: 0.7, size: 0.07, tail: 70, shed: 60 })),
  arcaneBarrage: () =>
    effect(
      bolt(ARCANE, {
        speed: 22,
        flight: 0.65,
        size: 0.055,
        tail: 36,
        shed: 18,
        shots: [0, 0.16, 0.32],
      }),
    ),
  runeGlyphs: () =>
    tinted(
      ARCANE.main,
      [
        ground(ARCANE.main, ARCANE.deep, {
          box: [[2.6, 0, 2.6], 6],
          rate: 50,
          size: 0.09,
          opacity: 0.3,
          speed: [0.02, 0.08],
        }),
      ],
      [
        beam('#ffffff', ARCANE.deep, {
          name: 'Needles',
          rate: 30,
          box: [[2.4, 0, 2.4], 4],
          size: 0.012,
          opacity: 1,
          glow: 12,
          angle: 1,
          speed: [1.2, 2.4],
          life: [0.4, 0.8],
          add: 0.02,
        }),
      ],
    ),
  manaRestore: () =>
    tinted(
      SKY.main,
      playedOnce(1.8, [
        halo('Pulse', SKY.main, SKY.deep, {
          bursts: [
            [0, 10],
            [0.6, 8],
          ],
          size: 0.55,
          opacity: 0.1,
          glow: 2,
          box: [[0.3, 1.2, 0.3], 2],
          life: [0.3, 0.5],
          add: 0.3,
        }),
      ]),
      playedOnce(1.8, [
        glint('Rising', '#ffffff', SKY.deep, {
          rate: 80,
          ramp: [
            [0, 1],
            [0.7, 0.6],
            [1, 0],
          ],
          box: [[0.9, 0, 0.9], 4],
          angle: 5,
          speed: [0.8, 1.8],
          life: [0.5, 1],
        }),
      ]),
    ),
  timeStop: () =>
    effect([
      glint('Stilled', TIME.hot, TIME.deep, {
        rate: 26,
        sphere: [3, 14],
        speed: [0.03, 0.12],
        life: [3, 5],
        size: 0.016,
        glow: 9,
      }),
      halo('Haze', TIME.main, TIME.deep, {
        rate: 3,
        sphere: [2, 3],
        size: 0.9,
        opacity: 0.04,
        glow: 1.4,
        speed: [0, 0.01],
        life: [3, 5],
        add: 0.5,
      }),
    ]),
  timeRift: () =>
    tinted(
      TIME.main,
      [
        halo('Slit', TIME.main, TIME.deep, {
          rate: 220,
          box: [[0.1, 2.4, 0], 8],
          size: 0.035,
          opacity: 0.8,
          glow: 8,
          angle: 0,
          speed: [0.5, 1],
          life: [0.2, 0.4],
          add: 0.03,
        }),
      ],
      [
        glint('Hanging', '#ffffff', TIME.deep, {
          rate: 24,
          box: [[1.2, 2.6, 1.2], 4],
          speed: [0.1, 0.35],
          life: [1.6, 3],
          size: 0.009,
        }),
      ],
    ),
  hasteTrail: () =>
    tinted(
      '#c8ff5a',
      [
        halo('Streaks', '#c8ff5a', '#4a9a1a', {
          rate: 80,
          box: [[0.5, 1.6, 0.2], 4],
          size: 0.014,
          opacity: 0.6,
          glow: 5,
          dir: BACK,
          angle: 3,
          speed: [3, 5],
          life: [0.2, 0.4],
          add: 0.02,
        }),
      ],
      [
        glint('Rising', '#ffffff', '#4a9a1a', {
          rate: 22,
          box: [[0.6, 0, 0.6], 2],
          angle: 12,
          speed: [0.8, 1.8],
          life: [0.3, 0.7],
        }),
      ],
    ),
  slowField: () =>
    tinted(
      '#7ac8e0',
      [
        halo('Floor glow', '#7ac8e0', '#2a6a9a', {
          rate: 12,
          box: [[5, 0, 5], 4],
          size: 0.7,
          opacity: 0.08,
          glow: 1.5,
          speed: [0, 0.02],
          life: [1.6, 2.6],
          add: 0.4,
        }),
      ],
      [
        glint('Slow motes', '#ffffff', '#2a6a9a', {
          rate: 30,
          box: [[5, 2.4, 5], 12],
          dir: DOWN,
          angle: 60,
          speed: [0.05, 0.2],
          life: [2.4, 4],
          size: 0.012,
          glow: 8,
        }),
      ],
    ),
}

const ALIEN: Hues = { hot: '#f4ffd8', main: '#8aff3a', deep: '#1e8a2a' }
const RED_LASER: Hues = { hot: '#ffffff', main: '#ff3a3a', deep: '#a00a1a' }

type EngineOptions = {
  size: number
  speed: readonly [number, number]
  life: readonly [number, number]
  rate: number
  color: string
  end: string
  /** Where the plume is born: a large ship's nozzle is no point. */
  nozzle?: readonly [Vec3, number]
}

/** A ship's engine, thrusting along -Z. Its `Color` tints it, its `Rate` is the throttle, live. */
function engine({ size, speed, life, rate, color, end, nozzle }: EngineOptions): ParticleSystem {
  const system = tinted(
    color,
    [
      halo('Plume', color, end, {
        rate,
        linkRate: 'Rate',
        life,
        size,
        opacity: 0.8,
        glow: 8,
        box: nozzle,
        dir: BACK,
        angle: 4,
        speed,
        add: size,
      }),
      halo('Glare', color, end, {
        rate: 18,
        life: [0.1, 0.18],
        size: size * 3,
        opacity: 0.1,
        glow: 2,
        box: nozzle,
        add: size * 2,
      }),
    ],
    [
      halo('Core', '#ffffff', color, {
        rate: rate * 0.3,
        life: [life[0] * 0.5, life[1] * 0.45],
        size: size * 0.55,
        opacity: 1,
        glow: 12,
        box: nozzle,
        dir: BACK,
        angle: 2,
        speed: [speed[0] * 0.5, speed[1] * 0.55],
        add: size * 0.5,
      }),
    ],
    [],
    rateParameter(rate),
  )
  // Its layers must share their nozzles, and a shape's places come from the seed.
  return samePlaces(system)
}

/** Machines of tomorrow. Thrusters push along -Z and shots leave along +Z, as a ship faces +Z. */
export const SCIFI_SYSTEMS = {
  thruster: () =>
    effect([
      halo('Jet', '#7ac8ff', '#1a2bff', {
        rate: 300,
        life: [0.08, 0.2],
        size: 0.09,
        opacity: 0.8,
        glow: 8,
        dir: BACK,
        angle: 4,
        speed: [8, 13],
        add: 0.08,
      }),
      halo('Core', '#ffffff', '#7ac8ff', {
        rate: 90,
        life: [0.04, 0.09],
        size: 0.05,
        opacity: 1,
        glow: 12,
        dir: BACK,
        angle: 2,
        speed: [4, 7],
        add: 0.05,
      }),
    ]),
  afterburner: () =>
    effect([
      halo('Jet', '#ffb066', '#ff3a10', {
        rate: 380,
        life: [0.1, 0.26],
        size: 0.12,
        opacity: 0.8,
        glow: 7,
        dir: BACK,
        angle: 3,
        speed: [10, 18],
        add: 0.1,
      }),
      halo('Shock diamonds', '#ffe4c0', '#ffb066', {
        every: 0.1,
        bursts: [[0, 4]],
        life: [0.05, 0.08],
        size: 0.08,
        opacity: 1,
        glow: 12,
        dir: BACK,
        angle: 0,
        speed: [9, 12],
        add: 0.08,
      }),
    ]),
  plasmaJet: () =>
    effect([
      halo('Jet', '#e0a8ff', '#6a12ff', {
        rate: 240,
        life: [0.1, 0.22],
        size: 0.03,
        opacity: 0.9,
        glow: 12,
        dir: FORWARD,
        angle: 2,
        speed: [5, 9],
        add: 0.03,
      }),
      sparkBurst(0.5, {
        bursts: undefined,
        rate: 22,
        color: '#e0a8ff',
        end: ['#6a12ff', 0],
        dir: FORWARD,
        angle: 30,
        gravity: 0.1,
      }),
    ]),
  energyCore: () =>
    tinted(
      '#5cffe0',
      [aura('#5cffe0', '#1a8ab0', { size: 0.14, sphere: [0.1, 3] })],
      [
        motes('#ffffff', '#1a8ab0', {
          sphere: [0.35, 4],
          push: [0, 0, 0],
          speed: [0.3, 0.8],
          rate: 40,
        }),
      ],
    ),
  forceField: () =>
    tinted('#5cb4ff', [
      halo('Field', '#5cb4ff', '#1a4bdf', {
        rate: 180,
        life: [0.3, 0.6],
        size: 0.42,
        opacity: 0.1,
        box: [[4, 3, 0], 16],
        speed: [0, 0.05],
        add: 0.1,
      }),
    ]),
  electricArc: () =>
    effect([
      sparkBurst(1, {
        name: 'Arc',
        every: 0.28,
        bursts: [
          [0, 18],
          [0.14, 12],
        ],
        color: '#d4ecff',
        end: ['#3a6bff', 0],
        gravity: 0,
        dir: [1, 0, 0],
        angle: 8,
        speed: [5, 11],
        life: [0.03, 0.09],
        size: 0.012,
        glow: 22,
      }),
      flash(0.14, {
        every: 0.28,
        bursts: [[0, 1]],
        color: '#bfe4ff',
        end: ['#2a5bff', 0],
        glow: 4,
      }),
    ]),
  shortCircuit: () =>
    effect([
      sparkBurst(1, {
        every: 1.3,
        bursts: [
          [0, 30],
          [0.12, 14],
          [0.6, 22],
        ],
        color: '#ffffff',
        end: ['#4a8bff', 0],
        angle: 60,
      }),
      flash(0.2, {
        every: 1.3,
        bursts: [
          [0, 1],
          [0.6, 1],
        ],
        color: '#d4ecff',
        end: ['#2a5bff', 0],
      }),
      plume(0.2, { rate: 5, color: '#55565a', opacity: 0.2, life: [1, 2] }),
    ]),
  warpStars: () =>
    effect([
      glint('Streaks', '#d8ecff', '#d8ecff', {
        rate: 260,
        life: [0.5, 0.9],
        size: 0.022,
        glow: 10,
        box: [[30, 18, 0], 10],
        dir: FORWARD,
        angle: 1,
        speed: [60, 90],
        end: undefined,
      }),
    ]),
  spaceDust: () =>
    effect([
      glint('Dust', '#c4d4ff', '#c4d4ff', {
        rate: 40,
        life: [4, 8],
        opacity: 0.6,
        glow: 2,
        box: [[20, 20, 20], 8],
        speed: [0.05, 0.3],
      }),
    ]),
  ionStorm: () =>
    effect([
      glint('Ions', '#7affc8', '#1a4bdf', {
        rate: 260,
        life: [0.8, 1.6],
        size: 0.018,
        glow: 9,
        box: [[20, 6, 20], 10],
        dir: [1, 0.2, 0],
        angle: 30,
        speed: [2, 7],
      }),
      sparkBurst(1.2, {
        every: 0.9,
        bursts: [[0, 20]],
        color: '#d4ffec',
        end: ['#1a8aff', 0],
        gravity: 0,
        angle: 180,
        box: [[20, 6, 20], 3],
        life: [0.05, 0.15],
        speed: [6, 12],
      }),
    ]),
  holoFlicker: () =>
    tinted('#5cd8ff', [
      glint('Noise', '#5cd8ff', '#1a6bdf', {
        rate: 120,
        life: [0.1, 0.35],
        opacity: 0.8,
        glow: 6,
        box: [[1, 2, 1], 8],
        angle: 3,
        speed: [0.5, 1.5],
      }),
    ]),
  scanLineRise: () =>
    tinted('#5cffb0', [
      glint('Scan', '#5cffb0', '#1a8a6a', {
        every: 2,
        bursts: [[0, 140]],
        life: [0.8, 1.2],
        glow: 8,
        box: [[2.2, 0, 2.2], 14],
        angle: 0,
        speed: [1.6, 1.8],
      }),
    ]),
  engineFighter: () =>
    engine({
      size: 0.12,
      speed: [13, 22],
      life: [0.08, 0.2],
      rate: 340,
      color: '#7ac8ff',
      end: '#1a2bff',
    }),
  engineFrigate: () =>
    engine({
      size: 0.5,
      speed: [24, 38],
      life: [0.12, 0.3],
      rate: 420,
      color: '#ffb066',
      end: '#ff3a10',
      nozzle: [[0.9, 0.9, 0], 4],
    }),
  engineCapital: () =>
    engine({
      size: 1.6,
      speed: [50, 80],
      life: [0.2, 0.5],
      rate: 520,
      color: '#a8d0ff',
      end: '#2a4bff',
      nozzle: [[7, 7, 0], 6],
    }),
  rcsPuff: () =>
    effect(
      looped(1.4, [
        cloud('Cold gas', '#f0f4f8', '#ffffff', {
          bursts: [
            [0, 14],
            [0.18, 10],
            [0.9, 14],
          ],
          size: 0.05,
          opacity: 0.5,
          dir: FORWARD,
          angle: 9,
          speed: [3, 7],
          life: [0.08, 0.22],
          cover: 0.03,
        }),
      ]),
    ),
  ionDrive: () =>
    tinted('#5cd8ff', [
      halo('Stream', '#5cd8ff', '#1a4bdf', {
        rate: 200,
        size: 0.05,
        opacity: 0.25,
        glow: 5,
        dir: BACK,
        angle: 0.8,
        speed: [18, 22],
        life: [0.5, 0.7],
        add: 0.05,
      }),
      halo('Nozzle', '#5cd8ff', '#1a4bdf', {
        rate: 26,
        size: 0.2,
        opacity: 0.3,
        life: [0.12, 0.2],
        add: 0.1,
      }),
    ]),
  hoverPad: () =>
    tinted(
      '#7ac8ff',
      [
        halo('Wash', '#7ac8ff', '#1a4bdf', {
          rate: 120,
          size: 0.06,
          opacity: 0.35,
          glow: 3,
          dir: DOWN,
          angle: 8,
          speed: [2, 3.4],
          life: [0.15, 0.3],
          add: 0.05,
        }),
      ],
      [],
      [
        cloud('Dust', '#a89f8f', '#c9c2b4', {
          rate: 18,
          size: 0.16,
          opacity: 0.18,
          dir: DOWN,
          angle: 62,
          speed: [1, 2.8],
          life: [0.4, 0.9],
          cover: 0.1,
        }),
      ],
    ),
  warpJump: () =>
    tinted(
      '#7ac8ff',
      playedOnce(2.2, [
        halo('Charge', '#7ac8ff', '#1a4bdf', {
          rate: 90,
          ramp: [
            [0, 0.1],
            [0.72, 1],
            [0.73, 0],
            [1, 0],
          ],
          sphere: [3, 6],
          size: 0.1,
          opacity: 0.3,
          life: [0.2, 0.4],
          speed: [0, 0.2],
          add: 0.05,
        }),
      ]),
      playedOnce(2.2, [
        flash(5, { bursts: [[1.6, 4]], color: '#ffffff', end: ['#1a4bdf', 0], life: [0.08, 0.2] }),
        glint('Streaks', '#ffffff', '#1a4bdf', {
          bursts: [[1.6, 260]],
          box: [[6, 6, 0], 5],
          dir: FORWARD,
          angle: 1,
          speed: [90, 220],
          life: [0.12, 0.3],
          size: 0.04,
          glow: 14,
          add: 0.04,
        }),
      ]),
    ),
  warpArrival: () =>
    tinted(
      '#7ac8ff',
      playedOnce(1.8, [
        halo('Shell', '#7ac8ff', '#1a4bdf', {
          bursts: [[0, 260]],
          size: 0.22,
          opacity: 0.5,
          glow: 5,
          speed: [22, 24],
          life: [0.35, 0.5],
          add: 0.15,
        }),
      ]),
      playedOnce(1.8, [
        flash(6, { color: '#ffffff', end: ['#1a4bdf', 0], life: [0.1, 0.24], bursts: [[0, 4]] }),
        glint('Hanging sparks', '#ffffff', '#1a4bdf', {
          bursts: [[0.02, 120]],
          sphere: [5, 5],
          speed: [0.2, 1.2],
          life: [0.6, 1.6],
        }),
      ]),
    ),
  laserCharge: () =>
    tintedHues(RED_LASER, charge(RED_LASER, { seconds: 1.1, reach: 0.12, size: 0.05 })),
  laserBurn: () =>
    tinted(
      '#ff3a3a',
      [
        halo('Hot spot', '#ff3a3a', '#a00a1a', {
          rate: 50,
          size: 0.07,
          opacity: 0.8,
          glow: 8,
          life: [0.06, 0.14],
          add: 0.02,
        }),
      ],
      [],
      [
        sparkBurst(0.6, {
          bursts: undefined,
          rate: 90,
          angle: 55,
          speed: [1, 4],
          life: [0.2, 0.6],
          size: 0.007,
          name: 'Molten',
        }),
        plume(0.15, { rate: 10, color: '#55565a', opacity: 0.22, life: [0.8, 1.6] }),
      ],
    ),
  shieldHit: () =>
    tinted(
      '#5cb4ff',
      playedOnce(0.8, [
        halo('Ripple', '#5cb4ff', '#1a4bdf', {
          bursts: [[0, 110]],
          size: 0.05,
          opacity: 0.8,
          glow: 5,
          angle: 88,
          speed: [3.4, 3.7],
          life: [0.26, 0.34],
          add: 0.04,
        }),
      ]),
      playedOnce(0.8, [
        flash(0.5, { color: '#ffffff', end: ['#1a4bdf', 0], life: [0.05, 0.1] }),
        glint('Sparks', '#ffffff', '#1a4bdf', {
          bursts: [[0, 30]],
          angle: 88,
          speed: [1.5, 5],
          life: [0.12, 0.3],
          glow: 16,
        }),
      ]),
    ),
  shieldCollapse: () =>
    tinted(
      '#5cb4ff',
      playedOnce(2.2, [
        halo('Flicker', '#5cb4ff', '#1a4bdf', {
          bursts: [
            [0, 60],
            [0.22, 40],
            [0.5, 60],
            [0.66, 30],
          ],
          sphere: [1.4, 8],
          size: 0.1,
          opacity: 0.35,
          life: [0.06, 0.14],
          add: 0.05,
        }),
      ]),
      playedOnce(2.2, [
        flash(1.6, { bursts: [[0.9, 3]], color: '#ffffff', end: ['#1a4bdf', 0] }),
        glint('Fragments', '#ffffff', '#1a4bdf', {
          bursts: [[0.9, 120]],
          sphere: [1.4, 6],
          speed: [1.5, 6],
          gravity: 0.2,
          life: [0.4, 1.1],
        }),
      ]),
    ),
  empPulse: () =>
    effect(
      playedOnce(2.4, [
        ...nova(LIGHTNING, { radius: 5, seconds: 0.3, shell: 320, sparks: 60 }),
        glint('Lingering arcs', '#ffffff', '#3a6bff', {
          bursts: [
            [0.2, 26],
            [0.45, 24],
            [0.7, 20],
            [1, 14],
            [1.4, 10],
          ],
          sphere: [3, 6],
          life: [0.03, 0.09],
          size: 0.012,
          speed: [2, 6],
          glow: 22,
        }),
      ]),
    ),
  reactorCore: () =>
    tinted(
      '#5cffe0',
      [
        aura('#5cffe0', '#1a8ab0', {
          every: 2,
          rate: 30,
          sphere: [0.25, 3],
          size: 0.42,
          opacity: 0.28,
          glow: 3,
          life: [0.5, 0.9],
          add: 0.25,
        }),
        beam('#5cffe0', '#1a8ab0', {
          rate: 90,
          size: 0.06,
          opacity: 0.4,
          angle: 1.5,
          speed: [2, 3.6],
          life: [0.5, 0.8],
        }),
      ],
      [
        motes('#ffffff', '#1a8ab0', {
          rate: 44,
          sphere: [0.7, 4],
          speed: [0.1, 0.4],
          push: [0, 0.5, 0],
        }),
      ],
    ),
  reactorMeltdown: () =>
    tinted(
      '#a8ff5a',
      [
        halo('Flare', '#a8ff5a', '#2a8a1a', {
          rate: 180,
          sphere: [0.5, 4],
          size: 0.22,
          opacity: 0.4,
          glow: 5,
          angle: 12,
          speed: [1.5, 4],
          push: [0, 1.4, 0],
          life: [0.35, 0.7],
          add: 0.2,
        }),
      ],
      [
        glint('Arcs', '#ffffff', '#2a8a1a', {
          every: 0.5,
          bursts: [
            [0, 22],
            [0.2, 14],
            [0.34, 18],
          ],
          sphere: [1.2, 4],
          life: [0.03, 0.09],
          size: 0.012,
          speed: [3, 9],
          glow: 22,
        }),
      ],
      [
        plume(1.2, {
          rate: 12,
          color: '#2a2b2a',
          opacity: 0.35,
          end: ['#5a5c5a', 0],
          speed: [0.6, 1.4],
          life: [2, 3.4],
        }),
        sparkBurst(1.4, {
          every: 1.1,
          bursts: [
            [0, 30],
            [0.6, 20],
          ],
          angle: 65,
        }),
      ],
    ),
  cryoVent: () =>
    effect([
      cloud('Jet', '#f4fbff', '#ffffff', {
        rate: 70,
        size: 0.04,
        opacity: 0.45,
        dir: FORWARD,
        angle: 9,
        speed: [3, 6],
        life: [0.12, 0.3],
        cover: 0.03,
      }),
      cloud('Sinking fog', '#dff4ff', '#ffffff', {
        rate: 30,
        size: 0.2,
        opacity: 0.24,
        dir: FORWARD,
        angle: 22,
        speed: [0.5, 1.6],
        gravity: 0.05,
        life: [1.5, 3],
        cover: 0.2,
      }),
      glint('Ice', '#ffffff', '#9ce4ff', {
        rate: 24,
        dir: FORWARD,
        angle: 20,
        speed: [1, 3],
        gravity: 0.1,
        size: 0.005,
        glow: 8,
        life: [0.4, 0.9],
      }),
    ]),
  hologramGlitch: () =>
    tinted(
      '#5cd8ff',
      looped(1.3, [
        glint('Glitch', '#5cd8ff', '#1a6bdf', {
          bursts: [
            [0, 40],
            [0.06, 30],
            [0.5, 50],
            [0.54, 20],
            [0.95, 34],
          ],
          box: [[1, 2, 0.1], 8],
          dir: [1, 0, 0],
          angle: 2,
          speed: [0.5, 3],
          life: [0.03, 0.09],
          glow: 8,
          size: 0.014,
        }),
        halo('Sheen', '#5cd8ff', '#1a6bdf', {
          rate: 40,
          box: [[0.8, 1.9, 0.1], 4],
          size: 0.08,
          opacity: 0.08,
          life: [0.1, 0.3],
          add: 0.05,
        }),
      ]),
    ),
  teleporterPad: () =>
    tinted(
      SKY.main,
      [
        ground(SKY.main, SKY.deep, {
          box: [[1.6, 0, 1.6], 6],
          rate: 40,
          size: 0.32,
          opacity: 0.12,
          speed: [0.02, 0.1],
        }),
        beam(SKY.main, SKY.deep, {
          rate: 100,
          box: [[1.2, 0, 1.2], 5],
          size: 0.05,
          opacity: 0.28,
          speed: [1.4, 2.6],
          life: [0.8, 1.2],
        }),
      ],
      [
        motes('#ffffff', SKY.deep, {
          sphere: undefined,
          box: [[1.3, 0, 1.3], 3],
          rate: 40,
          angle: 5,
          speed: [1, 2.2],
          push: [0, 0, 0],
          life: [0.7, 1.2],
        }),
      ],
    ),
  beamDown: () =>
    tinted(
      SKY.main,
      playedOnce(2.2, [
        halo('Sheen', SKY.main, SKY.deep, {
          rate: 60,
          ramp: [
            [0, 0],
            [0.3, 1],
            [0.7, 1],
            [1, 0],
          ],
          box: [[0.4, 1.7, 0.4], 4],
          size: 0.3,
          opacity: 0.09,
          life: [0.2, 0.4],
          add: 0.1,
        }),
      ]),
      playedOnce(2.2, [
        glint('Shimmer', '#ffffff', SKY.deep, {
          rate: 300,
          ramp: [
            [0, 0.1],
            [0.3, 1],
            [0.7, 1],
            [1, 0],
          ],
          box: [[0.7, 1.9, 0.7], 10],
          size: 0.008,
          speed: [0.4, 1.2],
          life: [0.1, 0.3],
          glow: 12,
        }),
      ]),
    ),
  alienGoo: () =>
    tinted(ALIEN.main, [
      bits('Drips', ALIEN.main, {
        rate: 9,
        box: [[0.5, 0, 0.5], 3],
        dir: DOWN,
        angle: 4,
        speed: [0, 0.15],
        size: 0.024,
        glow: 1.6,
        life: [0.5, 1],
      }),
      glint('Bubbles', ALIEN.main, ALIEN.deep, {
        rate: 26,
        box: [[0.5, 0, 0.5], 3],
        size: 0.018,
        opacity: 0.8,
        glow: 2.2,
        angle: 20,
        speed: [0.02, 0.1],
        life: [0.3, 0.7],
        add: 0.02,
      }),
      cloud('Fumes', ALIEN.main, ALIEN.deep, {
        rate: 6,
        box: [[0.5, 0, 0.5], 2],
        size: 0.14,
        opacity: 0.1,
        angle: 20,
        speed: [0.08, 0.25],
        push: [0, 0.1, 0],
        life: [1.2, 2.2],
        cover: 0.1,
      }),
    ]),
  acidSpit: () =>
    tintedHues(ALIEN, [
      ...bolt(ALIEN, { speed: 11, flight: 0.9, size: 0.06, tail: 50, gravity: 0.6 }).filter(
        one => one.name !== 'Shed',
      ),
      bits('Spatter', ALIEN.main, {
        once: 0.95,
        bursts: [[0, 40]],
        size: 0.01,
        glow: 1.6,
        dir: FORWARD,
        angle: 8,
        speed: [4, 10.5],
        gravity: 0.7,
        life: [0.4, 0.9],
      }),
    ]),
  nanobotSwarm: () =>
    tinted(
      '#5cffe0',
      [
        glint('Glints', '#5cffe0', '#1a8ab0', {
          rate: 90,
          box: [[2, 2, 2], 4],
          size: 0.006,
          speed: [0.3, 1.2],
          life: [0.2, 0.6],
          glow: 12,
        }),
      ],
      [],
      [
        bits('Bots', '#14161a', {
          rate: 320,
          box: [[2, 2, 2], 6],
          angle: 180,
          speed: [0.3, 1.4],
          gravity: 0,
          size: 0.008,
          life: [1, 2],
          end: ['#14161a', 0],
        }),
      ],
    ),
  spaceDebris: () =>
    effect([
      bits('Hull chunks', '#3a3c40', {
        rate: 3,
        box: [[12, 12, 12], 5],
        angle: 180,
        speed: [0.1, 0.5],
        gravity: 0,
        size: 0.14,
        life: [6, 10],
        end: ['#3a3c40', 0],
        cover: 0.05,
      }),
      bits('Scrap', '#6a6c70', {
        rate: 14,
        box: [[12, 12, 12], 4],
        angle: 180,
        speed: [0.1, 0.7],
        gravity: 0,
        size: 0.025,
        life: [4, 8],
        end: ['#6a6c70', 0],
      }),
      glint('Sparks', '#ffd27a', '#ff4d00', {
        every: 2.4,
        bursts: [
          [0, 16],
          [1.1, 10],
        ],
        box: [[10, 10, 10], 3],
        speed: [0.6, 3],
        life: [0.3, 0.9],
      }),
    ]),
  hullBreach: () =>
    effect([
      cloud('Venting air', '#e4ecf4', '#ffffff', {
        rate: 110,
        size: 0.12,
        opacity: 0.3,
        dir: FORWARD,
        angle: 18,
        speed: [6, 13],
        life: [0.4, 1],
        cover: 0.08,
      }),
      bits('Scrap', '#5a5c60', {
        every: 1.1,
        bursts: [
          [0, 10],
          [0.6, 6],
        ],
        dir: FORWARD,
        angle: 16,
        speed: [5, 12],
        gravity: 0,
        size: 0.018,
        life: [0.8, 1.6],
        end: ['#5a5c60', 0],
      }),
      glint('Ice crystals', '#ffffff', '#9ce4ff', {
        rate: 50,
        dir: FORWARD,
        angle: 26,
        speed: [3, 9],
        life: [0.4, 1.1],
        size: 0.006,
        glow: 6,
      }),
    ]),
  robotDamaged: () =>
    effect([
      sparkBurst(0.7, {
        every: 1.7,
        bursts: [
          [0, 22],
          [0.1, 12],
          [0.9, 16],
        ],
        color: '#ffffff',
        end: ['#ffb040', 0],
        angle: 70,
      }),
      flash(0.15, {
        every: 1.7,
        bursts: [
          [0, 1],
          [0.9, 1],
        ],
        color: '#d4ecff',
        end: ['#2a5bff', 0],
      }),
      plume(0.3, {
        rate: 9,
        color: '#2a2a2c',
        opacity: 0.32,
        end: ['#5a5a5c', 0],
        life: [1.4, 2.6],
      }),
    ]),
  dataStream: () =>
    tinted(
      '#5cffb0',
      [
        halo('Columns', '#5cffb0', '#0a6a4a', {
          rate: 150,
          box: [[1.4, 0, 1.4], 8],
          size: 0.012,
          opacity: 0.8,
          glow: 8,
          angle: 0,
          speed: [1.6, 2.6],
          life: [0.8, 1.2],
          add: 0.02,
        }),
      ],
      [
        glint('Bright bits', '#ffffff', '#0a6a4a', {
          rate: 30,
          box: [[1.4, 0, 1.4], 4],
          angle: 0,
          speed: [2.6, 3.2],
          life: [0.5, 0.9],
          glow: 14,
        }),
      ],
    ),
  tractorBeam: () =>
    tinted(
      '#8affc8',
      [
        halo('Light', '#8affc8', '#1a8a6a', {
          rate: 90,
          box: [[1.2, 0, 1.2], 6],
          size: 0.26,
          opacity: 0.06,
          glow: 2,
          angle: 0,
          speed: [1.4, 2],
          life: [1.6, 2.4],
          add: 0.1,
        }),
      ],
      [
        glint('Rising', '#ffffff', '#1a8a6a', {
          rate: 40,
          box: [[1.2, 0, 1.2], 4],
          angle: 2,
          speed: [1, 1.8],
          life: [1.6, 2.6],
        }),
      ],
    ),
  landingThrusters: () =>
    effect([
      halo('Jet', '#ffb066', '#ff3a10', {
        rate: 360,
        size: 0.16,
        opacity: 0.75,
        glow: 7,
        dir: DOWN,
        angle: 5,
        speed: [12, 20],
        life: [0.06, 0.14],
        add: 0.1,
      }),
      cloud('Blown dust', '#a89f8f', '#c9c2b4', {
        rate: 46,
        size: 0.6,
        opacity: 0.28,
        dir: DOWN,
        angle: 70,
        speed: [4, 9],
        push: [0, 3, 0],
        life: [0.8, 1.6],
        cover: 0.4,
      }),
    ]),
  cloakShimmer: () =>
    tinted(
      '#c4f0ff',
      playedOnce(1.8, [
        halo('Sheen', '#c4f0ff', '#5c9aff', {
          rate: 50,
          ramp: [
            [0, 1],
            [1, 0],
          ],
          box: [[0.5, 1.7, 0.5], 5],
          size: 0.26,
          opacity: 0.06,
          life: [0.1, 0.3],
          add: 0.05,
        }),
      ]),
      playedOnce(1.8, [
        glint('Scan glints', '#ffffff', '#5c9aff', {
          bursts: [
            [0, 40],
            [0.4, 30],
            [0.8, 20],
            [1.2, 10],
          ],
          box: [[0.6, 1.8, 0.6], 6],
          size: 0.008,
          speed: [0.4, 1.2],
          life: [0.08, 0.3],
          glow: 12,
        }),
      ]),
    ),
}

const MOLTEN: Hues = { hot: '#fff0c0', main: '#ff9a30', deep: '#c42a00' }

/** Workshops, machines and vehicles of today. */
export const INDUSTRY_SYSTEMS = {
  welding: () =>
    effect([
      halo('Arc', '#d8ecff', '#7ac8ff', {
        every: 0.2,
        rate: 40,
        ramp: [
          [0, 1],
          [0.5, 0.2],
          [1, 1],
        ],
        life: [0.03, 0.06],
        size: 0.04,
        opacity: 1,
        glow: 26,
        angle: 0,
        speed: [0, 0],
        add: 0.03,
      }),
      sparkBurst(0.9, {
        bursts: undefined,
        rate: 90,
        angle: 80,
        speed: [1, 4],
        life: [0.3, 0.9],
        size: 0.009,
      }),
      plume(0.2, { rate: 8, color: '#b0b2b4', opacity: 0.15, life: [1, 2] }),
    ]),
  grinder: () =>
    effect([
      sparkBurst(1, {
        bursts: undefined,
        rate: 300,
        dir: [1, 0.15, 0],
        angle: 13,
        speed: [5, 11],
        life: [0.25, 0.75],
        size: 0.008,
      }),
    ]),
  forge: () =>
    effect([
      sparkBurst(0.8, { every: 1.1, bursts: [[0, 44]], angle: 90 }),
      flash(0.18, { every: 1.1, bursts: [[0, 1]] }),
      embers(0.5, { rate: 8, push: [0, 0.5, 0] }),
    ]),
  electricSparks: () =>
    effect([
      sparkBurst(0.7, {
        every: 2.4,
        bursts: [
          [0, 26],
          [0.1, 16],
          [1.2, 18],
        ],
        color: '#ffffff',
        end: ['#ffb040', 0],
        dir: DOWN,
        angle: 50,
        speed: [0.6, 3],
      }),
    ]),
  sawdust: () =>
    effect([
      cloud('Dust', '#d6b98a', '#e0caa4', {
        rate: 140,
        life: [0.6, 1.4],
        size: 0.008,
        opacity: 1,
        dir: [0.4, 0.5, 1],
        angle: 22,
        speed: [1.2, 4],
        gravity: 0.5,
        cover: 0.01,
      }),
      puff(0.6, {
        bursts: undefined,
        rate: 10,
        color: '#e0caa4',
        opacity: 0.16,
        life: [0.6, 1.4],
        end: ['#efe2c8', 0],
      }),
    ]),
  concreteDust: () =>
    effect([
      plume(1.2, {
        rate: 14,
        color: '#b9b6ae',
        opacity: 0.4,
        end: ['#dad7cf', 0],
        push: [0.08, 0.08, 0],
        angle: 60,
        speed: [0.3, 0.9],
      }),
    ]),
  collapseDust: () =>
    effect([
      puff(7, {
        once: 6,
        bursts: [
          [0, 40],
          [0.4, 30],
        ],
        opacity: 0.6,
        angle: 88,
        speed: [1.4, 5],
        life: [3, 7],
        color: '#8a8378',
        end: ['#bab4a8', 0],
      }),
      bits('Rubble', '#3a3630', {
        once: 6,
        bursts: [[0, 44]],
        life: [0.6, 1.5],
        size: 0.05,
        angle: 70,
        speed: [1.4, 6],
        end: undefined,
        cover: 0.05,
      }),
    ]),
  rockFall: () =>
    effect([
      bits('Rocks', '#4a463e', {
        once: 3,
        rate: 24,
        life: [1, 2],
        size: 0.05,
        box: [[2, 0, 2], 3],
        dir: [0, -1, 0.2],
        angle: 14,
        speed: [0.2, 1],
        end: undefined,
        cover: 0.05,
      }),
      puff(1.3, {
        once: 3,
        bursts: undefined,
        rate: 10,
        color: '#8a8378',
        opacity: 0.3,
        dir: DOWN,
        end: ['#b4ae9f', 0],
      }),
    ]),
  jetWash: () =>
    effect([
      puff(1.8, {
        bursts: undefined,
        rate: 30,
        box: [[3, 0, 3], 4],
        angle: 88,
        speed: [2, 5],
        life: [0.8, 1.6],
        color: '#b8ae9a',
        opacity: 0.25,
        end: ['#d4ccba', 0],
      }),
    ]),
  rocketLaunch: () =>
    effect([
      flames(2.5, {
        name: 'Exhaust',
        rate: 700,
        sphere: [0.25, 3],
        dir: DOWN,
        angle: 6,
        speed: [16, 24],
        life: [0.15, 0.32],
        push: [0, 0, 0],
        color: '#ffe0a0',
        glow: 12,
      }),
      plume(6, {
        name: 'Launch cloud',
        rate: 40,
        sphere: undefined,
        dir: DOWN,
        angle: 80,
        speed: [6, 14],
        life: [3, 7],
        color: '#d4d2cc',
        opacity: 0.55,
        end: ['#f2f0ec', 0],
        push: [0, 0.8, 0],
      }),
    ]),
  footDust: () =>
    effect([
      puff(0.7, {
        once: 1,
        bursts: [[0, 10]],
        angle: 70,
        speed: [0.2, 0.7],
        life: [0.4, 0.9],
        opacity: 0.32,
      }),
    ]),
  landingDust: () =>
    effect([
      puff(1.4, {
        once: 1.2,
        bursts: [[0, 22]],
        angle: 88,
        speed: [0.6, 2.2],
        life: [0.4, 1],
        opacity: 0.36,
      }),
    ]),
  rallyDust: () =>
    effect([
      plume(1.2, {
        rate: 30,
        sphere: [0.25, 2],
        dir: [0, 0.4, -1],
        angle: 22,
        speed: [1.2, 3.2],
        life: [1.6, 3.2],
        color: '#b09a78',
        opacity: 0.4,
        end: ['#d4c6ac', 0],
        push: [0, 0.08, 0],
      }),
    ]),
  steamValve: () =>
    effect(
      [
        cloud('Jet', '#f4f6f8', '#ffffff', {
          every: 3,
          rate: 90,
          linkRate: 'Rate',
          ramp: [
            [0, 1],
            [0.55, 1],
            [0.65, 0.1],
            [0.9, 0.1],
            [1, 1],
          ],
          size: 0.05,
          opacity: 0.45,
          dir: FORWARD,
          angle: 7,
          speed: [5, 9],
          life: [0.25, 0.6],
          cover: 0.03,
        }),
        cloud('Cloud', '#e4e8ec', '#ffffff', {
          every: 3,
          rate: 16,
          ramp: [
            [0, 1],
            [0.55, 1],
            [0.65, 0.1],
            [0.9, 0.1],
            [1, 1],
          ],
          size: 0.22,
          opacity: 0.2,
          dir: FORWARD,
          angle: 22,
          speed: [1, 3],
          push: [0, 0.5, 0],
          life: [1, 2],
        }),
      ],
      rateParameter(90),
    ),
  drillMetal: () =>
    effect([
      bits('Swarf', '#b4b6ba', {
        rate: 70,
        size: 0.005,
        angle: 60,
        speed: [0.6, 2.2],
        life: [0.3, 0.7],
        glow: 1.2,
      }),
      sparkBurst(0.4, {
        bursts: undefined,
        rate: 40,
        angle: 60,
        speed: [1, 3],
        life: [0.1, 0.3],
        size: 0.005,
      }),
      cloud('Oil mist', '#c4c6c8', '#e0e2e4', {
        rate: 6,
        size: 0.06,
        opacity: 0.14,
        angle: 40,
        speed: [0.1, 0.4],
        push: [0, 0.2, 0],
        life: [0.6, 1.2],
        cover: 0.03,
      }),
    ]),
  drillRock: () =>
    effect([
      cloud('Dust', '#a8a59e', '#c9c6bf', {
        rate: 26,
        size: 0.14,
        opacity: 0.3,
        angle: 55,
        speed: [0.3, 1.1],
        life: [0.8, 1.6],
        cover: 0.08,
      }),
      bits('Chips', '#6a6860', {
        rate: 44,
        size: 0.007,
        angle: 50,
        speed: [1, 3],
        life: [0.3, 0.7],
      }),
    ]),
  jackhammer: () =>
    effect(
      looped(0.09, [
        bits('Chips', '#6a6860', {
          bursts: [[0, 5]],
          size: 0.012,
          angle: 55,
          speed: [1, 3.4],
          life: [0.25, 0.6],
        }),
        cloud('Dust', '#a8a59e', '#c9c6bf', {
          bursts: [[0, 2]],
          size: 0.14,
          opacity: 0.24,
          angle: 80,
          speed: [0.4, 1.3],
          life: [0.6, 1.3],
          cover: 0.08,
        }),
      ]),
    ),
  sandblasting: () =>
    effect([
      bits('Grit', '#c9b898', {
        rate: 900,
        size: 0.003,
        dir: FORWARD,
        angle: 5,
        speed: [11, 16],
        gravity: 0.2,
        life: [0.1, 0.25],
        cover: 0.01,
      }),
      cloud('Cloud', '#b4a68a', '#d4c6ac', {
        rate: 40,
        size: 0.24,
        opacity: 0.24,
        dir: FORWARD,
        angle: 28,
        speed: [1, 4],
        push: [0, 0.2, 0],
        life: [0.8, 1.6],
      }),
    ]),
  conveyorDust: () =>
    effect([
      cloud('Falling dust', '#8a8378', '#b4ae9f', {
        rate: 26,
        box: [[2.4, 0, 0.6], 5],
        size: 0.1,
        opacity: 0.16,
        dir: DOWN,
        angle: 22,
        speed: [0.1, 0.4],
        gravity: 0.015,
        life: [1.2, 2.4],
        cover: 0.05,
      }),
      bits('Crumbs', '#5a554c', {
        rate: 12,
        box: [[2.4, 0, 0.6], 3],
        dir: DOWN,
        angle: 10,
        speed: [0, 0.2],
        size: 0.006,
        life: [0.5, 0.9],
      }),
    ]),
  chainsawChips: () =>
    effect([
      bits('Chips', '#c9a878', {
        rate: 240,
        size: 0.006,
        dir: [0, 0.3, 1],
        angle: 13,
        speed: [3, 8],
        gravity: 0.7,
        life: [0.3, 0.8],
      }),
      cloud('Dust', '#d6b98a', '#efe2c8', {
        rate: 18,
        size: 0.1,
        opacity: 0.2,
        dir: [0, 0.3, 1],
        angle: 22,
        speed: [0.8, 2.4],
        life: [0.5, 1.1],
        cover: 0.06,
      }),
      cloud('Exhaust', '#8a9098', '#b4b8bc', {
        rate: 5,
        size: 0.05,
        opacity: 0.1,
        dir: BACK,
        angle: 20,
        speed: [0.2, 0.6],
        push: [0, 0.2, 0],
        life: [0.6, 1.2],
        cover: 0.03,
      }),
    ]),
  helicopterDownwash: () =>
    effect([
      cloud('Blown dust', '#b4a68a', '#d4c6ac', {
        rate: 70,
        box: [[8, 0, 8], 8],
        size: 0.8,
        opacity: 0.2,
        angle: 88,
        speed: [4, 10],
        gravity: 0.5,
        life: [0.8, 1.6],
        cover: 0.4,
      }),
      bits('Grit', '#6a5a44', {
        rate: 50,
        box: [[8, 0, 8], 4],
        angle: 86,
        speed: [5, 12],
        size: 0.008,
        gravity: 0.5,
        life: [0.3, 0.7],
      }),
    ]),
  propellerWash: () =>
    effect([
      glint('Air', '#f4f8fc', '#c4d0dc', {
        rate: 180,
        box: [[1.6, 1.6, 0], 6],
        size: 0.008,
        opacity: 0.3,
        glow: 1.6,
        dir: BACK,
        angle: 3,
        speed: [14, 20],
        life: [0.15, 0.3],
      }),
      cloud('Dust', '#b4a68a', '#d4c6ac', {
        rate: 10,
        box: [[1.4, 1.4, 0], 3],
        size: 0.14,
        opacity: 0.07,
        dir: BACK,
        angle: 8,
        speed: [6, 11],
        life: [0.3, 0.6],
        cover: 0.08,
      }),
    ]),
  tankTracks: () =>
    effect([
      bits('Clods', '#3a2c1e', {
        rate: 34,
        box: [[0.6, 0, 0.2], 2],
        size: 0.022,
        dir: [0, 0.8, -1],
        angle: 22,
        speed: [1.5, 4.5],
        life: [0.4, 0.9],
      }),
      cloud('Dust', '#8a7a60', '#b4a68a', {
        rate: 22,
        box: [[0.6, 0, 0.3], 2],
        size: 0.45,
        opacity: 0.26,
        dir: [0, 0.5, -1],
        angle: 25,
        speed: [0.8, 2],
        push: [0, 0.2, 0],
        life: [1.4, 2.8],
        cover: 0.3,
      }),
    ]),
  tyreSkid: () =>
    effect(
      playedOnce(1, [
        cloud('Smoke', '#c4c4c2', '#e4e4e2', {
          rate: 40,
          ramp: [
            [0, 1],
            [0.6, 1],
            [1, 0],
          ],
          size: 0.2,
          opacity: 0.28,
          dir: [0, 0.3, -1],
          angle: 24,
          speed: [0.5, 1.6],
          life: [0.7, 1.5],
        }),
        bits('Rubber', '#141414', {
          rate: 36,
          ramp: [
            [0, 1],
            [0.6, 1],
            [1, 0],
          ],
          size: 0.006,
          dir: [0, 0.4, -1],
          angle: 26,
          speed: [1.5, 4],
          life: [0.2, 0.5],
        }),
      ]),
    ),
  burnout: () =>
    effect(
      [
        plume(1.5, {
          rate: 44,
          linkRate: 'Rate',
          sphere: [0.2, 3],
          dir: [0, 0.5, -1],
          angle: 28,
          speed: [1, 3.2],
          life: [2.4, 4.4],
          color: '#e8e8e6',
          opacity: 0.42,
          end: ['#f6f6f4', 0],
          push: [0.1, 0.2, 0],
        }),
        bits('Rubber', '#141414', {
          rate: 40,
          size: 0.007,
          dir: [0, 0.4, -1],
          angle: 28,
          speed: [2, 5.5],
          life: [0.25, 0.6],
        }),
      ],
      rateParameter(44),
    ),
  driftDust: () =>
    effect([
      cloud('Dust', '#b09a78', '#d4c6ac', {
        rate: 46,
        size: 0.55,
        opacity: 0.3,
        dir: [1, 0.3, -0.4],
        angle: 26,
        speed: [1.2, 3.6],
        push: [0, 0.1, 0],
        life: [1.6, 3],
        cover: 0.3,
      }),
      bits('Gravel', '#5a4a38', {
        rate: 40,
        size: 0.01,
        dir: [1, 0.5, -0.4],
        angle: 24,
        speed: [2, 5.5],
        life: [0.3, 0.7],
      }),
    ]),
  vehicleLanding: () =>
    effect(
      playedOnce(2, [
        puff(3.2, {
          bursts: [[0, 40]],
          angle: 88,
          speed: [1.2, 4.6],
          life: [0.8, 1.8],
          opacity: 0.4,
          color: '#a89f8f',
          end: ['#c9c2b4', 0],
        }),
        bits('Clods', '#3a2c1e', {
          bursts: [[0, 44]],
          size: 0.03,
          angle: 60,
          speed: [1.8, 6],
          life: [0.4, 1],
        }),
        sparkBurst(0.8, {
          bursts: [[0, 34]],
          dir: BACK,
          angle: 40,
          speed: [2, 7],
          life: [0.2, 0.6],
        }),
      ]),
    ),
  hydraulicSpray: () =>
    effect([
      cloud('Oil mist', '#c8a860', '#e0cc90', {
        every: 0.8,
        rate: 110,
        ramp: [
          [0, 1],
          [0.5, 0.4],
          [1, 1],
        ],
        size: 0.018,
        opacity: 0.55,
        dir: FORWARD,
        angle: 6,
        speed: [5, 11],
        gravity: 0.25,
        life: [0.2, 0.5],
        cover: 0.01,
      }),
      bits('Drops', '#8a6a2a', {
        rate: 26,
        size: 0.006,
        dir: FORWARD,
        angle: 12,
        speed: [2, 6],
        life: [0.3, 0.7],
      }),
    ]),
  cuttingTorch: () =>
    effect([
      halo('Flame', '#7ac8ff', '#1a4bff', {
        rate: 200,
        size: 0.012,
        opacity: 0.9,
        glow: 14,
        dir: FORWARD,
        angle: 3,
        speed: [2, 3],
        life: [0.03, 0.07],
        add: 0.01,
      }),
      sparkBurst(0.8, {
        bursts: undefined,
        rate: 150,
        name: 'Molten',
        dir: FORWARD,
        angle: 28,
        speed: [1.4, 5],
        life: [0.3, 0.9],
        size: 0.007,
      }),
      halo('Hot glow', MOLTEN.main, MOLTEN.deep, {
        rate: 16,
        size: 0.06,
        opacity: 0.5,
        glow: 6,
        life: [0.1, 0.2],
        add: 0.03,
      }),
    ]),
  grainChute: () =>
    effect([
      bits('Grain', '#d8bc6a', {
        rate: 320,
        size: 0.005,
        dir: DOWN,
        angle: 5,
        speed: [0.6, 1.2],
        life: [0.6, 0.9],
        end: ['#d8bc6a', 1],
        cover: 0.01,
      }),
      cloud('Chaff', '#d6c28e', '#e8dcb8', {
        rate: 18,
        size: 0.2,
        opacity: 0.14,
        dir: DOWN,
        angle: 30,
        speed: [0.3, 0.8],
        gravity: 0.015,
        life: [1.4, 2.6],
      }),
    ]),
  blastFurnace: () =>
    effect([
      flames(1.6, { rate: 260, sphere: [0.25, 4], life: [0.4, 0.8] }),
      flameCore(1.6, { rate: 90, sphere: [0.15, 2] }),
      sparkBurst(1.2, {
        bursts: undefined,
        rate: 90,
        angle: 28,
        speed: [2.5, 7],
        life: [0.6, 1.4],
        gravity: 0.7,
      }),
      plume(1.1, {
        rate: 10,
        color: '#2a2826',
        opacity: 0.32,
        end: ['#6a6660', 0],
        speed: [0.8, 1.6],
        life: [2.4, 4],
      }),
    ]),
  backfire: () =>
    effect(
      looped(1.6, [
        halo('Flame', FIRE.main, FIRE.deep, {
          bursts: [
            [0, 20],
            [0.14, 14],
            [0.7, 18],
          ],
          size: 0.05,
          opacity: 0.85,
          glow: 8,
          dir: BACK,
          angle: 12,
          speed: [3, 9],
          life: [0.03, 0.08],
          add: 0.04,
        }),
        glint('Sparks', FIRE.hot, FIRE.deep, {
          bursts: [
            [0, 10],
            [0.7, 8],
          ],
          dir: BACK,
          angle: 22,
          speed: [3, 8],
          gravity: 0.6,
          life: [0.12, 0.35],
          size: 0.006,
        }),
        cloud('Smoke', '#55565a', '#8a8a8c', {
          bursts: [
            [0.02, 5],
            [0.72, 4],
          ],
          size: 0.09,
          opacity: 0.24,
          dir: BACK,
          angle: 22,
          speed: [0.5, 1.4],
          push: [0, 0.3, 0],
          life: [0.4, 0.8],
          cover: 0.05,
        }),
      ]),
    ),
  engineBlown: () =>
    effect([
      plume(0.9, {
        rate: 12,
        sphere: undefined,
        box: [[1.2, 0, 0.9], 3],
        color: '#2a2a2c',
        opacity: 0.4,
        end: ['#6a6a6c', 0],
        speed: [0.5, 1.2],
        life: [1.6, 3],
      }),
      plume(0.7, {
        name: 'Steam',
        rate: 10,
        sphere: undefined,
        box: [[1, 0, 0.7], 2],
        color: '#e8eaec',
        opacity: 0.24,
        end: ['#ffffff', 0],
        speed: [0.8, 1.8],
        life: [0.8, 1.6],
      }),
      sparkBurst(0.4, { every: 2.3, bursts: [[0, 10]], angle: 70 }),
    ]),
  trainBrakes: () =>
    effect([
      sparkBurst(1, {
        bursts: undefined,
        rate: 260,
        dir: [0, 0.2, -1],
        angle: 20,
        speed: [3, 9],
        life: [0.2, 0.6],
        size: 0.008,
      }),
      halo('Hot contact', MOLTEN.main, MOLTEN.deep, {
        rate: 14,
        size: 0.05,
        opacity: 0.6,
        glow: 7,
        life: [0.08, 0.16],
        add: 0.03,
      }),
      cloud('Brake dust', '#7a5a44', '#a08a74', {
        rate: 8,
        size: 0.16,
        opacity: 0.16,
        dir: [0, 0.2, -1],
        angle: 22,
        speed: [0.6, 1.8],
        life: [0.8, 1.6],
        cover: 0.08,
      }),
    ]),
  wheelRoost: () =>
    effect([
      bits('Roost', '#3a2c1e', {
        rate: 130,
        size: 0.014,
        dir: [0, 0.7, -1],
        angle: 13,
        speed: [4, 9],
        life: [0.4, 0.9],
      }),
      cloud('Dust', '#8a7a60', '#b4a68a', {
        rate: 18,
        size: 0.22,
        opacity: 0.24,
        dir: [0, 0.6, -1],
        angle: 20,
        speed: [1, 3],
        life: [0.7, 1.4],
      }),
    ]),
}
