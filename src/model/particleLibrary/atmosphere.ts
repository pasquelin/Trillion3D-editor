import type { Vec3 } from '@/model/level'
import type { ParticleSystem } from '@/model/particleSystem'
import { TO_DEGREES } from '@shared/vec3'
import type { Layer } from './recipes'
import {
  bank,
  EARTH_GRAVITY,
  effect,
  embers,
  fall,
  flames,
  plume,
  puff,
  samePlaces,
  rateParameter,
  tinted,
} from './recipes'

export const tidy = (value: number) => Math.round(value * 1000) / 1000

/** `effect` for layers meant to rise from the same places. */
const onePlaceSet = (...args: Parameters<typeof effect>): ParticleSystem =>
  samePlaces(effect(...args))

/** A system whose `Color` parameter recolours every layer, from birth to death. */
export const recoloured = (color: string, layers: readonly Layer[]): ParticleSystem =>
  tinted(
    color,
    layers.map(one => ({ ...one, color, end: one.end && [color, one.end[1]] })),
  )

/** A system whose `Rate` parameter sets its main layer: a storm gameplay can swell or calm. */
const adjustable = (main: Layer, others: readonly Layer[] = []): ParticleSystem =>
  effect([{ ...main, linkRate: 'Rate' }, ...others], rateParameter(main.rate ?? 0))

/** Every layer repeated with this period, its rate following the ramp: a chuff, a gust. */
export const pulsed = (every: number, ramp: Layer['ramp'], layers: readonly Layer[]): Layer[] =>
  layers.map(one => ({ ...one, every, ramp }))

/**
 * Particles a second that keep an area veiled this much: 1 hides about two thirds of what lies
 * behind. A soft disc covers half its area, and its fade to nothing halves that again.
 */
const rateHiding = (
  thick: number,
  area: number,
  radius: number,
  opacity: number,
  life: number,
): number => {
  const covered = Math.PI * radius * radius * 0.25 * opacity
  return Math.max(1, Math.round((thick * area) / covered / life))
}

/** Seconds a drop from `height` takes, leaving at `speed` under `gravity` m/s². */
export const fallTime = (height: number, speed: number, gravity = 0): number =>
  gravity > 0
    ? (Math.sqrt(speed * speed + 2 * gravity * height) - speed) / gravity
    : height / Math.max(speed, 0.001)

type Veil = {
  /** The volume it fills, metres. */
  size: Vec3
  /** Radius of a disc: a low veil needs small ones, since a disc is as tall as it is wide. */
  particle: number
  color: string
  /** How much of what lies behind it is hidden, seen from its side (`rateHiding`). */
  thick: number
  end?: string
  opacity?: number
  seconds?: readonly [number, number]
  /** Metres a second it flows, which also blends its places along the way. */
  drift?: Vec3
  name?: string
  places?: number
  /** Adds light instead of covering: a glow in the air. */
  light?: boolean
  glow?: number
}

/** A lingering thin volume with enough places for its discs to overlap, and no gaps between. */
export const veil = ({
  size,
  particle,
  color,
  thick,
  end = color,
  opacity = 0.07,
  seconds = [7, 11],
  drift,
  name = 'Veil',
  places,
  light = false,
  glow,
}: Veil): Layer => {
  const [x, y, z] = size
  const overlapped = Math.ceil((x * z) / (1.6 * particle) ** 2)
  const flow = drift ? Math.hypot(...drift) : 0
  return bank(size, {
    name,
    particle,
    color,
    opacity,
    glow,
    life: seconds,
    box: [size, places ?? Math.min(24, Math.max(3, overlapped))],
    rate: rateHiding(
      thick,
      Math.max(x, z) * (y + 2 * particle),
      particle,
      opacity,
      (seconds[0] + seconds[1]) / 2,
    ),
    end: [end, 0],
    ...(drift ? { dir: drift, angle: 20, speed: [tidy(flow * 0.7), tidy(flow * 1.3)] } : {}),
    ...(light ? { cover: undefined, add: particle } : {}),
  })
}

type SkyFall = Omit<Parameters<typeof fall>[0], 'life' | 'spread'> & {
  /** Metres above the ground the actor hangs: how long the fall lasts follows. */
  height: number
  spread?: number
}

/** A fall that reaches the ground from `height`, its cone just wide enough to blend its columns. */
export const fromSky = ({ height, spread, ...falling }: SkyFall): Layer => {
  const { across, places = 16, speed, wind, gravity = 0 } = falling
  const upright = 1 / Math.hypot(wind?.[0] ?? 0, 1, wind?.[2] ?? 0)
  const time = (at: number) => tidy(fallTime(height, at * upright, gravity * EARTH_GRAVITY))
  const gap = across / Math.sqrt(places)
  return fall({
    ...falling,
    places,
    life: [time(speed[1]), time(speed[0])],
    spread: spread ?? tidy(Math.atan((0.6 * gap) / height) * TO_DEGREES),
  })
}

/**
 * Specks in the air of a volume. Each place is one pool, so they drift just fast enough over a
 * life to reach the next place: slower, a volume reads as a few separate clusters.
 */
export const motes = (
  volume: Vec3,
  places: number,
  look: Partial<Layer> & Pick<Layer, 'life' | 'size' | 'color'>,
): Layer => {
  const sides = volume.filter(side => side > 0)
  const room = sides.reduce((all, side) => all * side, 1)
  const gap = (room / places) ** (1 / Math.max(1, sides.length))
  const pace = (0.6 * gap) / ((look.life[0] + look.life[1]) / 2)
  return {
    name: 'Motes',
    box: [volume, places],
    angle: 180,
    speed: [tidy(pace * 0.5), tidy(pace * 1.5)],
    end: [look.color, 0],
    add: 0.02,
    ...look,
  }
}

type Column = {
  /** Radius of its source, metres. */
  mouth: number
  /** Metres it climbs before it is gone, in these seconds. */
  rise: number
  seconds: number
  color: string
  end: string
  /** How much of what lies behind it is hidden (`rateHiding`). */
  thick: number
  /** Metres it is blown towards +X by its top. */
  lean?: number
  /** Metres wider per metre climbed. */
  flare?: number
  places?: number
}

/**
 * Smoke leaving a mouth as a real plume does: it slows as it climbs and bends with the wind, which
 * one constant acceleration draws. Nothing grows over its life, so a small dense layer stands for
 * the narrow base and a wide thin one for the top.
 */
const column = ({
  mouth,
  rise,
  seconds,
  color,
  end,
  thick,
  lean = rise * 0.15,
  flare = 0.14,
  places = 2,
}: Column): Layer[] => {
  const pace = rise / seconds
  const flow: Pick<Layer, 'color' | 'end' | 'angle' | 'speed' | 'push'> = {
    color,
    end: [end, 0],
    angle: tidy(Math.atan(flare) * TO_DEGREES),
    speed: [tidy(pace * 1.25), tidy(pace * 1.75)],
    push: [tidy((2 * lean) / seconds ** 2), tidy(-pace / seconds), 0],
  }
  const coreSize = Math.max(mouth, 0.02 * rise)
  const coreReach = 0.45 * rise
  const wideSize = mouth + flare * rise * 0.7
  const coreWidth = 2 * (mouth + coreSize + flare * coreReach)
  return [
    {
      ...flow,
      name: 'Core',
      size: tidy(coreSize),
      opacity: 0.45,
      life: [tidy(seconds * 0.25), tidy(seconds * 0.42)],
      rate: rateHiding(0.7 * thick, coreReach * coreWidth, coreSize, 0.45, seconds * 0.335),
      cover: tidy(coreSize),
    },
    {
      ...flow,
      name: 'Billow',
      size: tidy(wideSize),
      opacity: 0.25,
      life: [tidy(seconds * 0.65), tidy(seconds)],
      sphere: [mouth, places],
      rate: rateHiding(thick, rise * 2 * (mouth + wideSize), wideSize, 0.25, seconds * 0.825),
      cover: tidy(wideSize),
    },
  ]
}

const signal = (color: string, end: string): ParticleSystem =>
  effect(column({ mouth: 0.06, rise: 10, seconds: 7, color, end, thick: 1.5, lean: 3.5 }))

const STEAM = '#eef2f5'
const WHITE = '#ffffff'

/** Smoke and vapour: what drifts and thins out. */
export const SMOKE_SYSTEMS = {
  // Small sources, a table's or a hand's.
  incense: () =>
    effect([
      plume(0.12, { rate: 12, sphere: undefined, angle: 4, opacity: 0.2, push: [0.03, 0.12, 0] }),
    ]),
  templeIncense: () =>
    effect([
      plume(0.16, {
        name: 'Sticks',
        rate: 30,
        sphere: undefined,
        box: [[0.6, 0, 0.12], 3],
        angle: 5,
        opacity: 0.18,
        speed: [0.14, 0.26],
        life: [4, 7],
        push: [0.02, 0.1, 0],
        color: '#b9b6ae',
        end: ['#dcdad4', 0],
      }),
      plume(0.5, {
        name: 'Haze',
        rate: 3,
        sphere: undefined,
        opacity: 0.05,
        speed: [0.1, 0.25],
        life: [5, 8],
        angle: 30,
        push: [0.02, 0.06, 0],
        color: '#c8c5be',
        end: ['#e0ded9', 0],
      }),
    ]),
  cigarette: () =>
    effect([
      plume(0.06, { rate: 10, sphere: undefined, angle: 5, opacity: 0.2, push: [0.02, 0.08, 0] }),
      { name: 'Tip', rate: 3, life: [0.4, 0.6], size: 0.006, color: '#ff6a20', glow: 8, add: 0.01 },
    ]),
  pipeSmoke: () =>
    effect([
      plume(0.09, {
        rate: 9,
        sphere: undefined,
        angle: 6,
        opacity: 0.22,
        color: '#9aa3ad',
        end: ['#c7ccd2', 0],
        push: [0.02, 0.09, 0],
        speed: [0.08, 0.16],
        life: [2.5, 4],
      }),
      {
        name: 'Bowl',
        rate: 2,
        life: [0.6, 1],
        size: 0.012,
        color: '#ff5a1c',
        glow: 5,
        end: ['#a01800', 0],
        add: 0.01,
      },
    ]),
  candleSnuff: () =>
    effect([
      plume(0.05, {
        name: 'Wisp',
        once: 2.5,
        rate: 16,
        sphere: undefined,
        angle: 4,
        opacity: 0.25,
        color: '#d0d0d0',
        end: ['#e6e6e6', 0],
        speed: [0.1, 0.18],
        life: [1.5, 3],
        push: [0.01, 0.12, 0],
      }),
      {
        name: 'Wick',
        once: 2.5,
        bursts: [[0, 1]],
        life: [1.6, 2.2],
        size: 0.0035,
        color: '#ff5a14',
        glow: 8,
        end: ['#601000', 0],
        add: 0.01,
      },
    ]),
  coffeeSteam: () =>
    effect([
      plume(0.04, {
        rate: 7,
        sphere: undefined,
        angle: 14,
        opacity: 0.1,
        speed: [0.06, 0.13],
        life: [1, 2],
        color: WHITE,
        end: [WHITE, 0],
        push: [0.01, 0.05, 0],
      }),
    ]),
  kettleSteam: () =>
    effect([
      plume(0.05, {
        name: 'Jet',
        rate: 45,
        sphere: undefined,
        dir: [0, 0.55, 1],
        angle: 7,
        speed: [0.9, 1.5],
        life: [0.25, 0.5],
        opacity: 0.18,
        color: STEAM,
        end: [WHITE, 0],
        push: [0, 0.3, 0],
      }),
      plume(0.2, {
        name: 'Cloud',
        rate: 10,
        sphere: undefined,
        dir: [0, 0.55, 1],
        angle: 22,
        speed: [0.25, 0.55],
        life: [1, 2],
        opacity: 0.07,
        color: STEAM,
        end: [WHITE, 0],
        push: [0.02, 0.25, 0],
      }),
    ]),
  steamPot: () =>
    effect([
      plume(0.28, {
        rate: 12,
        sphere: [0.08, 2],
        angle: 10,
        speed: [0.2, 0.45],
        life: [1.2, 2.2],
        color: '#f0f2f4',
        opacity: 0.12,
        end: [WHITE, 0],
      }),
    ]),
  coldBreath: () =>
    effect([
      {
        name: 'Breath',
        every: 3.4,
        rate: 36,
        ramp: [
          [0, 0],
          [0.05, 1],
          [0.3, 0.5],
          [0.38, 0],
          [1, 0],
        ],
        life: [0.5, 1.1],
        size: 0.04,
        color: STEAM,
        opacity: 0.1,
        dir: [0, -0.15, 1],
        angle: 16,
        speed: [0.25, 0.6],
        push: [0, 0.05, 0],
        end: [WHITE, 0],
        cover: 0.03,
      },
    ]),
  vapeCloud: () =>
    effect([
      plume(0.22, {
        name: 'Vapour',
        every: 5,
        rate: 70,
        ramp: [
          [0, 0],
          [0.04, 1],
          [0.22, 0.7],
          [0.28, 0],
          [1, 0],
        ],
        sphere: undefined,
        dir: [0, 0, 1],
        angle: 18,
        speed: [0.4, 1.1],
        life: [1.2, 2.4],
        opacity: 0.2,
        color: '#f2f2f4',
        end: [WHITE, 0],
        push: [0.02, 0.06, 0],
      }),
    ]),

  // Fires, from a hearth to a city block.
  chimney: () => effect([plume(0.9, { rate: 9, opacity: 0.3, push: [0.35, 0.25, 0] })]),
  campfireSmoke: () =>
    effect(
      column({
        mouth: 0.25,
        rise: 7,
        seconds: 8,
        color: '#7f7c77',
        end: '#bdbab4',
        thick: 0.3,
        lean: 1.8,
      }),
    ),
  grillSmoke: () =>
    effect([
      plume(0.35, {
        rate: 14,
        sphere: undefined,
        box: [[0.7, 0, 0.35], 3],
        life: [2, 3.5],
        speed: [0.35, 0.6],
        color: '#b4b8bd',
        opacity: 0.16,
        end: ['#d8dbde', 0],
        push: [0.08, 0.12, 0],
      }),
      embers(0.3, { name: 'Spits', rate: 2, life: [0.4, 0.9], size: 0.008, speed: [0.6, 1.2] }),
    ]),
  smolder: () =>
    effect([
      plume(0.2, {
        name: 'Wisps',
        rate: 12,
        sphere: undefined,
        box: [[2, 0, 2], 4],
        angle: 10,
        speed: [0.12, 0.28],
        life: [2.5, 5],
        color: '#a9a7a3',
        opacity: 0.12,
        end: ['#cfcdc9', 0],
        push: [0.04, 0.1, 0],
      }),
      embers(0.2, {
        name: 'Glow',
        rate: 2,
        box: [[2, 0, 2], 3],
        speed: [0.05, 0.2],
        life: [0.6, 1.4],
        size: 0.008,
      }),
    ]),
  tireFireSmoke: () =>
    effect([
      ...column({
        mouth: 0.35,
        rise: 14,
        seconds: 9,
        color: '#100f0e',
        end: '#3a3835',
        thick: 1.5,
        lean: 4,
        flare: 0.16,
      }),
      flames(0.45, { rate: 70, sphere: [0.22, 2], end: ['#d01800', 0] }),
    ]),
  carWreckSmoke: () =>
    effect(
      column({
        mouth: 0.3,
        rise: 6,
        seconds: 6,
        color: '#494745',
        end: '#989591',
        thick: 0.6,
        lean: 1.6,
        flare: 0.16,
      }),
    ),
  buildingSmoke: () =>
    effect(
      column({
        mouth: 2.2,
        rise: 40,
        seconds: 16,
        color: '#242220',
        end: '#625e58',
        thick: 1.4,
        lean: 10,
        flare: 0.2,
        places: 4,
      }),
    ),
  forestFireSmoke: () =>
    effect([
      {
        name: 'Front',
        rate: 14,
        life: [9, 14],
        size: 8,
        color: '#67563f',
        opacity: 0.22,
        box: [[60, 2, 10], 6],
        angle: 18,
        speed: [2.6, 4.2],
        push: [0.5, -0.1, 0],
        end: ['#a8977f', 0],
        cover: 6,
      },
      {
        name: 'Haze',
        rate: 3,
        life: [10, 15],
        size: 14,
        color: '#8a7a62',
        opacity: 0.07,
        box: [[60, 2, 10], 4],
        angle: 25,
        speed: [3.5, 5.5],
        push: [0.6, -0.1, 0],
        end: ['#b4a78f', 0],
        cover: 8,
      },
      embers(3, { name: 'Cinders', rate: 12, box: [[60, 2, 10], 3], life: [2, 4], size: 0.04 }),
    ]),
  blackPlume: () =>
    effect([
      plume(3, {
        rate: 18,
        color: '#1d1b19',
        opacity: 0.55,
        end: ['#55524e', 0],
        speed: [1.2, 2.2],
        life: [5, 8],
      }),
    ]),
  whiteSmoke: () =>
    effect([plume(1.4, { rate: 16, color: '#cfd2d4', opacity: 0.35, end: ['#eceeef', 0] })]),
  // One seed: its dense base and its wide top rise from the same three places.
  distantSmoke: () =>
    onePlaceSet(
      column({
        mouth: 5,
        rise: 140,
        seconds: 24,
        color: '#3c3a38',
        end: '#86827c',
        thick: 2.4,
        lean: 40,
        flare: 0.1,
      }).map(one => ({ ...one, sphere: undefined, box: [[300, 0, 160], 3] })),
    ),
  volcanoPlume: () =>
    effect([
      plume(9, {
        rate: 18,
        color: '#2c2826',
        opacity: 0.6,
        end: ['#6a625c', 0],
        speed: [5, 9],
        life: [6, 11],
        push: [1.2, 0.6, 0],
      }),
      embers(6, { rate: 26, speed: [6, 16], gravity: 0.6, push: [0, 0, 0] }),
    ]),

  // Industry and vehicles.
  factoryStack: () =>
    effect(
      column({
        mouth: 1,
        rise: 45,
        seconds: 20,
        color: '#8a8884',
        end: '#c6c4c0',
        thick: 1,
        lean: 14,
        flare: 0.12,
      }),
    ),
  coolingTower: () =>
    effect(
      column({
        mouth: 14,
        rise: 80,
        seconds: 22,
        color: '#e6eaee',
        end: WHITE,
        thick: 1.1,
        lean: 14,
        flare: 0.22,
        places: 6,
      }),
    ),
  shipFunnel: () =>
    effect(
      column({
        mouth: 1.2,
        rise: 18,
        seconds: 10,
        color: '#2a2826',
        end: '#6d6a66',
        thick: 1,
        lean: 22,
        flare: 0.16,
      }),
    ),
  steamLocomotive: () =>
    effect([
      ...pulsed(
        0.62,
        [
          [0, 1.6],
          [0.3, 0.9],
          [0.45, 0.1],
          [1, 0.1],
        ],
        column({
          mouth: 0.35,
          rise: 8,
          seconds: 4.5,
          color: '#f1f3f4',
          end: WHITE,
          thick: 1.2,
          lean: 5,
          flare: 0.2,
        }),
      ),
      plume(0.8, {
        name: 'Coal',
        rate: 6,
        sphere: undefined,
        color: '#39373a',
        opacity: 0.2,
        end: ['#807d80', 0],
        speed: [1, 1.8],
        life: [2.5, 4],
        push: [0.6, 0.1, 0],
      }),
    ]),
  truckStack: () =>
    effect(
      pulsed(
        2.6,
        [
          [0, 0.35],
          [0.12, 2],
          [0.3, 0.8],
          [0.6, 0.35],
          [1, 0.35],
        ],
        column({
          mouth: 0.05,
          rise: 3.5,
          seconds: 3.2,
          color: '#2b2a29',
          end: '#7b7975',
          thick: 0.45,
          lean: 1.5,
        }),
      ),
    ),
  exhaustPipe: () =>
    effect([
      plume(0.22, {
        rate: 26,
        sphere: undefined,
        dir: [0, 0, -1],
        angle: 12,
        speed: [0.8, 1.6],
        life: [0.8, 1.6],
        color: '#7a7a7a',
        opacity: 0.18,
        push: [0, 0.18, 0],
      }),
    ]),
  coldExhaust: () =>
    effect([
      plume(0.25, {
        rate: 30,
        sphere: undefined,
        dir: [0, 0.1, -1],
        angle: 14,
        speed: [0.5, 1.1],
        life: [0.8, 1.6],
        color: '#e8edf1',
        opacity: 0.16,
        end: [WHITE, 0],
        push: [0, 0.1, 0],
      }),
    ]),
  twoStroke: () =>
    effect([
      plume(0.3, {
        rate: 34,
        sphere: undefined,
        dir: [0, 0.1, -1],
        angle: 16,
        speed: [0.6, 1.3],
        life: [1.4, 2.8],
        color: '#9aa8bd',
        opacity: 0.14,
        end: ['#c4ccd8', 0],
        push: [0.03, 0.06, 0],
      }),
    ]),
  tankExhaust: () =>
    effect([
      plume(0.9, {
        every: 3,
        rate: 30,
        ramp: [
          [0, 0.5],
          [0.2, 1.6],
          [0.5, 0.7],
          [1, 0.5],
        ],
        sphere: undefined,
        box: [[1.2, 0, 0], 2],
        dir: [0, 0.35, -1],
        angle: 15,
        speed: [1, 2.2],
        life: [1.4, 2.8],
        color: '#1c1b1a',
        opacity: 0.32,
        end: ['#5a5854', 0],
        push: [0.05, 0.3, 0],
      }),
    ]),
  tireSmoke: () =>
    effect([
      plume(0.8, {
        rate: 46,
        sphere: [0.2, 2],
        dir: [0, 0.3, -1],
        angle: 24,
        speed: [0.6, 1.8],
        life: [1.2, 2.6],
        color: '#d4d4d2',
        opacity: 0.32,
        end: ['#efefed', 0],
      }),
    ]),
  radiatorSteam: () =>
    effect(
      column({
        mouth: 0.22,
        rise: 2.4,
        seconds: 2,
        color: STEAM,
        end: WHITE,
        thick: 0.5,
        lean: 0.4,
        flare: 0.2,
      }),
    ),

  // Steam and what the ground breathes.
  steamVent: () =>
    effect([
      plume(0.45, {
        rate: 46,
        sphere: undefined,
        angle: 7,
        speed: [2.2, 3.4],
        life: [0.8, 1.6],
        color: '#e8edf0',
        opacity: 0.22,
        end: [WHITE, 0],
        push: [0, 0.2, 0],
      }),
    ]),
  pipeSteamLeak: () =>
    effect([
      plume(0.1, {
        name: 'Jet',
        rate: 70,
        sphere: undefined,
        dir: [0, 0, 1],
        angle: 5,
        speed: [3, 5],
        life: [0.18, 0.4],
        opacity: 0.2,
        color: STEAM,
        end: [WHITE, 0],
        push: [0, 0.2, 0],
      }),
      plume(0.35, {
        name: 'Cloud',
        rate: 14,
        sphere: undefined,
        dir: [0, 0.2, 1],
        angle: 22,
        speed: [0.6, 1.3],
        life: [0.9, 1.8],
        opacity: 0.07,
        color: STEAM,
        end: [WHITE, 0],
        push: [0.05, 0.45, 0],
      }),
    ]),
  steamRelief: () =>
    effect(
      pulsed(
        6,
        [
          [0, 1],
          [0.22, 1],
          [0.28, 0],
          [1, 0],
        ],
        [
          plume(0.55, {
            name: 'Blast',
            rate: 120,
            sphere: undefined,
            angle: 6,
            speed: [7, 10],
            life: [0.4, 0.8],
            opacity: 0.2,
            color: STEAM,
            end: [WHITE, 0],
            push: [0, 0.4, 0],
          }),
          plume(2, {
            name: 'Cloud',
            rate: 20,
            sphere: undefined,
            angle: 16,
            speed: [2, 4],
            life: [1.5, 3],
            opacity: 0.07,
            color: STEAM,
            end: [WHITE, 0],
            push: [0.2, 0.3, 0],
          }),
        ],
      ),
    ),
  manholeSteam: () =>
    effect(
      column({
        mouth: 0.28,
        rise: 4.5,
        seconds: 4.5,
        color: '#d5d9dd',
        end: '#f7f8f9',
        thick: 0.55,
        lean: 0.7,
        flare: 0.2,
      }),
    ),
  hotSpring: () =>
    effect([
      {
        name: 'Steam',
        rate: 24,
        life: [3, 5.5],
        size: 0.55,
        color: '#f1f4f5',
        opacity: 0.08,
        box: [[6, 0, 6], 6],
        angle: 12,
        speed: [0.18, 0.38],
        push: [0.03, 0.02, 0],
        end: [WHITE, 0],
        cover: 0.4,
      },
    ]),
  fumarole: () =>
    effect(
      column({
        mouth: 0.22,
        rise: 9,
        seconds: 6.5,
        color: '#dcd8a6',
        end: '#f0efd8',
        thick: 0.55,
        lean: 2.2,
        flare: 0.16,
      }),
    ),
  steamRoom: () =>
    effect([
      veil({
        size: [5, 2.4, 5],
        particle: 1,
        color: '#f2f4f5',
        thick: 0.8,
        seconds: [5, 8],
        name: 'Steam',
      }),
    ]),

  // Stage, signals and screens.
  dryIce: () =>
    effect([
      {
        name: 'Pour',
        rate: 36,
        life: [1.2, 2.4],
        size: 0.11,
        color: '#e8edf1',
        opacity: 0.22,
        sphere: [0.12, 2],
        dir: [0, -1, 0],
        angle: 70,
        speed: [0.08, 0.25],
        gravity: 0.035,
        end: [WHITE, 0],
        cover: 0.12,
      },
      {
        name: 'Creep',
        rate: 14,
        life: [2.5, 4.5],
        size: 0.24,
        color: '#e8edf1',
        opacity: 0.07,
        sphere: [0.18, 2],
        dir: [0, -1, 0],
        angle: 88,
        speed: [0.15, 0.4],
        gravity: 0.008,
        end: [WHITE, 0],
        cover: 0.2,
      },
    ]),
  fogMachine: () =>
    effect([
      {
        name: 'Jet',
        rate: 90,
        life: [0.5, 0.9],
        size: 0.1,
        color: '#e4e7ea',
        opacity: 0.2,
        dir: [0, 0.05, 1],
        angle: 9,
        speed: [2, 3.5],
        end: [WHITE, 0],
        cover: 0.1,
      },
      {
        name: 'Cloud',
        rate: 16,
        life: [3, 5],
        size: 0.5,
        color: '#e4e7ea',
        opacity: 0.08,
        dir: [0, 0.05, 1],
        angle: 25,
        speed: [0.6, 1.2],
        push: [0, 0.02, 0],
        end: [WHITE, 0],
        cover: 0.4,
      },
    ]),
  extinguisher: () =>
    effect([
      {
        name: 'Powder jet',
        rate: 120,
        life: [0.2, 0.45],
        size: 0.09,
        color: '#f0f1f2',
        opacity: 0.4,
        dir: [0, 0, 1],
        angle: 8,
        speed: [7, 10],
        gravity: 0.2,
        end: [WHITE, 0],
        cover: 0.08,
      },
      {
        name: 'Cloud',
        rate: 20,
        life: [1, 2],
        size: 0.4,
        color: '#f0f1f2',
        opacity: 0.12,
        dir: [0, 0, 1],
        angle: 22,
        speed: [1.2, 2.4],
        push: [0, 0.1, 0],
        end: [WHITE, 0],
        cover: 0.3,
      },
    ]),
  smokePoof: () =>
    effect([
      puff(1, {
        once: 1.6,
        bursts: [[0, 22]],
        angle: 180,
        speed: [0.2, 1],
        color: '#cfd2d4',
        opacity: 0.55,
        end: ['#eceeef', 0],
      }),
    ]),
  coloredSmoke: () => recoloured('#7a5bff', [plume(1, { opacity: 0.5, end: ['#7a5bff', 0] })]),
  signalRed: () => signal('#d3201c', '#ef6a5e'),
  signalOrange: () => signal('#ff6a10', '#ffae6a'),
  signalGreen: () => signal('#1fae3c', '#7edc8e'),
  signalViolet: () => signal('#7a28c8', '#b68ae6'),
  smokeScreen: () =>
    effect([
      {
        name: 'Wall',
        rate: 42,
        life: [6, 10],
        size: 1.8,
        color: '#e2e3e4',
        opacity: 0.3,
        box: [[24, 0.5, 2], 8],
        angle: 32,
        speed: [0.3, 0.8],
        push: [0.1, 0.1, 0],
        end: ['#f4f4f5', 0],
        cover: 1.4,
      },
    ]),
  powderSmoke: () =>
    effect([
      veil({
        size: [20, 1.8, 5],
        particle: 1.8,
        color: '#d2d4d6',
        thick: 0.35,
        seconds: [8, 12],
        drift: [0.12, 0.02, 0],
        places: 12,
        name: 'Powder',
      }),
    ]),

  // Gases.
  toxicGas: () =>
    effect([
      bank([3, 0.4, 3], {
        particle: 0.9,
        color: '#7ec23a',
        rate: 14,
        opacity: 0.12,
        life: [3, 6],
        speed: [0.04, 0.2],
        push: [0, 0.06, 0],
      }),
    ]),
  chlorineCloud: () =>
    effect([
      veil({
        size: [14, 0.7, 4],
        particle: 1.2,
        color: '#c5cf54',
        end: '#e4e68f',
        thick: 0.9,
        opacity: 0.14,
        seconds: [6, 10],
        drift: [0.7, 0, 0],
        name: 'Gas',
      }),
    ]),
  swampGas: () =>
    effect([
      plume(0.25, {
        rate: 6,
        sphere: undefined,
        box: [[6, 0, 6], 5],
        angle: 12,
        speed: [0.12, 0.3],
        life: [2, 3.6],
        color: '#b7c47a',
        opacity: 0.09,
        end: ['#dde6ab', 0],
        push: [0.03, 0.05, 0],
      }),
    ]),
}

const GUST: Layer['ramp'] = [
  [0, 0.15],
  [0.3, 0.2],
  [0.45, 1],
  [0.7, 0.75],
  [0.85, 0.2],
  [1, 0.15],
]

/** What falls and blows, and what hangs in the sky: the hint tells each one's height. */
export const WEATHER_SYSTEMS = {
  // Rain, by strength then by wind.
  fineMist: () =>
    effect([
      fromSky({
        rate: 420,
        across: 10,
        height: 4,
        size: 0.004,
        speed: [0.7, 1.2],
        color: '#d8e6f5',
        opacity: 0.3,
        glow: 1.2,
        places: 8,
        name: 'Droplets',
      }),
      veil({
        size: [12, 3, 12],
        particle: 2.4,
        color: '#c8d2da',
        thick: 0.12,
        places: 6,
        name: 'Damp air',
      }),
    ]),
  drizzle: () =>
    effect([
      fall({
        rate: 450,
        across: 10,
        size: 0.007,
        speed: [2.8, 3.8],
        life: [1.4, 1.7],
        color: '#c9dcff',
        opacity: 0.35,
        glow: 1.4,
      }),
    ]),
  rainLight: () =>
    effect([
      fall({
        rate: 500,
        across: 10,
        size: 0.012,
        speed: [6, 7],
        life: [0.65, 0.75],
        color: '#b9d4ff',
        opacity: 0.45,
        glow: 1.6,
      }),
    ]),
  rainModerate: () =>
    adjustable(
      fromSky({
        rate: 1500,
        across: 12,
        height: 5,
        size: 0.014,
        speed: [7, 8.5],
        color: '#b7d2ff',
        opacity: 0.5,
        glow: 1.7,
        places: 20,
      }),
    ),
  rainHeavy: () =>
    effect([
      fall({
        rate: 3200,
        across: 14,
        size: 0.016,
        speed: [8.5, 10],
        life: [0.48, 0.55],
        color: '#b4d0ff',
        opacity: 0.55,
        glow: 1.8,
        places: 24,
      }),
      bank([14, 2, 14], { particle: 2, color: '#aabbcc', opacity: 0.03, rate: 5, life: [4, 6] }),
    ]),
  monsoon: () =>
    effect([
      fromSky({
        rate: 5200,
        across: 16,
        height: 6,
        size: 0.02,
        speed: [9, 11],
        color: '#aecbf5',
        opacity: 0.6,
        glow: 1.8,
        places: 14,
        name: 'Drops',
      }),
      fromSky({
        rate: 3000,
        across: 16,
        height: 6,
        size: 0.01,
        speed: [7, 9],
        color: '#c4d9f7',
        opacity: 0.35,
        glow: 1.5,
        places: 10,
        name: 'Fine drops',
      }),
      veil({
        size: [18, 3, 18],
        particle: 3,
        color: '#9fb0c0',
        thick: 0.35,
        seconds: [3, 5],
        places: 6,
        name: 'Spray',
      }),
    ]),
  rainStorm: () =>
    effect([
      fall({
        rate: 3800,
        across: 18,
        size: 0.016,
        speed: [10, 13],
        life: [0.4, 0.48],
        color: '#b4d0ff',
        opacity: 0.5,
        glow: 1.8,
        places: 24,
        wind: [0.55, 0, 0.1],
        spread: 16,
      }),
    ]),
  rainSlanted: () =>
    effect([
      fromSky({
        rate: 1800,
        across: 16,
        height: 5,
        size: 0.014,
        speed: [9, 11],
        color: '#b7d2ff',
        opacity: 0.5,
        glow: 1.7,
        places: 20,
        wind: [1, 0, 0.2],
        spread: 15,
      }),
    ]),
  rainSqualls: () =>
    effect(
      pulsed(9, GUST, [
        fromSky({
          rate: 4200,
          across: 16,
          height: 5,
          size: 0.016,
          speed: [9, 12],
          color: '#b4d0ff',
          opacity: 0.55,
          glow: 1.8,
          places: 20,
          wind: [0.7, 0, 0.1],
          spread: 16,
          name: 'Squall',
        }),
      ]),
    ),
  sunshower: () =>
    effect([
      fromSky({
        rate: 420,
        across: 10,
        height: 5,
        size: 0.01,
        speed: [6, 7.5],
        color: '#ffe6b0',
        opacity: 0.6,
        glow: 3,
        places: 12,
      }),
    ]),
  rainShaft: () =>
    effect([
      {
        ...fromSky({
          rate: 300,
          across: 30,
          height: 80,
          size: 3,
          speed: [9, 12],
          color: '#76818e',
          opacity: 0.07,
          places: 8,
          spread: 2,
          name: 'Shaft',
          cover: true,
        }),
        box: [[30, 0, 8], 8],
      },
    ]),
  freezingDrizzle: () =>
    effect([
      fromSky({
        rate: 380,
        across: 10,
        height: 5,
        size: 0.006,
        speed: [2, 3],
        color: '#d5e4f2',
        opacity: 0.35,
        glow: 1.3,
        places: 10,
        name: 'Drizzle',
      }),
      fromSky({
        rate: 40,
        across: 10,
        height: 5,
        size: 0.003,
        speed: [1, 1.6],
        color: WHITE,
        opacity: 0.9,
        glow: 7,
        places: 6,
        name: 'Glints',
      }),
    ]),
  sleet: () =>
    effect([
      fromSky({
        rate: 1000,
        across: 12,
        height: 5,
        size: 0.012,
        speed: [5.5, 7],
        color: '#bcd2f0',
        opacity: 0.42,
        glow: 1.5,
        places: 12,
        name: 'Rain',
      }),
      fromSky({
        rate: 320,
        across: 12,
        height: 5,
        size: 0.016,
        speed: [3.2, 4.5],
        color: '#f0f6fb',
        opacity: 0.85,
        places: 12,
        spread: 24,
        name: 'Ice',
        cover: true,
      }),
    ]),
  rainSplashes: () =>
    effect([
      {
        name: 'Splashes',
        rate: 420,
        life: [0.08, 0.18],
        size: 0.012,
        color: '#d8e8ff',
        opacity: 0.7,
        glow: 1.5,
        box: [[10, 0, 10], 16],
        angle: 26,
        speed: [0.4, 1.1],
        gravity: 0.4,
        end: ['#d8e8ff', 0],
        add: 0.01,
      },
    ]),

  // Snow, from a few flakes to a whiteout.
  snowFlurries: () =>
    effect([
      fromSky({
        rate: 34,
        across: 14,
        height: 5,
        size: 0.022,
        speed: [0.35, 0.7],
        color: WHITE,
        opacity: 0.9,
        glow: 1.2,
        places: 8,
        spread: 52,
        wind: [0.12, 0, 0.03],
        name: 'Flakes',
        cover: true,
      }),
      fromSky({
        rate: 40,
        across: 14,
        height: 5,
        size: 0.01,
        speed: [0.3, 0.55],
        color: WHITE,
        opacity: 0.7,
        places: 8,
        spread: 52,
        wind: [0.12, 0, 0.03],
        name: 'Fine flakes',
        cover: true,
      }),
    ]),
  snowLight: () =>
    effect([
      fall({
        rate: 130,
        across: 14,
        size: 0.018,
        speed: [0.45, 0.85],
        life: [7, 10],
        color: WHITE,
        opacity: 0.85,
        glow: 1.2,
        spread: 36,
        name: 'Snow',
        cover: true,
      }),
    ]),
  snowModerate: () =>
    adjustable(
      fromSky({
        rate: 280,
        across: 16,
        height: 5,
        size: 0.02,
        speed: [0.55, 1],
        color: WHITE,
        opacity: 0.88,
        glow: 1.2,
        places: 16,
        spread: 34,
        name: 'Snow',
        cover: true,
      }),
    ),
  snowHeavy: () =>
    effect([
      fall({
        rate: 520,
        across: 16,
        size: 0.024,
        speed: [0.6, 1.1],
        life: [6, 8],
        color: WHITE,
        opacity: 0.9,
        glow: 1.2,
        spread: 34,
        name: 'Snow',
        cover: true,
      }),
    ]),
  wetSnow: () =>
    effect([
      fromSky({
        rate: 300,
        across: 14,
        height: 5,
        size: 0.032,
        speed: [1.4, 2.2],
        color: '#f2f6fa',
        opacity: 0.9,
        places: 14,
        spread: 20,
        name: 'Wet flakes',
        cover: true,
      }),
    ]),
  powderSnow: () =>
    effect([
      fromSky({
        rate: 420,
        across: 12,
        height: 4,
        size: 0.008,
        speed: [0.25, 0.5],
        color: WHITE,
        opacity: 0.8,
        glow: 1.6,
        places: 10,
        spread: 42,
        name: 'Powder',
      }),
    ]),
  diamondDust: () =>
    effect([
      motes([8, 4, 8], 10, {
        name: 'Crystals',
        rate: 70,
        life: [2, 5],
        size: 0.004,
        color: '#eaf6ff',
        glow: 12,
      }),
    ]),
  blizzard: () =>
    effect([
      fall({
        rate: 1900,
        across: 22,
        size: 0.022,
        speed: [6, 9.5],
        life: [1.8, 2.8],
        color: WHITE,
        opacity: 0.8,
        glow: 1.2,
        places: 20,
        wind: [1.8, 0, 0.3],
        spread: 22,
        name: 'Snow',
        cover: true,
      }),
      bank([22, 4, 22], { particle: 3, color: '#dfe7ee', opacity: 0.04, rate: 6, life: [3, 5] }),
    ]),
  whiteout: () =>
    effect([
      fromSky({
        rate: 2600,
        across: 20,
        height: 6,
        size: 0.02,
        speed: [7, 11],
        color: WHITE,
        opacity: 0.75,
        places: 14,
        wind: [2.2, 0, 0.3],
        spread: 20,
        name: 'Snow',
        cover: true,
      }),
      veil({
        size: [26, 6, 26],
        particle: 5,
        color: '#e8edf2',
        thick: 1.6,
        opacity: 0.12,
        seconds: [3, 5],
        drift: [4, 0, 0.4],
        places: 12,
        name: 'White',
      }),
    ]),
  blowingSnow: () =>
    effect([
      {
        name: 'Spindrift',
        rate: 700,
        life: [1.4, 2.8],
        size: 0.01,
        color: '#f7fafc',
        opacity: 0.75,
        box: [[20, 0.3, 20], 14],
        dir: [1, 0.06, 0.1],
        angle: 8,
        speed: [3, 6],
        end: [WHITE, 0],
        cover: 0.02,
      },
      veil({
        size: [20, 0.3, 20],
        particle: 1,
        color: '#e9eff4',
        thick: 0.35,
        seconds: [1.5, 3],
        drift: [3.2, 0.05, 0.2],
        places: 12,
      }),
    ]),
  snowSqualls: () =>
    effect(
      pulsed(10, GUST, [
        fromSky({
          rate: 2400,
          across: 18,
          height: 5,
          size: 0.022,
          speed: [3, 6],
          color: WHITE,
          opacity: 0.85,
          places: 16,
          wind: [1.4, 0, 0.2],
          spread: 24,
          name: 'Snow',
          cover: true,
        }),
      ]),
    ),

  // Hail, ash, dust.
  hail: () =>
    effect([
      fall({
        rate: 240,
        across: 12,
        size: 0.024,
        speed: [7, 10],
        life: [0.55, 0.7],
        color: '#e8f2ff',
        opacity: 0.95,
        gravity: 0.5,
        spread: 16,
        name: 'Hail',
        cover: true,
      }),
    ]),
  hailstorm: () =>
    effect([
      fromSky({
        rate: 800,
        across: 14,
        height: 6,
        size: 0.012,
        speed: [9, 12],
        color: '#e4eefb',
        opacity: 0.9,
        gravity: 0.3,
        places: 12,
        name: 'Small hail',
        cover: true,
      }),
      fromSky({
        rate: 90,
        across: 14,
        height: 6,
        size: 0.024,
        speed: [10, 13],
        color: '#eef5ff',
        opacity: 0.95,
        gravity: 0.3,
        places: 8,
        name: 'Large hail',
        cover: true,
      }),
      veil({
        size: [18, 3, 18],
        particle: 3,
        color: '#b8c2cc',
        thick: 0.2,
        seconds: [3, 5],
        places: 6,
        name: 'Haze',
      }),
    ]),
  ashFall: () =>
    effect([
      fall({
        rate: 90,
        across: 14,
        size: 0.016,
        speed: [0.3, 0.7],
        life: [8, 12],
        color: '#8f8c88',
        opacity: 0.8,
        spread: 42,
        wind: [0.1, 0, 0],
        name: 'Ash',
        cover: true,
      }),
      embers(1, {
        rate: 4,
        box: [[14, 0, 14], 4],
        dir: [0, -1, 0],
        angle: 40,
        speed: [0.25, 0.6],
        life: [4, 7],
        push: [0.06, 0, 0],
      }),
    ]),
  ashStorm: () =>
    effect([
      fromSky({
        rate: 520,
        across: 18,
        height: 5,
        size: 0.014,
        speed: [1.5, 2.6],
        color: '#7f7c78',
        opacity: 0.85,
        places: 12,
        wind: [1.2, 0, 0.2],
        spread: 26,
        name: 'Ash',
        cover: true,
      }),
      veil({
        size: [24, 5, 24],
        particle: 4.5,
        color: '#4f4b46',
        thick: 0.8,
        opacity: 0.1,
        seconds: [4, 6],
        drift: [2, 0, 0.2],
        places: 8,
        name: 'Soot',
      }),
      embers(1, {
        rate: 8,
        box: [[18, 2, 18], 4],
        dir: [1, -0.2, 0],
        angle: 25,
        speed: [1, 2.4],
        life: [2, 4],
        push: [0.3, 0, 0],
      }),
    ]),
  sandstorm: () =>
    effect([
      {
        name: 'Grains',
        rate: 1100,
        life: [1.8, 2.8],
        size: 0.03,
        color: '#c9a56b',
        opacity: 0.4,
        box: [[20, 4, 20], 16],
        dir: [1, 0.05, 0.1],
        angle: 13,
        speed: [6, 10],
        end: ['#d9bb88', 0],
        cover: 0.05,
      },
      {
        name: 'Haze',
        rate: 12,
        life: [3, 5],
        size: 2.6,
        color: '#b58f58',
        opacity: 0.09,
        box: [[20, 4, 20], 6],
        dir: [1, 0, 0],
        angle: 8,
        speed: [3, 5],
        end: ['#c9a56b', 0],
        cover: 2,
      },
    ]),
  dustStorm: () =>
    effect([
      {
        name: 'Grit',
        rate: 900,
        life: [1.6, 2.8],
        size: 0.018,
        color: '#8a6a45',
        opacity: 0.45,
        box: [[24, 5, 24], 12],
        dir: [1, 0.05, 0.08],
        angle: 14,
        speed: [5, 9],
        end: ['#a58760', 0],
        cover: 0.04,
      },
      veil({
        size: [30, 6, 30],
        particle: 5,
        color: '#7d5f3f',
        end: '#9c8058',
        thick: 1.4,
        opacity: 0.16,
        seconds: [3, 5],
        drift: [5, 0.1, 0.4],
        places: 10,
        name: 'Brown air',
      }),
    ]),
  haboob: () =>
    effect([
      {
        name: 'Wall',
        rate: 18,
        life: [10, 15],
        size: 14,
        color: '#7a4f2a',
        opacity: 0.4,
        box: [[3, 30, 90], 12],
        dir: [1, 0.05, 0],
        angle: 10,
        speed: [7, 10],
        end: ['#a8794a', 0],
        cover: 8,
      },
      {
        name: 'Foot',
        rate: 14,
        life: [8, 12],
        size: 8,
        color: '#5a3a1e',
        opacity: 0.3,
        box: [[3, 8, 90], 8],
        dir: [1, 0, 0],
        angle: 8,
        speed: [7, 10],
        end: ['#8a6238', 0],
        cover: 5,
      },
    ]),
  sandDrift: () =>
    effect([
      {
        name: 'Grains',
        rate: 420,
        life: [0.9, 1.8],
        size: 0.005,
        color: '#d8b67a',
        opacity: 0.7,
        box: [[14, 0.1, 14], 12],
        dir: [1, 0.12, 0.05],
        angle: 7,
        speed: [2, 4],
        gravity: 0.12,
        end: ['#d8b67a', 0.1],
        cover: 0.01,
      },
      veil({
        size: [14, 0.1, 14],
        particle: 0.45,
        color: '#d2b27e',
        thick: 0.18,
        seconds: [1.5, 3],
        drift: [2.4, 0.08, 0],
        places: 8,
        name: 'Haze',
      }),
    ]),
  dustGust: () =>
    effect(
      pulsed(
        6,
        [
          [0, 0],
          [0.12, 0],
          [0.22, 1],
          [0.45, 0.7],
          [0.6, 0],
          [1, 0],
        ],
        [
          {
            name: 'Dust',
            rate: 60,
            life: [1.2, 2.4],
            size: 0.6,
            color: '#b59a72',
            opacity: 0.14,
            box: [[3, 0.4, 6], 4],
            dir: [1, 0.12, 0.1],
            angle: 14,
            speed: [3, 6],
            end: ['#cdb996', 0],
            cover: 0.4,
          },
          {
            name: 'Grit',
            rate: 180,
            life: [0.6, 1.4],
            size: 0.006,
            color: '#9c8460',
            opacity: 0.7,
            box: [[3, 0.4, 6], 4],
            dir: [1, 0.15, 0.1],
            angle: 12,
            speed: [4, 8],
            gravity: 0.2,
            end: ['#9c8460', 0.1],
            cover: 0.01,
          },
        ],
      ),
    ),

  // What the wind carries off plants.
  autumnLeaves: () =>
    effect([
      fall({
        rate: 9,
        across: 12,
        size: 0.032,
        speed: [0.5, 1.2],
        life: [6, 9],
        color: '#c8681e',
        opacity: 1,
        places: 8,
        spread: 45,
        wind: [0.2, 0, 0.05],
        name: 'Orange leaves',
        cover: true,
      }),
      fall({
        rate: 6,
        across: 12,
        size: 0.028,
        speed: [0.5, 1.1],
        life: [6, 9],
        color: '#962e10',
        opacity: 1,
        places: 6,
        spread: 45,
        wind: [0.2, 0, 0.05],
        name: 'Red leaves',
        cover: true,
      }),
    ]),
  leafGust: () =>
    effect(
      pulsed(7, GUST, [
        fromSky({
          rate: 44,
          across: 14,
          height: 5,
          size: 0.032,
          speed: [3, 5],
          color: '#c8681e',
          opacity: 1,
          places: 6,
          spread: 26,
          wind: [3, 0, 0.5],
          name: 'Orange leaves',
          cover: true,
        }),
        fromSky({
          rate: 30,
          across: 14,
          height: 5,
          size: 0.028,
          speed: [3, 5],
          color: '#8a3414',
          opacity: 1,
          places: 5,
          spread: 26,
          wind: [3, 0, 0.5],
          name: 'Red leaves',
          cover: true,
        }),
        fromSky({
          rate: 26,
          across: 14,
          height: 5,
          size: 0.026,
          speed: [3, 5],
          color: '#caa12c',
          opacity: 1,
          places: 5,
          spread: 26,
          wind: [3, 0, 0.5],
          name: 'Yellow leaves',
          cover: true,
        }),
      ]),
    ),
  summerLeaves: () =>
    effect([
      fromSky({
        rate: 5,
        across: 12,
        height: 5,
        size: 0.03,
        speed: [0.6, 1.2],
        color: '#4d8a2a',
        opacity: 1,
        places: 6,
        spread: 42,
        wind: [0.15, 0, 0.05],
        name: 'Green leaves',
        cover: true,
      }),
      fromSky({
        rate: 3,
        across: 12,
        height: 5,
        size: 0.026,
        speed: [0.6, 1.2],
        color: '#86a832',
        opacity: 1,
        places: 4,
        spread: 42,
        wind: [0.15, 0, 0.05],
        name: 'Pale leaves',
        cover: true,
      }),
    ]),
  winterLeaves: () =>
    effect([
      fromSky({
        rate: 3,
        across: 14,
        height: 5,
        size: 0.028,
        speed: [1, 2.2],
        color: '#5a4630',
        opacity: 1,
        places: 5,
        spread: 34,
        wind: [0.8, 0, 0.1],
        name: 'Dead leaves',
        cover: true,
      }),
    ]),
  pineNeedles: () =>
    effect([
      fromSky({
        rate: 22,
        across: 10,
        height: 7,
        size: 0.007,
        speed: [1, 1.8],
        color: '#7d6a2c',
        opacity: 1,
        places: 6,
        spread: 26,
        wind: [0.1, 0, 0.02],
        name: 'Dry needles',
        cover: true,
      }),
      fromSky({
        rate: 8,
        across: 10,
        height: 7,
        size: 0.006,
        speed: [1, 1.8],
        color: '#3f6130',
        opacity: 1,
        places: 4,
        spread: 26,
        wind: [0.1, 0, 0.02],
        name: 'Green needles',
        cover: true,
      }),
    ]),
  cherryPetals: () =>
    effect([
      fall({
        rate: 30,
        across: 10,
        size: 0.018,
        speed: [0.3, 0.7],
        life: [8, 11],
        color: '#ffc7da',
        opacity: 0.95,
        places: 8,
        spread: 48,
        wind: [0.14, 0, 0.04],
        name: 'Petals',
        cover: true,
      }),
    ]),
  rosePetals: () =>
    effect([
      fromSky({
        rate: 16,
        across: 8,
        height: 4,
        size: 0.022,
        speed: [0.45, 0.85],
        color: '#b3122a',
        opacity: 1,
        places: 6,
        spread: 40,
        name: 'Red petals',
        cover: true,
      }),
      fromSky({
        rate: 7,
        across: 8,
        height: 4,
        size: 0.02,
        speed: [0.45, 0.85],
        color: '#e8486a',
        opacity: 1,
        places: 4,
        spread: 40,
        name: 'Pink petals',
        cover: true,
      }),
    ]),
  mapleSeeds: () =>
    effect([
      fromSky({
        rate: 7,
        across: 10,
        height: 6,
        size: 0.016,
        speed: [0.8, 1.3],
        color: '#a68a55',
        opacity: 1,
        places: 6,
        spread: 30,
        wind: [0.25, 0, 0.05],
        name: 'Seeds',
        cover: true,
      }),
    ]),
  cottonFluff: () =>
    effect([
      fromSky({
        rate: 22,
        across: 12,
        height: 3,
        size: 0.012,
        speed: [0.12, 0.3],
        color: '#f7f5ee',
        opacity: 0.85,
        places: 8,
        spread: 70,
        wind: [0.5, 0, 0.1],
        name: 'Fluff',
        cover: true,
      }),
    ]),

  // Fog and cloud.
  fogBank: () =>
    effect([
      veil({
        size: [12, 0.6, 12],
        particle: 1.8,
        color: '#c7d0d8',
        thick: 0.5,
        places: 14,
        name: 'Bank',
      }),
    ]),
  denseFog: () =>
    effect([
      veil({
        size: [24, 4, 24],
        particle: 4,
        color: '#c5ccd2',
        thick: 1.5,
        opacity: 0.1,
        places: 16,
      }),
    ]),
  rollingFog: () =>
    effect([
      veil({
        size: [20, 1, 20],
        particle: 1.7,
        color: '#cdd5db',
        thick: 0.8,
        drift: [0.6, 0, 0.1],
        places: 18,
        name: 'Fog',
      }),
    ]),
  seaMist: () =>
    effect([
      veil({
        size: [40, 2, 40],
        particle: 4.5,
        color: '#c6d6de',
        thick: 0.7,
        seconds: [9, 14],
        drift: [0.8, 0, 0],
        places: 18,
        name: 'Mist',
      }),
    ]),
  valleyFog: () =>
    effect([
      veil({
        size: [120, 8, 120],
        particle: 18,
        color: '#d7dde2',
        thick: 1,
        opacity: 0.14,
        seconds: [12, 18],
        drift: [0.5, 0, 0],
        places: 16,
        name: 'Fog',
      }),
    ]),
  smog: () =>
    effect([
      veil({
        size: [30, 8, 30],
        particle: 6,
        color: '#8f8460',
        end: '#a89e7a',
        thick: 0.6,
        seconds: [9, 14],
        places: 12,
        name: 'Smog',
      }),
    ]),
  // One seed: each cloud's dark base hangs under its own white body.
  cloudLayer: () =>
    onePlaceSet([
      {
        name: 'Body',
        rate: 14,
        life: [16, 24],
        size: 28,
        color: '#f6f8fa',
        opacity: 0.3,
        box: [[320, 10, 320], 12],
        angle: 180,
        speed: [0.3, 1.2],
        push: [0.12, 0, 0],
        end: [WHITE, 0],
        cover: 14,
      },
      {
        name: 'Base',
        rate: 7,
        life: [12, 18],
        size: 22,
        color: '#a8b1bb',
        opacity: 0.2,
        box: [[320, 10, 320], 12],
        dir: [0, -1, 0],
        angle: 40,
        speed: [1.5, 2.5],
        push: [0.12, 0, 0],
        end: ['#bcc4cc', 0],
        cover: 12,
      },
    ]),
  stormClouds: () =>
    effect([
      {
        name: 'Body',
        rate: 28,
        life: [14, 20],
        size: 30,
        color: '#4a505a',
        opacity: 0.4,
        box: [[320, 10, 320], 14],
        angle: 180,
        speed: [0.5, 1.6],
        push: [0.25, 0, 0],
        end: ['#6c727c', 0],
        cover: 14,
      },
      {
        name: 'Base',
        rate: 12,
        life: [10, 15],
        size: 24,
        color: '#262a31',
        opacity: 0.3,
        box: [[320, 10, 320], 14],
        dir: [0, -1, 0],
        angle: 35,
        speed: [1.5, 3],
        push: [0.25, 0, 0],
        end: ['#3e434b', 0],
        cover: 12,
      },
    ]),
  mountainCloud: () =>
    effect([
      veil({
        size: [10, 12, 40],
        particle: 6,
        color: '#e7ebee',
        thick: 1.2,
        opacity: 0.12,
        seconds: [5, 8],
        drift: [6, 0.3, 0],
        places: 12,
        name: 'Cloud',
      }),
    ]),

  // Light in the clouds.
  lightningSky: () =>
    effect([
      {
        name: 'Flashes',
        every: 9,
        bursts: [
          [0.4, 2],
          [0.52, 1],
          [0.61, 2],
          [4.2, 3],
          [4.33, 1],
          [7.6, 2],
          [7.72, 1],
        ],
        life: [0.05, 0.18],
        size: 45,
        color: '#d2dbff',
        opacity: 0.5,
        glow: 8,
        box: [[320, 40, 320], 4],
        angle: 180,
        speed: [0, 0.1],
        end: ['#8a9cff', 0],
        add: 20,
      },
    ]),
  distantLightning: () =>
    effect([
      {
        name: 'Glimmers',
        every: 13,
        bursts: [
          [1.1, 1],
          [1.2, 1],
          [5.7, 2],
          [5.82, 1],
          [10.4, 1],
        ],
        life: [0.08, 0.26],
        size: 70,
        color: '#c8c6f0',
        opacity: 0.2,
        glow: 5,
        box: [[500, 40, 40], 3],
        angle: 180,
        speed: [0, 0.1],
        end: ['#7f7ac8', 0],
        add: 30,
      },
    ]),
}
