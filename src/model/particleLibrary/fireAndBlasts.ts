import type { Vec3 } from '@/model/level'
import {
  emptyParticleSystem,
  newModule,
  type ModuleOf,
  type ParticleEmitter,
  type ParticleParameter,
  type ParticleSystem,
} from '@/model/particleSystem'
import { shapePoints } from '@/runtime/particles/plan'
import type { BlastColors, Layer } from './recipes'
import {
  EARTH_GRAVITY,
  embers,
  fadingTo,
  flameCore,
  flames,
  flash,
  layer,
  playedOnce,
  plume,
  puff,
  root,
  sparkBurst,
  FORWARD,
  FUEL,
  tintable,
} from './recipes'

/** A layer of a composed effect. */
export type Staged = Layer & {
  /** The one spot of the actor's frame it is born from, in metres. */
  at?: Vec3
  /** The colour parameter it fades to as well as starts from, so its hue holds whatever is set. */
  linkEnd?: string
}

/**
 * A seed whose places are well spread at any count, the first few included: seed 1 piles its first
 * three in one corner of a box, so a wall of three places would burn at one end.
 */
const SPREAD_SEED = 1895380

const UNIT_BOX: ModuleOf<'shapeLocation'> = {
  ...newModule('shapeLocation'),
  boxSize: [1, 1, 1],
  points: 1,
}

/** Past this share of its box a place is reached by a box of reasonable size. */
const FAR_ENOUGH = 0.2

const reaches = (wanted: number, share: number) =>
  wanted === 0 || (wanted * share > 0 && Math.abs(share) > FAR_ENOUGH)

/** The box and seed whose one place lands exactly on `at`: a pool is born where its shape draws it. */
function boxReaching(at: Vec3, from: number): { seed: number; size: Vec3 } {
  for (let seed = from; ; seed += 1) {
    const [x, y, z] = shapePoints(UNIT_BOX, seed)[0] ?? [0, 0, 0]
    if (reaches(at[0], x) && reaches(at[1], y) && reaches(at[2], z))
      return { seed, size: [at[0] / x, at[1] / y, at[2] / z] }
  }
}

/** An emitter from a staged layer: shaped layers share their places, so a fire's heart sits under its flames. */
function stagedEmitter({ at, linkEnd, ...spec }: Staged, index: number): ParticleEmitter {
  const spot = at?.some(axis => axis !== 0) ? boxReaching(at, 101 * (index + 1)) : null
  const emitter = spot
    ? { ...layer({ ...spec, sphere: undefined, box: [spot.size, 1] }), seed: spot.seed }
    : { ...layer(spec), seed: SPREAD_SEED }
  return linkEnd ? fadingTo(emitter, linkEnd) : emitter
}

/** A system from staged layers. */
export const composed = (
  layers: readonly Staged[],
  parameters: ParticleParameter[] = [],
): ParticleSystem => ({ ...emptyParticleSystem(layers.map(stagedEmitter)), parameters })

/** The same layers later and elsewhere: one charge of a chain, one barrel of a pair. */
export const fired = (
  layers: readonly Staged[],
  tag: string | number,
  delay: number,
  at: Vec3,
  play: Pick<Layer, 'once' | 'every'>,
): Staged[] =>
  layers.map(one => ({
    ...one,
    name: `${one.name} ${tag}`,
    at,
    once: play.once,
    every: play.every,
    bursts: one.bursts?.map(([time, count]): readonly [number, number] => [time + delay, count]),
  }))

/** Flames `h` metres tall: buoyancy is the same at any size, so a tall fire looks slower. */
const flameOf = (h: number, alive: number, over: Partial<Staged> = {}): Staged => ({
  ...flames(h),
  // Thin and many, so they blend into a body instead of stacking as separate discs.
  rate: (1.8 * alive) / (0.67 * root(h)),
  life: [0.3 * root(h), 0.75 * root(h)],
  push: [0, 1.7, 0],
  ...over,
})

/** The hot base under flames `h` metres tall. */
const heartOf = (h: number, alive: number, over: Partial<Staged> = {}): Staged => ({
  ...flameCore(h),
  rate: (1.8 * alive) / (0.3 * root(h)),
  life: [0.14 * root(h), 0.34 * root(h)],
  push: [0, 1, 0],
  ...over,
})

const smokeOf = (s: number, over: Partial<Staged> = {}): Staged => ({ ...plume(s), ...over })
const embersOf = (s: number, over: Partial<Staged> = {}): Staged => ({ ...embers(s), ...over })

const ONE_PLACE: Partial<Layer> = { sphere: undefined }

/** Born over a flat area of the ground. */
const patch = (x: number, z: number, places: number): Partial<Layer> => ({
  sphere: undefined,
  box: [[x, 0, z], places],
})

const tint = (color: string, end: string, glow = 5): Partial<Layer> => ({
  color,
  end: [end, 0],
  glow,
})

/** A bed that glows without flames. */
const coals = (x: number, z: number, places: number, over: Partial<Staged> = {}): Staged => ({
  name: 'Coals',
  rate: 8 * places,
  life: [0.6, 1.4],
  size: 0.08,
  color: '#ff4a12',
  opacity: 0.22,
  glow: 2,
  ...patch(x, z, places),
  end: ['#7a1500', 0],
  add: 0.08,
  ...over,
})

/** `count` things on a level circle around the actor. */
const around = (
  count: number,
  radius: number,
  make: (at: Vec3, index: number) => Staged,
): Staged[] =>
  Array.from({ length: count }, (_, index) => {
    const turn = (2 * Math.PI * index) / count
    return make([radius * Math.cos(turn), 0, radius * Math.sin(turn)], index)
  })

const BLACK: Partial<Layer> = { color: '#1d1b19', opacity: 0.5, end: ['#55524e', 0] }
const BURN_OUT: Layer['ramp'] = [
  [0, 1],
  [0.7, 1],
  [1, 0],
]

/** On for the first share of each loop, then out. */
const litFor = (share: number): Layer['ramp'] => [
  [0, 1],
  [share, 1],
  [share + 0.03, 0],
  [1, 0],
]

/** One wick's flame: small and calm. */
const wick = (over: Partial<Staged>): Staged =>
  flameOf(0.05, 18, {
    ...ONE_PLACE,
    angle: 5,
    size: 0.007,
    ...tint('#ffb35c', '#ff5a10', 4),
    ...over,
  })

const HALO: Staged = {
  name: 'Halo',
  rate: 6,
  life: [0.4, 0.5],
  size: 0.07,
  color: '#ff9a40',
  opacity: 0.12,
  glow: 1.5,
  end: ['#ff6a10', 0],
  add: 0.05,
}

/** A flame coloured by what burns in it. */
const chemical = (color: string, end: string, heart: string): Staged[] => [
  flameOf(0.8, 80, { sphere: [0.1, 3], ...tint(color, end) }),
  heartOf(0.7, 24, { sphere: [0.06, 2], ...tint(heart, color, 6) }),
  embersOf(0.6, { rate: 6, color: heart, end: [end, 0] }),
]

/** What burns, smallest first, then what burns strangely. */
export const FIRE_SYSTEMS = {
  match: () =>
    composed([
      flameOf(0.035, 14, { ...ONE_PLACE, angle: 5, size: 0.005, ...tint('#ffb35c', '#ff5a10', 4) }),
      sparkBurst(0.08, { once: 1.5, bursts: [[0, 16]], color: '#ffe0a0', life: [0.15, 0.4] }),
      puff(0.12, {
        once: 1.5,
        bursts: [[0, 6]],
        color: '#c8c4b8',
        opacity: 0.25,
        life: [0.4, 0.9],
        speed: [0.05, 0.2],
        angle: 30,
      }),
    ]),
  candle: () => composed([wick({}), HALO]),
  lighter: () =>
    composed([
      flameOf(0.04, 16, { ...ONE_PLACE, angle: 4, size: 0.006, ...tint('#ffc27a', '#ff7a20', 4) }),
      flameOf(0.012, 8, {
        name: 'Blue base',
        ...ONE_PLACE,
        angle: 4,
        size: 0.004,
        ...tint('#3f7dff', '#1a3cff', 4),
      }),
    ]),
  candelabra: () =>
    composed([
      wick({ name: 'Flame 1', at: [-0.24, 0, 0] }),
      wick({ name: 'Flame 2', at: [-0.12, 0.05, 0] }),
      wick({ name: 'Flame 3', at: [0, 0.1, 0] }),
      wick({ name: 'Flame 4', at: [0.12, 0.05, 0] }),
      wick({ name: 'Flame 5', at: [0.24, 0, 0] }),
      { ...HALO, size: 0.3, rate: 8, opacity: 0.07 },
    ]),
  lantern: () =>
    composed([
      flameOf(0.06, 20, {
        ...ONE_PLACE,
        angle: 2,
        size: 0.009,
        speed: [0.12, 0.16],
        ...tint('#ffc070', '#ff7a20', 3.5),
      }),
      { ...HALO, size: 0.22, opacity: 0.07, glow: 1.4 },
    ]),
  stoveBurner: () =>
    composed(
      around(8, 0.07, ([x, y, z], index) =>
        flameOf(0.04, 7, {
          name: `Flame ${index + 1}`,
          at: [x, y, z],
          dir: [x * 4, 1, z * 4],
          angle: 6,
          size: 0.007,
          ...tint('#4aa8ff', '#1a3cff'),
        }),
      ),
    ),
  gasFlame: () =>
    composed([
      flameOf(0.25, 30, {
        sphere: [0.05, 3],
        angle: 4,
        size: 0.033,
        ...tint('#4aa8ff', '#1a3cff', 6),
      }),
    ]),
  blowtorch: () =>
    composed([
      {
        name: 'Outer flame',
        rate: 260,
        life: [0.04, 0.09],
        size: 0.014,
        color: '#4a90ff',
        opacity: 0.7,
        glow: 5,
        dir: FORWARD,
        angle: 5,
        speed: [2.5, 4.5],
        end: ['#2a2bff', 0],
        add: 0.02,
      },
      {
        name: 'Tip',
        rate: 40,
        life: [0.07, 0.12],
        size: 0.012,
        color: '#ff9a50',
        opacity: 0.35,
        glow: 3,
        dir: FORWARD,
        angle: 7,
        speed: [2.5, 4],
        end: ['#ff4a10', 0],
        add: 0.02,
      },
      {
        name: 'Inner cone',
        rate: 220,
        life: [0.02, 0.04],
        size: 0.006,
        color: '#d8efff',
        glow: 10,
        dir: FORWARD,
        angle: 2,
        speed: [2.5, 4],
        end: ['#4aa8ff', 0],
        add: 0.01,
      },
    ]),
  burningPaper: () =>
    composed([
      smokeOf(0.12, { rate: 5, opacity: 0.12 }),
      {
        name: 'Ash',
        rate: 14,
        life: [1.2, 2.6],
        size: 0.008,
        color: '#1c1a18',
        box: [[0.2, 0, 0.12], 2],
        angle: 30,
        speed: [0.2, 0.6],
        push: [0.1, 0.25, 0],
        end: ['#55524e', 0],
        cover: 0.01,
      },
      flameOf(0.14, 40, patch(0.18, 0.1, 3)),
      embersOf(0.3, { rate: 12, size: 0.006, life: [0.6, 1.4] }),
    ]),
  torch: () =>
    composed([
      flameOf(0.5, 50, { sphere: [0.04, 2] }),
      heartOf(0.45, 18),
      embersOf(0.5, { rate: 6 }),
    ]),
  brazier: () =>
    composed([
      smokeOf(0.4, { rate: 4, opacity: 0.14, life: [2, 3.5] }),
      flameOf(0.6, 60, patch(0.35, 0.35, 4)),
      heartOf(0.6, 18, patch(0.3, 0.3, 3)),
      embersOf(0.7, { rate: 8 }),
    ]),
  charcoalGrill: () =>
    composed([
      smokeOf(0.3, { rate: 6, opacity: 0.12, color: '#9a9a9a' }),
      coals(0.6, 0.35, 5, { size: 0.05, glow: 2.5 }),
      flameOf(0.12, 18, patch(0.5, 0.3, 4)),
    ]),
  campfire: () =>
    composed([
      smokeOf(0.55, { rate: 6, opacity: 0.18, life: [2.5, 4] }),
      flameOf(1.1, 120),
      heartOf(1.2, 20),
      embersOf(1, { rate: 14 }),
    ]),
  dyingCampfire: () =>
    composed([
      smokeOf(0.5, { rate: 7, opacity: 0.22, life: [3, 5] }),
      coals(0.6, 0.6, 4, { size: 0.09, opacity: 0.25 }),
      flameOf(0.28, 22, patch(0.4, 0.4, 3)),
      embersOf(0.5, { rate: 5 }),
    ]),
  fireplace: () =>
    composed([
      flameOf(0.8, 100, patch(1, 0.3, 4)),
      heartOf(0.8, 16, patch(0.8, 0.2, 3)),
      embersOf(0.7, { rate: 6 }),
    ]),
  windBlownFire: () =>
    composed([
      smokeOf(0.6, { rate: 7, opacity: 0.2, push: [2, 0.4, 0] }),
      flameOf(1, 100, { angle: 14, push: [2.6, 1.8, 0] }),
      heartOf(1, 20),
      embersOf(1, { rate: 22, push: [2.4, 0.6, 0] }),
    ]),
  fireBarrel: () =>
    composed([
      smokeOf(0.7, { ...BLACK, at: [0, 0.5, 0], rate: 7, opacity: 0.28 }),
      flameOf(0.9, 70, { sphere: [0.2, 3] }),
      heartOf(0.8, 18, { sphere: [0.14, 2] }),
      embersOf(0.8, { rate: 10 }),
    ]),
  burningTire: () =>
    composed([
      smokeOf(0.9, {
        ...BLACK,
        at: [0, 0.4, 0],
        rate: 16,
        opacity: 0.6,
        speed: [0.8, 1.4],
        life: [3, 5],
      }),
      flameOf(0.45, 45, patch(0.6, 0.6, 4)),
    ]),
  oilFire: () =>
    composed([
      smokeOf(1.6, { ...BLACK, rate: 16, speed: [0.9, 1.5], life: [3.5, 5.5] }),
      flameOf(1.5, 120, { ...tint('#ff7a1a', '#ff2000', 4) }),
    ]),
  burningPuddle: () =>
    composed([
      smokeOf(1, { ...BLACK, ...patch(2, 2, 2), rate: 6, opacity: 0.2 }),
      flameOf(0.35, 100, patch(3, 3, 8)),
    ]),
  fuelTrail: () =>
    composed([
      flameOf(0.45, 130, patch(10, 0.2, 10)),
      heartOf(0.4, 40, patch(10, 0.15, 5)),
      smokeOf(0.5, { ...BLACK, ...patch(8, 0.2, 2), rate: 5, opacity: 0.16 }),
    ]),
  burningBody: () =>
    composed([
      smokeOf(0.6, { ...BLACK, at: [0, 1.1, 0], rate: 8, opacity: 0.3 }),
      flameOf(0.7, 110, { sphere: undefined, box: [[0.45, 1.6, 0.3], 6] }),
      embersOf(0.6, { rate: 10 }),
    ]),
  burningBush: () =>
    composed([
      smokeOf(0.8, { at: [0, 0.6, 0], rate: 8, opacity: 0.25, color: '#8a8880' }),
      flameOf(0.8, 90, { sphere: [0.55, 5] }),
      embersOf(0.8, { rate: 16 }),
    ]),
  grassFire: () =>
    composed([
      smokeOf(1.2, { ...patch(7, 0.5, 2), rate: 9, opacity: 0.22, color: '#b8b0a0' }),
      flameOf(0.5, 170, patch(8, 0.5, 10)),
      embersOf(0.6, { ...patch(8, 0.5, 2), rate: 14 }),
    ]),
  burningTree: () =>
    composed([
      smokeOf(2.2, { ...BLACK, at: [0, 3, 0], rate: 10, opacity: 0.35 }),
      flameOf(1.6, 240, { sphere: [1.9, 9] }),
      embersOf(2, { sphere: [1.6, 2], rate: 30 }),
    ]),
  bonfire: () =>
    composed([
      smokeOf(1.3, { at: [0, 2.5, 0], rate: 8, opacity: 0.22 }),
      flameOf(2.6, 170, { sphere: [0.32, 5] }),
      heartOf(2.6, 30, { sphere: [0.2, 3] }),
      embersOf(2.6, { rate: 30 }),
    ]),
  burningCar: () =>
    composed([
      smokeOf(2.2, { ...BLACK, at: [0, 1.6, 0], rate: 11, speed: [1, 1.6] }),
      flameOf(1.3, 180, { sphere: undefined, box: [[3.6, 0.5, 1.4], 6] }),
      heartOf(1, 24, { sphere: undefined, box: [[3, 0.3, 1.1], 3] }),
      embersOf(1.5, { rate: 18 }),
    ]),
  houseFire: () =>
    composed([
      smokeOf(5, { ...BLACK, at: [0, 2, 0], rate: 10, speed: [1.6, 2.6], life: [5, 8] }),
      flameOf(3, 420, patch(9, 5, 10)),
      flameOf(1.6, 60, { name: 'Window 1', at: [-3, -3, 3], dir: [0, 0.7, 0.7], angle: 14 }),
      flameOf(1.6, 60, { name: 'Window 2', at: [3, -3, 3], dir: [0, 0.7, 0.7], angle: 14 }),
      flameOf(1.6, 60, { name: 'Window 3', at: [0, -3, -3], dir: [0, 0.7, -0.7], angle: 14 }),
      embersOf(3, { ...patch(8, 4, 2), rate: 50 }),
    ]),
  warehouseFire: () =>
    composed([
      smokeOf(9, { ...BLACK, ...patch(14, 6, 3), rate: 12, life: [7, 11], speed: [2.6, 4] }),
      flameOf(5, 620, patch(20, 10, 14)),
      embersOf(5, { ...patch(18, 8, 3), rate: 70 }),
    ]),
  forestFireLine: () =>
    composed([
      smokeOf(7, {
        ...patch(20, 2, 4),
        rate: 14,
        life: [7, 10],
        opacity: 0.45,
        color: '#3d3226',
        end: ['#8a7a64', 0],
      }),
      flameOf(6, 560, patch(24, 2, 14)),
      heartOf(3.5, 80, patch(24, 1.4, 6)),
      embersOf(5, { ...patch(24, 2, 3), rate: 90, push: [1, 2, 0] }),
    ]),
  fireWall: () =>
    composed([
      flameOf(1.8, 520, patch(6, 0.3, 10)),
      heartOf(1.6, 70, patch(6, 0.2, 5)),
      embersOf(1.6, { ...patch(6, 0.3, 3), rate: 40 }),
    ]),
  inferno: () =>
    composed([
      smokeOf(5, { ...BLACK, ...patch(8, 8, 4), rate: 18 }),
      flameOf(5, 640, patch(10, 10, 14)),
      embersOf(4, { ...patch(10, 10, 3), rate: 70 }),
    ]),
  fireColumn: () =>
    composed([
      smokeOf(3, { ...BLACK, at: [0, 9, 0], rate: 9, opacity: 0.3 }),
      flameOf(9, 120, { sphere: [0.5, 3], angle: 4, size: 0.75 }),
      heartOf(5, 20, { sphere: [0.3, 2], angle: 4 }),
      embersOf(4, { rate: 40, angle: 12 }),
    ]),
  gasJet: () =>
    composed([
      {
        name: 'Body',
        rate: 300,
        life: [0.2, 0.42],
        size: 0.16,
        color: '#ff8c2e',
        opacity: 0.8,
        glow: 4,
        dir: FORWARD,
        angle: 6,
        speed: [9, 16],
        push: [0, 3, 0],
        end: ['#ff2000', 0],
        add: 0.2,
      },
      {
        name: 'Core',
        rate: 240,
        life: [0.12, 0.25],
        size: 0.06,
        color: '#ffe0a0',
        glow: 6,
        dir: FORWARD,
        angle: 3,
        speed: [12, 18],
        push: [0, 1.5, 0],
        end: ['#ff8a30', 0],
        add: 0.1,
      },
      {
        name: 'Blue root',
        rate: 80,
        life: [0.03, 0.07],
        size: 0.03,
        color: '#4aa8ff',
        glow: 5,
        dir: FORWARD,
        angle: 3,
        speed: [8, 12],
        end: ['#1a3cff', 0],
        add: 0.03,
      },
    ]),
  flareStack: () =>
    composed([
      smokeOf(3, { ...BLACK, at: [3, 8, 0], rate: 6, opacity: 0.18, push: [1.2, 0.3, 0] }),
      flameOf(7, 110, { sphere: [0.25, 2], angle: 7, push: [1.6, 2.2, 0] }),
      heartOf(3, 16, { ...ONE_PLACE, push: [0.5, 1.2, 0] }),
    ]),
  flameTrap: () =>
    composed([
      flameOf(2.4, 120, {
        every: 3,
        ramp: litFor(0.33),
        sphere: [0.08, 2],
        angle: 5,
        speed: [3, 5],
      }),
      heartOf(1.4, 40, { ...ONE_PLACE, every: 3, ramp: litFor(0.33), speed: [2, 3.5] }),
      sparkBurst(0.5, {
        every: 3,
        bursts: [
          [0, 18],
          [2.7, 8],
        ],
      }),
    ]),
  stageFlame: () =>
    composed([
      flames(6, {
        every: 4,
        rate: 200,
        ramp: litFor(0.2),
        sphere: undefined,
        angle: 4,
        speed: [8, 12],
        life: [0.5, 1],
        size: 0.35,
      }),
      flameCore(3, {
        every: 4,
        rate: 120,
        ramp: litFor(0.2),
        sphere: undefined,
        angle: 3,
        speed: [7, 10],
        life: [0.25, 0.5],
        size: 0.16,
      }),
    ]),
  flamethrower: () =>
    composed([
      smokeOf(0.9, {
        sphere: undefined,
        rate: 18,
        dir: FORWARD,
        angle: 12,
        speed: [5, 8],
        opacity: 0.16,
        life: [1, 2],
        color: '#2f2c29',
        end: ['#6a6864', 0],
      }),
      flames(0.9, {
        rate: 420,
        sphere: undefined,
        dir: FORWARD,
        angle: 6,
        speed: [9, 13],
        life: [0.35, 0.7],
        push: [0, 1.4, 0],
      }),
      flameCore(0.6, {
        rate: 160,
        sphere: undefined,
        dir: FORWARD,
        angle: 3,
        speed: [7, 10],
        life: [0.15, 0.3],
        push: [0, 0, 0],
      }),
    ]),
  dragonBreath: () =>
    composed([
      smokeOf(1.6, {
        sphere: undefined,
        rate: 22,
        dir: FORWARD,
        angle: 16,
        speed: [6, 10],
        opacity: 0.2,
        life: [1.2, 2.4],
        color: '#2f2c29',
        end: ['#6a6864', 0],
      }),
      flames(3, {
        rate: 620,
        sphere: undefined,
        dir: FORWARD,
        angle: 13,
        speed: [10, 16],
        life: [0.45, 1],
        size: 0.4,
        push: [0, 2, 0],
      }),
      flameCore(1.6, {
        rate: 220,
        sphere: undefined,
        dir: FORWARD,
        angle: 6,
        speed: [9, 13],
        life: [0.18, 0.4],
        size: 0.2,
        push: [0, 0.5, 0],
      }),
      embersOf(2, { rate: 60, dir: FORWARD, angle: 20, speed: [8, 14] }),
    ]),
  molotov: () =>
    composed([
      flash(0.7, { once: 4 }),
      sparkBurst(0.8, { once: 4, bursts: [[0, 30]], color: '#ffb347' }),
      {
        name: 'Glass',
        once: 4,
        bursts: [[0, 16]],
        life: [0.3, 0.7],
        size: 0.012,
        color: '#bfe8d0',
        angle: 55,
        speed: [1.5, 4],
        gravity: 1,
        cover: 0.01,
      },
      smokeOf(1, { ...BLACK, ...patch(2, 2, 2), once: 4, rate: 8 }),
      flameOf(1, 200, { ...patch(2.2, 2.2, 6), once: 4, ramp: BURN_OUT }),
    ]),
  fireball: () =>
    composed([
      flameOf(0.8, 90, { sphere: [0.22, 4], angle: 180, speed: [0.1, 0.4], push: [0, 0.6, 0] }),
      heartOf(1.5, 22, { sphere: [0.12, 3], angle: 180, speed: [0.05, 0.2], push: [0, 0.2, 0] }),
      embersOf(0.5, { rate: 10, angle: 180 }),
    ]),
  burningEmbers: () =>
    composed([
      embersOf(1, { box: [[2, 0.1, 2], 4], rate: 30, speed: [0.2, 0.7], push: [0.08, 0.25, 0] }),
      coals(2, 2, 4, { rate: 14, name: 'Glow' }),
    ]),
  emberStorm: () =>
    composed([
      embersOf(2, {
        box: [[12, 2, 12], 8],
        rate: 220,
        size: 0.02,
        life: [2, 4],
        angle: 30,
        speed: [0.6, 2],
        push: [2.6, 0.7, 0],
      }),
      smokeOf(3, { ...patch(12, 12, 3), rate: 5, opacity: 0.08, push: [1.6, 0.3, 0] }),
    ]),
  smolderingRuins: () =>
    composed([
      smokeOf(1.2, { ...patch(6, 6, 5), rate: 14, opacity: 0.22, life: [4, 7], color: '#77736d' }),
      coals(6, 6, 6, { size: 0.14 }),
      flameOf(0.3, 30, patch(5, 5, 5)),
      embersOf(0.5, { ...patch(6, 6, 2), rate: 8 }),
    ]),
  flameBlue: () => composed(chemical('#3f7dff', '#1a2cff', '#bfe0ff')),
  flameGreen: () => composed(chemical('#3cff7a', '#0a7a3a', '#d8ffc8')),
  flamePurple: () => composed(chemical('#b05aff', '#4a1aff', '#f0d0ff')),
  flameMagnesium: () =>
    composed([
      smokeOf(0.9, {
        at: [0, 0.4, 0],
        rate: 18,
        opacity: 0.45,
        color: '#e8e8e8',
        end: ['#ffffff', 0],
      }),
      flameOf(0.5, 70, { sphere: [0.06, 2], ...tint('#ffffff', '#c8dcff', 14) }),
      sparkBurst(0.6, {
        bursts: undefined,
        rate: 40,
        color: '#ffffff',
        end: ['#bcd8ff', 0],
        angle: 50,
      }),
    ]),
  flameColor: () =>
    composed(
      [
        flameOf(0.8, 80, {
          sphere: [0.1, 3],
          ...tint('#ff3ac8', '#ff3ac8'),
          linkColor: 'Color',
          linkEnd: 'Color',
        }),
        heartOf(0.7, 24, {
          sphere: [0.06, 2],
          ...tint('#ff3ac8', '#ff3ac8', 8),
          linkColor: 'Color',
          linkEnd: 'Color',
        }),
      ],
      tintable('#ff3ac8'),
    ),
  thermite: () =>
    composed([
      smokeOf(0.8, {
        at: [0, 0.4, 0],
        rate: 16,
        opacity: 0.4,
        color: '#d8d6d0',
        end: ['#f4f2ee', 0],
      }),
      flameOf(0.4, 60, { sphere: undefined, angle: 16, ...tint('#ffffff', '#ffc070', 16) }),
      sparkBurst(0.8, {
        name: 'Molten rain',
        bursts: undefined,
        rate: 130,
        life: [0.5, 1.2],
        angle: 80,
        speed: [0.6, 2.8],
        color: '#fff2c0',
        end: ['#ff6a10', 0],
      }),
    ]),
  hellfire: () =>
    composed([
      smokeOf(2, { ...BLACK, ...patch(3, 3, 3), rate: 14, opacity: 0.6 }),
      flameOf(2.2, 240, { ...patch(3, 3, 6), ...tint('#ff3a10', '#5a0000', 6) }),
      embersOf(2, { rate: 30, color: '#ff5a20', end: ['#5a0000', 0] }),
    ]),
  spiritFlame: () =>
    composed([
      flameOf(0.7, 60, {
        sphere: [0.08, 2],
        speed: [0.2, 0.6],
        life: [0.6, 1.2],
        push: [0, 0.9, 0],
        ...tint('#6ae8ff', '#2a4bff', 3),
      }),
      embersOf(0.4, {
        rate: 12,
        speed: [0.2, 0.6],
        push: [0.05, 0.5, 0],
        color: '#c8f6ff',
        end: ['#2a4bff', 0],
      }),
    ]),
  cartoonFlame: () =>
    composed([
      {
        name: 'Back',
        rate: 90,
        life: [0.4, 0.75],
        size: 0.15,
        color: '#ff4a14',
        glow: 1.3,
        angle: 14,
        speed: [0.8, 1.6],
        push: [0, 1.5, 0],
        end: ['#ff4a14', 0],
        cover: 0.02,
      },
      {
        name: 'Body',
        rate: 90,
        life: [0.3, 0.55],
        size: 0.11,
        color: '#ff9a1f',
        glow: 1.3,
        angle: 12,
        speed: [0.6, 1.2],
        push: [0, 1.2, 0],
        end: ['#ff9a1f', 0],
        cover: 0.02,
      },
      {
        name: 'Heart',
        rate: 70,
        life: [0.2, 0.4],
        size: 0.07,
        color: '#ffe14a',
        glow: 1.3,
        angle: 10,
        speed: [0.4, 0.8],
        push: [0, 0.9, 0],
        end: ['#ffe14a', 0],
        cover: 0.02,
      },
    ]),
  fireCircle: () =>
    composed([
      ...around(12, 2, (at, index) => flameOf(0.9, 28, { name: `Flame ${index + 1}`, at })),
      embersOf(1.2, { ...patch(3.6, 3.6, 3), rate: 20 }),
    ]),
  fireHoop: () =>
    composed(
      around(12, 1, ([x, , z], index) =>
        flameOf(0.45, 22, { name: `Flame ${index + 1}`, at: [x, z, 0] }),
      ),
    ),
}

const WATER: BlastColors = {
  flash: '#dfeeff',
  fire: ['#eaf3ff', '#7fa3bf'],
  smoke: ['#c8d6df', '#e5edf2'],
  sparks: '#dfeeff',
}

const PLASMA: BlastColors = {
  flash: '#d8f0ff',
  fire: ['#6ac8ff', '#2a2bff'],
  smoke: ['#1d2547', '#4a5a90'],
  sparks: '#a8e0ff',
}

const EARTH: BlastColors = {
  flash: '#ffdca8',
  fire: ['#b57a3c', '#3c2a18'],
  smoke: ['#5a4a38', '#a08e74'],
  sparks: '#c89a60',
}

const POISON: BlastColors = {
  flash: '#eaffb0',
  fire: ['#9ce83a', '#2c6a10'],
  smoke: ['#3c5a18', '#8aa650'],
  sparks: '#ccff66',
}

/** High explosive: a sharp white flash, little flame, a dirty smoke. */
const EXPLOSIVE: BlastColors = {
  flash: '#fff6e0',
  fire: ['#ffc870', '#c8460a'],
  smoke: ['#3a3836', '#77736d'],
  sparks: '#ffe2a8',
}

/** A shell in the ground: its flame soon drowned in what it throws up. */
const SHELL: BlastColors = {
  flash: '#fff0d0',
  fire: ['#ffb060', '#8a3a10'],
  smoke: ['#2f2a25', '#7a7064'],
  sparks: '#ffd8a0',
}

const DYNAMITE: BlastColors = {
  flash: '#fff1cc',
  fire: ['#ffb347', '#b23a08'],
  smoke: ['#4a3a2a', '#9a8a70'],
  sparks: '#ffd27a',
}

/** Liquid gas: a bright fireball that rolls and climbs. */
const GAS: BlastColors = {
  flash: '#fff4d8',
  fire: ['#ffc45a', '#e8420a'],
  smoke: ['#3a3532', '#6a6864'],
  sparks: '#ffd27a',
}

/** Crude and heavy fuel: deep orange under a black smoke. */
const OIL: BlastColors = {
  flash: '#ffe8c0',
  fire: ['#ff9a30', '#b81e00'],
  smoke: ['#0f0e0d', '#3a3734'],
  sparks: '#ffb860',
}

const FLAK: BlastColors = {
  flash: '#fff2c8',
  fire: ['#ffc870', '#a83a08'],
  smoke: ['#141312', '#3c3a38'],
  sparks: '#ffd27a',
}

const SNOW: BlastColors = {
  flash: '#ffffff',
  fire: ['#ffffff', '#cfe0ee'],
  smoke: ['#e8eef4', '#ffffff'],
  sparks: '#ffffff',
}

const SAND: BlastColors = {
  flash: '#fff0d0',
  fire: ['#e8c88a', '#a8843c'],
  smoke: ['#c8aa70', '#e4d0a4'],
  sparks: '#e8d2a0',
}

const MUD: BlastColors = {
  flash: '#ffdca8',
  fire: ['#7a5a3a', '#2a2016'],
  smoke: ['#3f3225', '#6a5a48'],
  sparks: '#7a5a3a',
}

const ROCK: BlastColors = {
  flash: '#fff0d8',
  fire: ['#c8a070', '#5a4a38'],
  smoke: ['#6e6c66', '#a8a69e'],
  sparks: '#ffd8a0',
}

const STEAM: BlastColors = {
  flash: '#eef6ff',
  fire: ['#ffffff', '#c8d6df'],
  smoke: ['#dfe6ea', '#f6f8fa'],
  sparks: '#ffd8a0',
}

const ELECTRIC: BlastColors = {
  flash: '#d8f0ff',
  fire: ['#8ac8ff', '#2a5bff'],
  smoke: ['#3a3f4a', '#6a7480'],
  sparks: '#bfe4ff',
}

const ANTIMATTER: BlastColors = {
  flash: '#f6e8ff',
  fire: ['#d8a8ff', '#5a1aff'],
  smoke: ['#1a1030', '#4a3a70'],
  sparks: '#e8c8ff',
}

const REACTOR: BlastColors = {
  flash: '#eaffe0',
  fire: ['#7affa0', '#0a8a4a'],
  smoke: ['#142a1a', '#4a6a50'],
  sparks: '#c8ffd0',
}

const DUST: readonly [string, string] = ['#8a7e6c', '#b8ad9a']
const DARK_EARTH = '#2c2116'
const EARTH_DUST: readonly [string, string] = ['#5a4a38', '#a08e74']

type Fountain = {
  /** Metres its highest matter reaches. */
  height: number
  color: string
  /** The cloud that climbs with it, born and at death. */
  dust: readonly [string, string]
  /** Half angle it opens over, degrees. */
  angle?: number
  /** Pieces thrown. */
  clods?: number
}

type Charge = {
  /** How big, 1 for the small explosion: a fireball about three metres across. */
  s: number
  colors?: BlastColors
  /** How much of each stage: 1 the usual, 0 none. */
  fire?: number
  smoke?: number
  sparks?: number
  debris?: number
  flash?: number
  /** Half angle its fire opens over: 180 in the air, less when the ground or a tank steers it. */
  spread?: number
  debrisColor?: string
  /** Dust thrown out low along the ground, born and at death. */
  skirt?: readonly [string, string]
  fountain?: Fountain
  /** In space: nothing falls and nothing climbs. */
  weightless?: boolean
  seconds?: number
}

const SKIRT_WAYS: readonly Vec3[] = [
  [1, 0.12, 0],
  [-1, 0.12, 0],
  [0, 0.12, 1],
  [0, 0.12, -1],
]

/** A ring of dust running out along the ground: four jets, a cone cannot be a ring. */
const skirtOf = ([born, death]: readonly [string, string], s: number, slow: number): Layer[] =>
  SKIRT_WAYS.map((dir, index) => ({
    name: `Skirt ${index + 1}`,
    bursts: [[0.03 * slow, 14]],
    life: [0.9 * slow, 1.9 * slow],
    size: 0.55 * s,
    color: born,
    opacity: 0.55,
    dir,
    angle: 32,
    speed: [(0.9 * s) / slow, (2.8 * s) / slow],
    push: [0, 0.1 * root(s), 0],
    end: [death, 0],
    cover: 0.4 * s,
  }))

/** Matter thrown straight up, which climbs by the speed it needs and falls back. */
const thrownUp = ({ height, color, dust, angle = 16, clods = 40 }: Fountain, slow: number) => {
  const speed = root(2 * EARTH_GRAVITY * height)
  const flight = (2 * speed) / EARTH_GRAVITY
  const column: Layer = {
    name: 'Column',
    bursts: [
      [0.01 * slow, 30],
      [0.07 * slow, 18],
    ],
    life: [0.6 * flight, 1.2 * flight],
    size: 0.12 * height,
    color: dust[0],
    opacity: 0.5,
    angle: angle * 1.2,
    speed: [0.25 * speed, 0.75 * speed],
    gravity: 0.55,
    end: [dust[1], 0],
    cover: 0.1 * height,
  }
  const pieces: Layer = {
    name: 'Clods',
    bursts: [[0.01 * slow, clods]],
    life: [0.5 * flight, flight],
    size: Math.max(0.006, 0.004 * height),
    color,
    angle,
    speed: [0.35 * speed, speed],
    gravity: 1,
    cover: 0.02,
  }
  return [column, pieces]
}

/**
 * An explosion in stages, nothing growing over its life so the wider layers simply arrive later: a
 * flash, a hot core flung out, a fireball, its dying red, a smoke that outlives them, a wider smoke
 * after it, sparks and debris. The bigger the blast the slower it reads: fire and smoke last longer
 * for the same reach, what falls goes as the root of the size.
 */
function charge({
  s,
  colors = FUEL,
  fire = 1,
  smoke = 1,
  sparks = 1,
  debris = 1,
  flash: light = 1,
  spread = 100,
  debrisColor = '#17130f',
  skirt,
  fountain,
  weightless = false,
  seconds,
}: Charge): Layer[] {
  const slow = s ** 0.35
  /** Thin matter does not grow with the blast: more of it does. */
  const more = Math.max(1, slow)
  const fall = weightless ? undefined : 1
  const drift = (x: number, y: number): Vec3 | undefined =>
    weightless ? undefined : [x * root(s), y * root(s), 0]
  const stages: Layer[] = []
  if (light > 0)
    stages.push(
      flash(1.1 * s * light, {
        color: colors.flash,
        end: [colors.fire[1], 0],
        bursts: [[0, 4]],
        life: [0.07 * root(slow), 0.13 * root(slow)],
      }),
    )
  if (fire > 0)
    stages.push(
      {
        name: 'Core',
        bursts: [[0, Math.round(44 * fire)]],
        life: [0.18 * slow, 0.42 * slow],
        size: 0.2 * s,
        color: colors.fire[0],
        opacity: 0.85,
        glow: 6,
        angle: spread,
        speed: [(0.8 * s) / slow, (3 * s) / slow],
        end: [colors.fire[1], 0],
        add: 0.2 * s,
      },
      {
        name: 'Fireball',
        bursts: [
          [0.02 * slow, Math.round(24 * fire)],
          [0.09 * slow, Math.round(18 * fire)],
        ],
        life: [0.45 * slow, 0.95 * slow],
        size: 0.42 * s,
        color: colors.fire[0],
        opacity: 0.6,
        glow: 3,
        angle: spread,
        speed: [(0.25 * s) / slow, (1.1 * s) / slow],
        push: drift(0, 1.1),
        end: [colors.fire[1], 0],
        add: 0.3 * s,
      },
      {
        name: 'Rolling fire',
        bursts: [[0.18 * slow, Math.round(12 * fire)]],
        life: [0.5 * slow, slow],
        size: 0.6 * s,
        color: colors.fire[1],
        opacity: 0.4,
        glow: 1.8,
        angle: spread,
        speed: [(0.2 * s) / slow, (0.7 * s) / slow],
        push: drift(0, 1.4),
        end: [colors.smoke[0], 0],
        add: 0.35 * s,
      },
    )
  // Before the smoke, which rises through it: dust thrown along the ground stays under.
  if (skirt) stages.push(...skirtOf(skirt, s, slow))
  if (smoke > 0)
    stages.push(
      {
        name: 'Smoke',
        bursts: [
          [0.08 * slow, Math.round(22 * smoke)],
          [0.3 * slow, Math.round(16 * smoke)],
        ],
        life: [1.8 + root(s), 3 + 1.6 * root(s)],
        size: 0.62 * s,
        color: colors.smoke[0],
        opacity: 0.55,
        angle: Math.max(spread, 110),
        speed: [(0.15 * s) / slow, (0.55 * s) / slow],
        push: drift(0.08, 0.22),
        end: [colors.smoke[1], 0],
        cover: 0.5 * s,
      },
      {
        name: 'Late smoke',
        bursts: [[0.7 * slow, Math.round(12 * smoke)]],
        life: [2.2 + root(s), 3.6 + 1.6 * root(s)],
        size: 0.95 * s,
        color: colors.smoke[0],
        opacity: 0.3,
        angle: Math.max(spread, 110),
        speed: [(0.1 * s) / slow, (0.3 * s) / slow],
        push: drift(0.08, 0.2),
        end: [colors.smoke[1], 0],
        cover: 0.6 * s,
      },
    )
  if (fountain) stages.push(...thrownUp(fountain, slow))
  if (sparks > 0)
    stages.push(
      sparkBurst(s, {
        bursts: [[0, Math.round(70 * sparks * more)]],
        color: colors.sparks,
        angle: Math.max(spread, 120),
        speed: [2 * root(s), 6.5 * root(s)],
        life: [0.45 * slow, 1.3 * slow],
        gravity: fall,
      }),
    )
  if (debris > 0)
    stages.push({
      name: 'Debris',
      bursts: [[0, Math.round(20 * debris * more)]],
      life: [0.8 * root(s), 1.7 * root(s)],
      size: Math.max(0.004, 0.024 * s),
      color: debrisColor,
      angle: spread >= 180 ? 180 : 65,
      speed: [1.6 * root(s), 4.6 * root(s)],
      gravity: fall,
      end: [debrisColor, 0],
      cover: 0.05 * s,
    })
  return playedOnce(seconds ?? 1 + 0.5 * root(s), stages)
}

const boom = (options: Charge): ParticleSystem => composed(charge(options))

/** What of a charge still reads when several go off together, at a pool cost that adds up. */
const lite = (layers: readonly Layer[]): Layer[] =>
  layers.filter(one => ['Flash', 'Fireball', 'Smoke', 'Sparks'].includes(one.name))

/** What is left burning on the spot after the blast. */
const wreck = (height: number, seconds: number, smoke: number): Staged[] => [
  smokeOf(smoke, {
    ...BLACK,
    name: 'Wreck smoke',
    at: [0, height, 0],
    once: seconds,
    rate: 9,
    speed: [root(smoke) * 0.7, root(smoke) * 1.1],
    ramp: BURN_OUT,
  }),
  flameOf(height, 120, { name: 'Wreck fire', once: seconds, ramp: BURN_OUT }),
]

/** Ground matter, flying with no flame: a dome of it, its column, its ring. */
const groundBurst = (
  s: number,
  height: number,
  colors: BlastColors,
  color: string,
  over: Partial<Charge> = {},
): ParticleSystem =>
  boom({
    s,
    colors,
    fire: 0,
    sparks: 0,
    flash: 0.3,
    smoke: 0.8,
    debris: 1.2,
    debrisColor: color,
    skirt: colors.smoke,
    fountain: { height, color, dust: colors.smoke },
    ...over,
  })

const waterBurst = (s: number, height: number): ParticleSystem =>
  groundBurst(s, height, WATER, '#e4f2ff', {
    debris: 0,
    fountain: { height, color: '#e4f2ff', dust: ['#dfeaf2', '#f2f7fa'], angle: 12, clods: 70 },
  })

/** A ball of flat colours, drawn back to front: it covers instead of adding up. */
const toon = (s: number, soot: number): Staged[] => {
  const blob = (
    name: string,
    size: number,
    color: string,
    count: number,
    life: readonly [number, number],
    speed: readonly [number, number],
  ): Staged => ({
    name,
    once: 2.4,
    bursts: [[0, count]],
    life: [life[0] * root(s), life[1] * root(s)],
    size: size * s,
    color,
    glow: 1.3,
    angle: 180,
    speed: [speed[0] * root(s), speed[1] * root(s)],
    end: [color, 0],
    cover: 0.02,
  })
  return [
    {
      name: 'Soot',
      once: 2.4,
      bursts: [[0.12, Math.round(14 * soot)]],
      life: [1 * root(s), 1.8 * root(s)],
      size: 0.55 * s,
      color: '#3f3c3a',
      angle: 180,
      speed: [0.4 * root(s), 1.2 * root(s)],
      push: [0, 1.2, 0],
      end: ['#8a8682', 0],
      cover: 0.05,
    },
    blob('Back', 0.7, '#ff5a14', 16, [0.45, 0.6], [1.6, 2.6]),
    blob('Middle', 0.55, '#ffa51f', 14, [0.35, 0.5], [1, 1.8]),
    blob('Front', 0.4, '#ffe14a', 12, [0.25, 0.4], [0.5, 1]),
    flash(1.1 * s, { once: 2.4, color: '#ffffff', end: ['#ffe14a', 0], glow: 3 }),
    sparkBurst(s, {
      name: 'Stars',
      once: 2.4,
      bursts: [[0, 16]],
      size: 0.05 * s,
      color: '#fff6b0',
      angle: 180,
      gravity: 0.5,
      speed: [3 * root(s), 5 * root(s)],
      life: [0.4, 0.8],
      glow: 4,
    }),
  ]
}

const COOK_OFF_TIMES: readonly number[] = [0.2, 0.6, 0.75, 1.3, 1.9, 2.2, 2.9, 3.1, 3.8, 4.4, 5.2]

/** Rounds going off in a heap, at random-looking places through the loop. */
const cookOff = (spread: number, loop: Pick<Layer, 'once' | 'every'>): Staged[] => [
  {
    name: 'Pops',
    ...loop,
    bursts: COOK_OFF_TIMES.map(time => [time, 1]),
    life: [0.05, 0.1],
    size: 0.5,
    color: '#fff0c8',
    glow: 10,
    box: [[spread, spread / 2, spread], 6],
    angle: 180,
    speed: [0, 0.1],
    end: ['#ff8a30', 0],
    add: 0.2,
  },
  {
    name: 'Rounds',
    ...loop,
    bursts: COOK_OFF_TIMES.map(time => [time, 5]),
    life: [0.25, 0.6],
    size: 0.012,
    color: '#ffcf7a',
    glow: 24,
    angle: 120,
    speed: [18, 40],
    gravity: 0.3,
    add: 0.02,
  },
]

/** Sizes first, the same blast at each scale, then what makes one explosion another. */
export const EXPLOSION_SYSTEMS = {
  explosionTiny: () => boom({ s: 0.4, debris: 0.3, smoke: 0.5 }),
  explosionSmall: () => boom({ s: 1 }),
  explosionMedium: () => boom({ s: 2.5 }),
  explosionLarge: () => boom({ s: 6, skirt: DUST }),
  explosionHuge: () => boom({ s: 14, smoke: 1.3, skirt: DUST }),
  explosionNuclear: () =>
    composed([
      ...charge({ s: 30, smoke: 1.8, debris: 0.4, seconds: 10, skirt: DUST }).map((one): Layer =>
        one.name === 'Flash' ? { ...one, life: [0.4, 0.8] } : one,
      ),
      smokeOf(16, {
        name: 'Column',
        sphere: undefined,
        once: 10,
        rate: 22,
        ramp: [
          [0, 1],
          [0.5, 1],
          [1, 0],
        ],
        angle: 7,
        speed: [10, 18],
        life: [5, 8],
        opacity: 0.5,
        color: '#3a2a22',
        end: ['#8a7a6c', 0],
      }),
      {
        name: 'Cap fire',
        at: [0, 70, 0],
        once: 10,
        bursts: [[2.5, 16]],
        life: [2, 4],
        size: 12,
        color: '#ff8a30',
        opacity: 0.5,
        glow: 2.5,
        angle: 180,
        speed: [2, 9],
        end: ['#5a1a00', 0],
        add: 8,
      },
      {
        name: 'Cap smoke',
        at: [0, 75, 0],
        once: 10,
        bursts: [
          [3, 22],
          [5, 14],
        ],
        life: [6, 10],
        size: 16,
        color: '#3a2a22',
        opacity: 0.55,
        angle: 180,
        speed: [2, 8],
        push: [0.3, 0.5, 0],
        end: ['#8a7a6c', 0],
        cover: 8,
      },
    ]),
  firecracker: () =>
    boom({
      s: 0.05,
      colors: EXPLOSIVE,
      fire: 0.6,
      smoke: 0.4,
      sparks: 0.4,
      debris: 0.7,
      debrisColor: '#c8392b',
    }),
  firecrackerString: () =>
    composed([
      {
        name: 'Pops',
        every: 1.4,
        bursts: [0, 0.09, 0.2, 0.26, 0.41, 0.5, 0.62, 0.78, 0.84, 1.02, 1.1, 1.26].map(time => [
          time,
          1,
        ]),
        life: [0.03, 0.06],
        size: 0.09,
        color: '#fff1cc',
        glow: 12,
        box: [[1.2, 0, 0.1], 6],
        angle: 180,
        speed: [0, 0.05],
        end: ['#ff8a30', 0],
        add: 0.04,
      },
      sparkBurst(0.1, {
        bursts: undefined,
        rate: 120,
        box: [[1.2, 0, 0.1], 6],
        angle: 90,
        life: [0.1, 0.3],
      }),
      {
        name: 'Paper',
        rate: 22,
        life: [0.5, 1.2],
        size: 0.006,
        color: '#c8392b',
        box: [[1.2, 0, 0.1], 2],
        angle: 70,
        speed: [0.5, 2],
        gravity: 0.5,
        cover: 0.01,
      },
      puff(0.5, {
        name: 'Smoke',
        bursts: undefined,
        rate: 8,
        life: [0.7, 1.4],
        box: [[1.2, 0, 0.1], 2],
        color: '#aaa49a',
        opacity: 0.2,
        speed: [0.1, 0.4],
      }),
    ]),
  cherryBomb: () =>
    boom({
      s: 0.14,
      colors: EXPLOSIVE,
      smoke: 0.5,
      sparks: 0.6,
      debris: 0.6,
      debrisColor: '#c8392b',
    }),
  grenade: () => boom({ s: 1.4, colors: EARTH, debris: 1.4, smoke: 1.2 }),
  rocketImpact: () =>
    boom({
      s: 2.2,
      colors: EXPLOSIVE,
      debris: 1.2,
      fountain: { height: 4, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  mortarShell: () =>
    boom({
      s: 2,
      colors: SHELL,
      fire: 0.7,
      debris: 1.4,
      fountain: { height: 7, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  tankShell: () =>
    boom({
      s: 3.2,
      colors: SHELL,
      debris: 1.5,
      fountain: { height: 9, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  artilleryShell: () =>
    boom({
      s: 4.5,
      colors: SHELL,
      fire: 0.7,
      debris: 1.6,
      skirt: EARTH_DUST,
      fountain: { height: 16, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  airstrikeBomb: () =>
    boom({
      s: 11,
      colors: SHELL,
      smoke: 1.4,
      skirt: EARTH_DUST,
      fountain: { height: 30, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  heavyBomb: () =>
    boom({
      s: 22,
      colors: SHELL,
      smoke: 1.6,
      skirt: EARTH_DUST,
      fountain: { height: 60, color: DARK_EARTH, dust: EARTH_DUST, clods: 60 },
    }),
  carpetBombing: () =>
    composed(
      [-30, -18, -6, 6, 18, 30].flatMap((x, index) =>
        fired(lite(charge({ s: 5, colors: SHELL })), index + 1, index * 0.28, [x, 0, 0], {
          once: 3.5,
        }),
      ),
    ),
  artilleryBarrage: () =>
    composed(
      (
        [
          [-14, 6],
          [9, -12],
          [18, 10],
          [-6, -18],
          [2, 16],
        ] satisfies [number, number][]
      ).flatMap(([x, z], index) =>
        fired(
          charge({
            s: 3,
            colors: SHELL,
            fire: 0.5,
            sparks: 0,
            debris: 0,
            fountain: { height: 10, color: DARK_EARTH, dust: EARTH_DUST },
          }).filter(one => one.name === 'Flash' || one.name === 'Smoke' || one.name === 'Column'),
          index + 1,
          index * 1.15,
          [x, 0, z],
          { every: 6 },
        ),
      ),
    ),
  clusterMunition: () =>
    composed([
      {
        name: 'Pops',
        once: 2.5,
        bursts: [0, 0.07, 0.15, 0.2, 0.3, 0.36, 0.45, 0.5, 0.62, 0.68, 0.8, 0.92, 1, 1.18].map(
          time => [time, 1],
        ),
        life: [0.05, 0.1],
        size: 1.1,
        color: '#fff1cc',
        glow: 8,
        ...patch(20, 20, 10),
        angle: 180,
        speed: [0, 0.1],
        end: ['#ff8a30', 0],
        add: 0.4,
      },
      sparkBurst(1, {
        once: 2.5,
        bursts: undefined,
        rate: 180,
        ramp: [
          [0, 1],
          [0.5, 1],
          [0.55, 0],
          [1, 0],
        ],
        ...patch(20, 20, 6),
      }),
      puff(2.5, {
        name: 'Dust',
        once: 2.5,
        bursts: undefined,
        rate: 36,
        ramp: [
          [0, 1],
          [0.55, 1],
          [0.6, 0],
          [1, 0],
        ],
        ...patch(20, 20, 6),
        life: [1.5, 3],
        color: DUST[0],
        end: [DUST[1], 0],
      }),
    ]),
  flakBurst: () => boom({ s: 1.6, colors: FLAK, fire: 0.4, smoke: 1.2, debris: 0.8, spread: 180 }),
  airExplosion: () => boom({ s: 3, sparks: 1.2, debris: 0.8, spread: 180 }),
  mineAp: () =>
    boom({
      s: 1.2,
      colors: EARTH,
      fire: 0.5,
      debris: 1.2,
      smoke: 0.9,
      fountain: { height: 6, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  mineAt: () =>
    boom({
      s: 3.2,
      colors: EARTH,
      fire: 0.7,
      debris: 1.6,
      skirt: EARTH_DUST,
      fountain: { height: 14, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  c4Small: () => boom({ s: 1.6, colors: EXPLOSIVE, fire: 0.7, smoke: 0.8, flash: 1.3 }),
  c4Large: () => boom({ s: 4.5, colors: EXPLOSIVE, fire: 0.8, flash: 1.3, skirt: DUST }),
  breachCharge: () =>
    composed([
      flash(0.9, { once: 3, color: '#fff6e0', end: ['#ff8a30', 0] }),
      {
        name: 'Blast',
        once: 3,
        bursts: [[0, 40]],
        life: [0.1, 0.25],
        size: 0.16,
        color: '#ffc870',
        opacity: 0.85,
        glow: 6,
        dir: FORWARD,
        angle: 35,
        speed: [5, 14],
        end: ['#c8460a', 0],
        add: 0.15,
      },
      {
        name: 'Splinters',
        once: 3,
        bursts: [[0, 60]],
        life: [0.5, 1.2],
        size: 0.016,
        color: '#6a4a26',
        dir: FORWARD,
        angle: 32,
        speed: [5, 15],
        gravity: 1,
        cover: 0.01,
      },
      {
        name: 'Dust',
        once: 3,
        bursts: [
          [0.03, 22],
          [0.2, 12],
        ],
        life: [1.2, 2.6],
        size: 0.8,
        color: DUST[0],
        opacity: 0.6,
        dir: FORWARD,
        angle: 45,
        speed: [0.6, 3.5],
        push: [0, 0.15, 0],
        end: [DUST[1], 0],
        cover: 0.3,
      },
    ]),
  dynamiteStick: () => boom({ s: 1.2, colors: DYNAMITE, fire: 0.8, debris: 1.2 }),
  dynamiteBundle: () => boom({ s: 3, colors: DYNAMITE, fire: 0.9, debris: 1.6, skirt: EARTH_DUST }),
  quarryBlast: () =>
    composed(
      [-12, -6, 0, 6, 12].flatMap((x, index) => {
        const delay = index * 0.14
        const rock: Staged = {
          name: `Rock ${index + 1}`,
          at: [x, 0, 0],
          once: 4,
          bursts: [[delay, 30]],
          life: [1.2, 2.6],
          size: 0.12,
          color: '#5a5850',
          angle: 22,
          speed: [5, 12],
          gravity: 1,
          cover: 0.05,
        }
        const dust: Staged = {
          name: `Dust ${index + 1}`,
          at: [x, 0, 0],
          once: 4,
          bursts: [
            [delay + 0.03, 20],
            [delay + 0.3, 12],
          ],
          life: [2.5, 5],
          size: 2.4,
          color: '#a8a296',
          opacity: 0.5,
          angle: 28,
          speed: [1.5, 5],
          gravity: 0.1,
          end: ['#c9c6bf', 0],
          cover: 1,
        }
        return [dust, rock]
      }),
    ),
  demolitionCharges: () =>
    composed([
      ...[0, 3, 6, 9, 12, 15].flatMap((y, index): Staged[] => {
        const delay = index * 0.12
        return [
          flash(1.1, {
            name: `Charge ${index + 1}`,
            once: 3,
            bursts: [[delay, 2]],
            life: [0.05, 0.09],
            color: '#fff6e0',
          }),
          puff(6, {
            name: `Puff ${index + 1}`,
            once: 3,
            bursts: [[delay + 0.02, 12]],
            angle: 180,
            life: [1.4, 2.6],
            color: '#9a958a',
            end: ['#c9c6bf', 0],
            speed: [0.6, 2.4],
            opacity: 0.5,
          }),
        ].map((one): Staged => ({ ...one, at: [0, y, 0] }))
      }),
    ]),
  gasMainBlast: () =>
    composed(
      [-12, -6, 0, 6, 12].flatMap((x, index) =>
        fired(
          [
            {
              name: 'Jet',
              bursts: [[0, 90]],
              life: [0.5, 1.1],
              size: 0.7,
              color: '#ffc45a',
              opacity: 0.8,
              glow: 3.5,
              angle: 10,
              speed: [5, 14],
              push: [0, 2.2, 0],
              end: ['#e8420a', 0],
              add: 0.5,
            },
            {
              name: 'Smoke',
              bursts: [[0.3, 12]],
              life: [2.2, 4],
              size: 1.6,
              color: '#3a3532',
              opacity: 0.4,
              angle: 18,
              speed: [3, 7],
              end: ['#6a6864', 0],
              cover: 1,
            },
          ] satisfies Staged[],
          index + 1,
          index * 0.2,
          [x, 0, 0],
          { once: 3 },
        ),
      ),
    ),
  gasCylinder: () => boom({ s: 2.5, colors: GAS, fire: 1.2, debris: 0.6, smoke: 0.7, spread: 70 }),
  propaneTank: () => boom({ s: 5, colors: GAS, fire: 1.4, debris: 0.5, sparks: 0.5, spread: 80 }),
  fuelBarrel: () => boom({ s: 3, smoke: 1.4, spread: 50 }),
  carExplosion: () =>
    composed([...charge({ s: 4, debris: 1.6, smoke: 1.2 }), ...wreck(2, 12, 2.2)]),
  fuelTanker: () =>
    composed([
      ...charge({ s: 12, colors: OIL, fire: 1.6, smoke: 1.6, spread: 90 }),
      ...wreck(5, 14, 6),
    ]),
  refineryBlast: () =>
    composed([
      ...charge({ s: 22, colors: OIL, fire: 1.6, smoke: 1.4, spread: 90, seconds: 9, skirt: DUST }),
      ...fired(lite(charge({ s: 9, colors: OIL })), 'second', 1.6, [24, 0, 6], { once: 9 }),
      smokeOf(14, {
        ...BLACK,
        name: 'Column',
        sphere: undefined,
        at: [0, 12, 0],
        once: 9,
        rate: 8,
        opacity: 0.6,
        angle: 14,
        speed: [5, 9],
        life: [7, 11],
      }),
      flameOf(10, 160, { name: 'Burning', ...patch(18, 12, 6), once: 9, ramp: BURN_OUT }),
    ]),
  planeCrash: () =>
    composed([
      ...charge({ s: 9, debris: 2.2, smoke: 1.4, skirt: DUST }),
      {
        name: 'Burning debris',
        once: 4,
        bursts: [[0.03, 26]],
        life: [1.8, 3.4],
        size: 0.32,
        color: '#ffb347',
        opacity: 0.85,
        glow: 5,
        angle: 60,
        speed: [8, 22],
        gravity: 1,
        end: ['#b81e00', 0],
        add: 0.2,
      },
      ...wreck(3, 12, 4),
    ]),
  ammoCookOff: () =>
    composed([
      smokeOf(1.6, { ...BLACK, at: [0, 1, 0], rate: 10, opacity: 0.32 }),
      flameOf(0.8, 40, patch(2, 2, 3)),
      ...cookOff(2, { every: 6 }),
    ]),
  ammoDepot: () =>
    composed([
      ...charge({ s: 10, colors: OIL, fire: 1.2, seconds: 8, skirt: DUST }),
      ...cookOff(10, { once: 8 }),
    ]),
  chainReaction: () =>
    composed(
      [-12, -6, 0, 6, 12].flatMap((x, index) =>
        fired(lite(charge({ s: 2.2 })), index + 1, index * 0.32, [x, 0, 0], { once: 3 }),
      ),
    ),
  groundShock: () =>
    boom({
      s: 4,
      colors: { ...EARTH, smoke: DUST },
      fire: 0,
      flash: 0,
      sparks: 0,
      smoke: 0.2,
      debris: 0.6,
      skirt: DUST,
    }),
  dirtBlastSmall: () =>
    boom({
      s: 0.9,
      colors: EARTH,
      fire: 0.6,
      debris: 2,
      fountain: { height: 3.5, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  dirtBlast: () =>
    boom({
      s: 2.2,
      colors: EARTH,
      debris: 2.4,
      smoke: 1.6,
      fountain: { height: 7, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  dirtBlastLarge: () =>
    boom({
      s: 5,
      colors: EARTH,
      debris: 2.4,
      smoke: 1.6,
      skirt: EARTH_DUST,
      fountain: { height: 16, color: DARK_EARTH, dust: EARTH_DUST },
    }),
  undergroundBlast: () =>
    boom({
      s: 3,
      colors: EARTH,
      fire: 0,
      flash: 0,
      sparks: 0,
      debris: 3,
      skirt: EARTH_DUST,
      fountain: { height: 9, color: DARK_EARTH, dust: EARTH_DUST, angle: 24 },
    }),
  mudBlast: () => groundBurst(2, 6, MUD, '#2a2016', { smoke: 0.4, debris: 2 }),
  rockBlast: () =>
    boom({
      s: 2.5,
      colors: ROCK,
      fire: 0.6,
      debris: 2.6,
      debrisColor: '#5a5850',
      fountain: { height: 8, color: '#5a5850', dust: ['#6e6c66', '#a8a69e'], clods: 50 },
    }),
  waterBlastSmall: () => waterBurst(1, 4),
  waterBlast: () => waterBurst(2.4, 9),
  waterBlastLarge: () => waterBurst(6, 24),
  depthCharge: () =>
    composed([
      {
        name: 'Dome',
        once: 5,
        bursts: [[0, 32]],
        life: [0.8, 1.6],
        size: 1.1,
        color: '#eef6fc',
        opacity: 0.7,
        angle: 50,
        speed: [3, 7],
        gravity: 1,
        end: ['#cfe0ee', 0],
        cover: 0.6,
      },
      ...fired(
        thrownUp(
          { height: 22, color: '#e4f2ff', dust: ['#dfeaf2', '#f2f7fa'], angle: 11, clods: 70 },
          1,
        ),
        'late',
        0.28,
        [0, 0, 0],
        { once: 5 },
      ),
      ...skirtOf(['#e4eef4', '#ffffff'], 4, 1.6).map((one): Staged => ({ ...one, once: 5 })),
    ]),
  torpedoHit: () =>
    composed([
      ...charge({ s: 4, colors: OIL, fire: 0.7, debris: 1.2, spread: 90 }),
      ...fired(
        thrownUp(
          { height: 20, color: '#e4f2ff', dust: ['#dfeaf2', '#f2f7fa'], angle: 11, clods: 70 },
          1,
        ),
        'water',
        0.03,
        [0, 0, 0],
        { once: 4 },
      ),
    ]),
  snowBurstSmall: () => groundBurst(1, 3, SNOW, '#ffffff'),
  snowBurst: () => groundBurst(2.4, 8, SNOW, '#ffffff', { debris: 1.6 }),
  snowBurstLarge: () => groundBurst(6, 20, SNOW, '#ffffff', { debris: 1.6 }),
  sandBurstSmall: () => groundBurst(1, 3, SAND, '#cdb27a', { flash: 0.5 }),
  sandBurst: () => groundBurst(2.4, 8, SAND, '#cdb27a', { flash: 0.5, debris: 1.6 }),
  sandBurstLarge: () => groundBurst(6, 20, SAND, '#cdb27a', { flash: 0.5, debris: 1.6 }),
  boilerBurst: () =>
    composed([
      ...charge({
        s: 3,
        colors: STEAM,
        fire: 0,
        flash: 0.3,
        sparks: 0.4,
        debris: 1.6,
        debrisColor: '#3a3a3a',
        smoke: 1.6,
      }),
      {
        name: 'Steam jet',
        once: 2.6,
        rate: 140,
        ramp: BURN_OUT,
        life: [0.5, 1.1],
        size: 0.5,
        color: '#eef3f6',
        opacity: 0.4,
        angle: 22,
        speed: [7, 14],
        end: ['#ffffff', 0],
        cover: 0.3,
      },
    ]),
  poleTransformer: () =>
    composed([
      flash(1.6, {
        once: 1.6,
        bursts: [
          [0, 3],
          [0.18, 2],
          [0.42, 3],
        ],
        color: '#bff0e8',
        end: ['#2a7bff', 0],
        life: [0.05, 0.11],
      }),
      sparkBurst(1.2, {
        once: 1.6,
        bursts: [
          [0, 70],
          [0.18, 30],
          [0.42, 50],
        ],
        color: '#d8f8ff',
        end: ['#ff8a30', 0],
        angle: 180,
        gravity: 1,
        life: [0.5, 1.6],
        speed: [1, 5],
      }),
      puff(1.2, {
        once: 1.6,
        bursts: [[0.45, 12]],
        color: '#3a3836',
        opacity: 0.35,
        life: [1.2, 2.4],
        end: ['#77736d', 0],
      }),
    ]),
  transformerBlast: () =>
    composed([
      flash(3, {
        name: 'Arc flash',
        once: 10,
        bursts: [
          [0, 3],
          [0.25, 3],
          [0.5, 4],
        ],
        color: '#bff0e8',
        end: ['#2a7bff', 0],
        life: [0.06, 0.13],
      }),
      sparkBurst(2.2, {
        name: 'Arc sparks',
        once: 10,
        bursts: [
          [0, 80],
          [0.25, 50],
          [0.5, 80],
        ],
        color: '#d8f8ff',
        end: ['#ff8a30', 0],
        angle: 180,
        life: [0.5, 1.4],
      }),
      ...fired(lite(charge({ s: 2.5, colors: OIL })), 'oil', 0.6, [0, 0, 0], { once: 10 }),
      smokeOf(2.4, {
        ...BLACK,
        name: 'Oil smoke',
        at: [0, 2, 0],
        once: 10,
        rate: 10,
        ramp: BURN_OUT,
      }),
      flameOf(1.6, 70, { name: 'Oil fire', once: 10, ramp: BURN_OUT }),
    ]),
  electricBlast: () =>
    composed([
      flash(1.6, { once: 1.2, color: '#d8f0ff', end: ['#3a7bff', 0] }),
      sparkBurst(2, {
        once: 1.2,
        bursts: [
          [0, 80],
          [0.08, 40],
        ],
        color: '#bfe4ff',
        end: ['#2a5bff', 0],
        angle: 180,
        gravity: 0.2,
        life: [0.1, 0.45],
        speed: [4, 12],
      }),
    ]),
  empBurst: () =>
    composed([
      ...charge({
        s: 2,
        colors: ELECTRIC,
        fire: 0.4,
        smoke: 0,
        debris: 0,
        flash: 1.6,
        sparks: 0,
        spread: 180,
      }),
      sparkBurst(2.4, {
        once: 2,
        bursts: [
          [0, 120],
          [0.1, 60],
        ],
        color: '#bfe4ff',
        end: ['#2a5bff', 0],
        angle: 180,
        gravity: 0.05,
        life: [0.3, 0.9],
        speed: [5, 16],
      }),
    ]),
  plasmaSmall: () => boom({ s: 0.8, colors: PLASMA, debris: 0, spread: 180 }),
  plasmaExplosion: () => boom({ s: 2, colors: PLASMA, debris: 0, spread: 180 }),
  plasmaLarge: () => boom({ s: 6, colors: PLASMA, debris: 0, spread: 180 }),
  antimatterBlast: () =>
    boom({
      s: 4,
      colors: ANTIMATTER,
      fire: 1.2,
      flash: 1.6,
      debris: 0,
      spread: 180,
    }),
  reactorBlast: () =>
    composed([
      ...charge({ s: 7, colors: REACTOR, fire: 1.2, debris: 0.6, seconds: 8, skirt: DUST }),
      smokeOf(5, {
        name: 'Column',
        sphere: undefined,
        once: 8,
        rate: 8,
        ramp: BURN_OUT,
        opacity: 0.35,
        angle: 10,
        speed: [4, 8],
        life: [4, 7],
        color: REACTOR.smoke[0],
        end: [REACTOR.smoke[1], 0],
      }),
    ]),
  spaceExplosion: () => boom({ s: 3, fire: 0.7, smoke: 0.3, spread: 180, weightless: true }),
  starshipBlast: () =>
    composed(
      [-24, -8, 8, 24].flatMap((x, index) =>
        fired(
          lite(charge({ s: 3 + index, fire: 0.7, smoke: 0.3, spread: 180, weightless: true })),
          index + 1,
          index * 0.45,
          [x, 0, 0],
          { once: 4 },
        ),
      ),
    ),
  toxicExplosion: () => boom({ s: 2, colors: POISON, debris: 0, smoke: 1.5 }),
  smokeBomb: () =>
    composed([
      puff(5, {
        once: 6,
        bursts: [[0, 44]],
        speed: [0.3, 1.2],
        opacity: 0.6,
        life: [2.5, 5],
        color: '#8b8f93',
        end: ['#b9bdc0', 0],
      }),
      flash(0.3, { once: 6, bursts: [[0, 1]], life: [0.05, 0.08] }),
    ]),
  flashBang: () =>
    composed([
      flash(3, { once: 1.5, color: '#ffffff', glow: 20, life: [0.12, 0.25], end: ['#bcd8ff', 0] }),
      sparkBurst(1, {
        once: 1.5,
        bursts: [[0, 40]],
        color: '#ffffff',
        end: ['#bcd8ff', 0],
        angle: 180,
      }),
      puff(1, { once: 1.5, opacity: 0.25, life: [0.8, 1.6] }),
    ]),
  cartoonBoom: () => composed(toon(1, 1)),
  cartoonBomb: () => composed(toon(2.4, 1.6)),
}
