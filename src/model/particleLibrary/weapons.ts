import type { Vec3 } from '@/model/level'
import { composed, fired, type Staged } from './fireAndBlasts'
import type { Layer } from './recipes'
import {
  EARTH_GRAVITY,
  firing,
  flash,
  impact,
  muzzle,
  plume,
  puff,
  root,
  sparkBurst,
  BACK,
  FORWARD,
  tintable,
} from './recipes'

const SIDE_PORTS: readonly Vec3[] = [
  [1, 0, -0.15],
  [-1, 0, -0.15],
]
const UP_PORTS: readonly Vec3[] = [
  [0.35, 1, 0],
  [-0.35, 1, 0],
]
const PRONGS: readonly Vec3[] = [
  [1, 0, 0.5],
  [-1, 0, 0.5],
  [0, 1, 0.5],
  [0, -1, 0.5],
]

type Ports = { every?: number; count?: number }

/** Gas leaving sideways through a brake's ports, one jet each way. */
const ports = (s: number, ways: readonly Vec3[], { every, count = 8 }: Ports = {}): Layer[] =>
  ways.map((dir, index) => ({
    name: `Port ${index + 1}`,
    ...firing(every),
    bursts: [[0, count]],
    life: [0.02, 0.05],
    size: 0.022 * s,
    color: '#ffd890',
    glow: 12,
    dir,
    angle: 12,
    speed: [3 * s, 9 * s],
    end: ['#ff6a10', 0],
    add: 0.02,
  }))

/** A revolver's flash at the gap behind its barrel, `barrel` metres back from the muzzle. */
const cylinderGap = (s: number, barrel: number): Staged[] =>
  ports(
    s,
    [
      [1, 0, 0],
      [-1, 0, 0],
    ],
    { count: 5 },
  ).map(one => ({ ...one, at: [0, 0, -barrel] }))

/** Unburnt powder flung out of a short barrel. */
const grains = (s: number, count = 30): Layer =>
  sparkBurst(s, {
    name: 'Burning grains',
    once: 0.8,
    bursts: [[0, count]],
    life: [0.12, 0.4],
    size: 0.006 * root(s),
    dir: FORWARD,
    angle: 14,
    speed: [4 * root(s), 14 * root(s)],
    gravity: 0.6,
  })

/** A gun's fire too wide for a few tongues: a tank's, a field gun's. */
const gunFireball = (s: number): Layer => ({
  name: 'Fireball',
  once: 0.8,
  bursts: [[0, 14]],
  life: [0.06, 0.14],
  size: 0.055 * s,
  color: '#ffd890',
  opacity: 0.85,
  glow: 10,
  dir: FORWARD,
  angle: 22,
  speed: [0.6 * s, 2.2 * s],
  end: ['#ff5a10', 0],
  add: 0.05 * s,
})

/** The cloud a big gun's blast raises around its muzzle. */
const blastCloud = (s: number): Layer =>
  puff(0.45 * s, {
    name: 'Blast cloud',
    once: 0.8,
    bursts: [[0, 20]],
    dir: FORWARD,
    angle: 80,
    speed: [0.18 * s, 0.8 * s],
    life: [1.5, 3],
    color: '#7a7268',
    end: ['#a89f8f', 0],
  })

/** Black powder: a dull flame, burning grains, and a white cloud that hides the shooter. */
const blackPowder = (s: number): Staged[] => {
  const once = 4 + root(s)
  return [
    ...muzzle({ s, tongues: 30, angle: 10, smoke: 0, color: '#ffc870', end: '#ff5a10' }),
    grains(s, 40),
    {
      name: 'White cloud',
      once,
      bursts: [[0.01, 14]],
      life: [1.6, 3.5],
      size: 0.16 * s,
      color: '#d8d6d0',
      opacity: 0.5,
      dir: FORWARD,
      angle: 24,
      speed: [0.6 * root(s), 3.2 * root(s)],
      push: [0.1, 0.18, 0],
      end: ['#efeee9', 0],
      cover: 0.1 * s,
    },
    {
      name: 'Hanging cloud',
      once,
      bursts: [[0.12, 10]],
      life: [3, 6],
      size: 0.24 * s,
      color: '#d8d6d0',
      opacity: 0.3,
      dir: FORWARD,
      angle: 30,
      speed: [0.2 * root(s), root(s)],
      push: [0.1, 0.12, 0],
      end: ['#efeee9', 0],
      cover: 0.15 * s,
    },
  ]
}

/** The same shot at each of `times`, the whole repeating every `every` seconds. */
const shots = (times: readonly number[], every: number, layers: readonly Layer[]): Layer[] =>
  layers.map(one => ({
    ...one,
    once: undefined,
    every,
    bursts: times.flatMap(time =>
      (one.bursts ?? []).map(([at, count]): readonly [number, number] => [at + time, count]),
    ),
  }))

/** One round per burst, its discs at near speeds drawing out a streak as they fly. */
const tracer = (color: string, over: Partial<Staged> = {}): Staged => ({
  name: 'Tracers',
  every: 0.1,
  bursts: [[0, 6]],
  life: [0.45, 0.55],
  size: 0.014,
  color,
  glow: 30,
  dir: FORWARD,
  angle: 0.1,
  speed: [116, 130],
  add: 0.02,
  ...over,
})

/** A motor's fire, thrown back along -Z: the projectile flies along +Z. */
const exhaust = (size: number, rate: number, over: Partial<Layer> = {}): Layer => ({
  name: 'Exhaust',
  rate,
  life: [0.1, 0.25],
  size,
  color: '#ffe4a8',
  opacity: 0.9,
  glow: 10,
  dir: BACK,
  angle: 5,
  speed: [10, 16],
  end: ['#ff5a10', 0],
  add: 0.06,
  ...over,
})

const trailOf = (s: number, over: Partial<Layer>): Layer =>
  plume(s, { name: 'Trail', sphere: undefined, dir: BACK, ...over })

/** What a gun leaves in the air, along +Z (the actor's barrel). */
export const WEAPON_SYSTEMS = {
  muzzleDerringer: () => composed(muzzle({ s: 0.7, tongues: 10, angle: 14, smoke: 0.8 })),
  muzzlePistol: () => composed(muzzle({ s: 1 })),
  muzzleSilenced: () =>
    composed(muzzle({ s: 0.5, tongues: 4, color: '#ffe6c0', end: '#ffb060', smoke: 1.4 })),
  muzzleRevolver: () =>
    composed([
      ...muzzle({ s: 1.25, tongues: 20, angle: 11, smoke: 1.4 }),
      ...cylinderGap(0.8, 0.12),
    ]),
  muzzleMagnum: () =>
    composed([
      ...muzzle({ s: 1.8, tongues: 28, angle: 12, smoke: 1.6 }),
      ...cylinderGap(1.3, 0.16),
    ]),
  muzzleMachinePistol: () => composed(muzzle({ s: 0.9, tongues: 10, every: 0.055, smoke: 0.3 })),
  muzzleCompensator: () =>
    composed([...muzzle({ s: 1, tongues: 10, angle: 7 }), ...ports(1, UP_PORTS)]),
  muzzleSmg: () => composed(muzzle({ s: 1, tongues: 12, every: 0.09, smoke: 0.4 })),
  muzzleCarbine: () => composed(muzzle({ s: 1.25, tongues: 18, angle: 8 })),
  muzzleRifle: () => composed(muzzle({ s: 1.5, tongues: 22, angle: 7 })),
  muzzleAssault: () => composed(muzzle({ s: 1.4, tongues: 18, angle: 8, every: 0.12, smoke: 0.5 })),
  muzzleBurstFire: () =>
    composed(shots([0, 0.075, 0.15], 1.1, muzzle({ s: 1.4, tongues: 18, angle: 8, smoke: 0.6 }))),
  muzzleSilencedRifle: () =>
    composed(
      muzzle({ s: 0.65, tongues: 5, angle: 6, color: '#ffe6c0', end: '#ffb060', smoke: 1.6 }),
    ),
  muzzleFlashHider: () =>
    composed([
      ...muzzle({ s: 0.8, tongues: 6, angle: 18, smoke: 0.6, color: '#ffe6c0', end: '#ff9a40' }),
      ...ports(0.8, PRONGS, { count: 4 }),
    ]),
  muzzleBrake: () =>
    composed([...muzzle({ s: 1.2, tongues: 10, angle: 5, smoke: 0.8 }), ...ports(1.4, SIDE_PORTS)]),
  muzzleDmr: () => composed(muzzle({ s: 1.8, tongues: 24, angle: 6, smoke: 1.2 })),
  muzzleSniper: () => composed(muzzle({ s: 2.8, tongues: 26, angle: 5, smoke: 2.4 })),
  muzzleSniperBrake: () =>
    composed([
      ...muzzle({ s: 2.2, tongues: 14, angle: 4, smoke: 1 }),
      ...ports(3.2, SIDE_PORTS, { count: 12 }),
      puff(1, {
        name: 'Kicked dust',
        once: 1.2,
        bursts: [[0.01, 14]],
        dir: [0, -0.35, 1],
        angle: 70,
        life: [0.6, 1.4],
        speed: [0.6, 2.6],
        color: '#a89f8f',
        opacity: 0.3,
      }),
    ]),
  muzzleLmg: () => composed(muzzle({ s: 1.5, tongues: 20, angle: 8, every: 0.08, smoke: 0.5 })),
  muzzleHmg: () =>
    composed([
      ...muzzle({ s: 2.6, tongues: 26, angle: 7, every: 0.12, smoke: 0.6 }),
      ...ports(2.4, SIDE_PORTS, { every: 0.12 }),
    ]),
  muzzleMinigun: () => composed(muzzle({ s: 1.2, tongues: 12, every: 0.04, smoke: 0.3 })),
  muzzleAutocannon: () =>
    composed([
      ...muzzle({ s: 5, tongues: 30, angle: 8, every: 0.2, smoke: 0.6 }),
      ...ports(4.5, SIDE_PORTS, { every: 0.2 }),
    ]),
  muzzleShotgun: () => composed(muzzle({ s: 2.2, tongues: 34, angle: 14, smoke: 2 })),
  muzzleShotgunAuto: () =>
    composed(muzzle({ s: 2, tongues: 28, angle: 14, every: 0.28, smoke: 1 })),
  muzzleSawedOff: () =>
    composed([...muzzle({ s: 2.6, tongues: 44, angle: 22, smoke: 2.4 }), grains(0.8)]),
  muzzleDoubleBarrel: () =>
    composed([
      ...fired(muzzle({ s: 2, tongues: 28, angle: 13, smoke: 1.2 }), 'left', 0, [-0.018, 0, 0], {
        once: 0.8,
      }),
      ...fired(muzzle({ s: 2, tongues: 28, angle: 13, smoke: 1.2 }), 'right', 0, [0.018, 0, 0], {
        once: 0.8,
      }),
    ]),
  muzzleFlintlock: () =>
    composed([
      {
        name: 'Pan flash',
        at: [0, 0.03, -0.22],
        once: 3,
        bursts: [[0, 3]],
        life: [0.03, 0.07],
        size: 0.04,
        color: '#ffc870',
        glow: 12,
        angle: 40,
        speed: [0, 0.3],
        end: ['#ff5a10', 0],
        add: 0.02,
      },
      {
        name: 'Pan smoke',
        at: [0, 0.03, -0.22],
        once: 3,
        bursts: [[0, 6]],
        life: [0.6, 1.4],
        size: 0.05,
        color: '#d8d6d0',
        opacity: 0.35,
        angle: 30,
        speed: [0.2, 0.7],
        end: ['#efeee9', 0],
        cover: 0.03,
      },
      ...fired(blackPowder(1.4), 'charge', 0.06, [0, 0, 0], { once: 3 }),
    ]),
  muzzleMusket: () => composed(blackPowder(2.4)),
  muzzleCannon: () => composed(blackPowder(12)),
  muzzleTank: () =>
    composed([
      ...muzzle({ s: 11, tongues: 40, angle: 9, smoke: 0 }),
      gunFireball(11),
      blastCloud(11),
    ]),
  muzzleHowitzer: () =>
    composed([
      ...muzzle({ s: 13, tongues: 40, angle: 9, smoke: 0 }),
      ...ports(12, SIDE_PORTS, { count: 16 }),
      gunFireball(13),
      blastCloud(16),
    ]),
  muzzleMortar: () =>
    composed([
      ...muzzle({ s: 3.2, tongues: 18, angle: 8, smoke: 0 }),
      puff(2.2, {
        name: 'Blast cloud',
        once: 2,
        bursts: [[0, 14]],
        dir: FORWARD,
        angle: 20,
        speed: [1, 6],
        life: [1, 2.4],
        color: '#a8a296',
        end: ['#c9c6bf', 0],
      }),
    ]),
  muzzleGrenadeLauncher: () =>
    composed(muzzle({ s: 1.2, tongues: 8, angle: 12, color: '#ffc27a', smoke: 3 })),
  rpgBackblast: () =>
    composed([
      ...muzzle({ s: 1.2, tongues: 8, angle: 12, smoke: 1 }),
      {
        name: 'Back fire',
        at: [0, 0, -1],
        once: 2,
        bursts: [[0, 40]],
        life: [0.06, 0.16],
        size: 0.12,
        color: '#ffe4a8',
        opacity: 0.85,
        glow: 8,
        dir: BACK,
        angle: 14,
        speed: [10, 26],
        end: ['#ff5a10', 0],
        add: 0.1,
      },
      {
        name: 'Back cloud',
        at: [0, 0, -1],
        once: 2,
        bursts: [
          [0.01, 22],
          [0.08, 12],
        ],
        life: [1, 2.4],
        size: 0.42,
        color: '#a8a296',
        opacity: 0.5,
        dir: BACK,
        angle: 24,
        speed: [2, 11],
        push: [0, 0.2, 0],
        end: ['#c9c6bf', 0],
        cover: 0.3,
      },
    ]),
  muzzlePlasma: () => composed(muzzle({ s: 1.4, color: '#9fdcff', end: '#2a4bff', smoke: 0 })),
  muzzleLaser: () =>
    composed(muzzle({ s: 0.9, tongues: 8, angle: 2, color: '#ff8a8a', end: '#ff1020', smoke: 0 })),
  muzzlePulse: () =>
    composed(
      muzzle({
        s: 1.1,
        tongues: 10,
        angle: 4,
        color: '#7afff0',
        end: '#0a6aff',
        smoke: 0,
        every: 0.16,
      }),
    ),
  muzzleBlaster: () =>
    composed(
      muzzle({ s: 1.2, tongues: 10, angle: 5, color: '#ff4a3a', smoke: 0, every: 0.3 }).map(
        (one): Staged => ({ ...one, linkColor: 'Color', linkEnd: 'Color' }),
      ),
      tintable('#ff4a3a'),
    ),
  muzzleRailgun: () =>
    composed([
      ...muzzle({ s: 2.2, tongues: 40, angle: 1, color: '#d8f0ff', end: '#2a5bff', smoke: 0 }),
      {
        name: 'Streak',
        once: 1.4,
        bursts: [[0, 60]],
        life: [0.24, 0.3],
        size: 0.01,
        color: '#bfe4ff',
        glow: 30,
        dir: FORWARD,
        angle: 0.1,
        speed: [40, 320],
        add: 0.02,
      },
      sparkBurst(1, {
        name: 'Ions',
        once: 1.4,
        bursts: [[0, 40]],
        color: '#bfe4ff',
        end: ['#2a5bff', 0],
        dir: FORWARD,
        angle: 60,
        gravity: 0.1,
        life: [0.2, 0.6],
      }),
    ]),
  tracerFire: () => composed([tracer('#ffcf7a')]),
  tracerRed: () => composed([tracer('#ff3a2a')]),
  tracerGreen: () => composed([tracer('#4aff6a')]),
  tracerWhite: () => composed([tracer('#f4f6ff')]),
  tracerColor: () => composed([tracer('#3ac8ff', { linkColor: 'Color' })], tintable('#3ac8ff')),
  tracerMinigun: () =>
    composed([tracer('#ffb060', { every: 0.03, bursts: [[0, 3]], size: 0.012 })]),
  flakTracers: () =>
    composed([
      tracer('#ffb060', {
        every: 0.08,
        bursts: [[0, 2]],
        size: 0.05,
        angle: 3,
        speed: [200, 220],
        life: [1.4, 1.8],
      }),
    ]),
  laserBeam: () =>
    composed(
      [
        {
          name: 'Beam',
          rate: 3000,
          life: [0.16, 0.2],
          size: 0.02,
          color: '#ff2030',
          opacity: 0.8,
          glow: 14,
          dir: FORWARD,
          speed: [5, 220],
          add: 0.02,
          linkColor: 'Color',
        },
        {
          name: 'Heart',
          rate: 1500,
          life: [0.16, 0.2],
          size: 0.008,
          color: '#fff0f0',
          glow: 20,
          dir: FORWARD,
          speed: [5, 220],
          add: 0.01,
        },
      ],
      tintable('#ff2030'),
    ),
  blasterBolt: () =>
    composed(
      [
        {
          name: 'Bolt',
          every: 0.3,
          bursts: [[0, 10]],
          life: [0.9, 1],
          size: 0.022,
          color: '#ff3a2a',
          glow: 30,
          dir: FORWARD,
          angle: 0.1,
          speed: [50, 60],
          add: 0.02,
          linkColor: 'Color',
        },
      ],
      tintable('#ff3a2a'),
    ),
  plasmaBolt: () =>
    composed(
      [
        {
          name: 'Tail',
          every: 0.5,
          bursts: [[0, 10]],
          life: [0.95, 1],
          size: 0.03,
          color: '#4aa8ff',
          opacity: 0.5,
          glow: 14,
          dir: FORWARD,
          angle: 0.15,
          speed: [32, 40],
          add: 0.03,
          linkColor: 'Color',
        },
        {
          name: 'Bolt',
          every: 0.5,
          bursts: [[0, 1]],
          life: [1, 1],
          size: 0.06,
          color: '#4aa8ff',
          glow: 24,
          dir: FORWARD,
          speed: [40, 40],
          add: 0.05,
          linkColor: 'Color',
        },
        {
          name: 'Heart',
          every: 0.5,
          bursts: [[0, 1]],
          life: [1, 1],
          size: 0.028,
          color: '#f0faff',
          glow: 30,
          dir: FORWARD,
          speed: [40, 40],
          add: 0.03,
        },
      ],
      tintable('#4aa8ff'),
    ),
  rocketExhaust: () =>
    composed([
      exhaust(0.06, 260),
      trailOf(0.5, { rate: 40, angle: 8, speed: [1, 3], opacity: 0.25, life: [1.5, 3] }),
    ]),
  missileTrail: () =>
    composed([
      trailOf(0.8, {
        rate: 70,
        angle: 4,
        speed: [2, 6],
        opacity: 0.45,
        life: [3, 6],
        color: '#d8d8d4',
        end: ['#f0f0ec', 0],
        push: [0.05, 0.1, 0],
      }),
      exhaust(0.05, 300),
    ]),
  rpgTrail: () =>
    composed([
      trailOf(0.35, {
        rate: 50,
        angle: 6,
        speed: [2, 5],
        opacity: 0.35,
        life: [1.2, 2.4],
        color: '#8e8a84',
      }),
      exhaust(0.04, 180, { life: [0.06, 0.16] }),
    ]),
  smokeTrailWhite: () =>
    composed([
      trailOf(0.6, {
        rate: 40,
        angle: 3,
        speed: [0.5, 2],
        opacity: 0.4,
        life: [4, 8],
        color: '#e8ecf0',
        end: ['#ffffff', 0],
        push: [0.02, 0.02, 0],
      }),
    ]),
  smokeTrailBlack: () =>
    composed([
      trailOf(1.4, {
        rate: 30,
        angle: 8,
        speed: [1, 3],
        opacity: 0.55,
        life: [3, 6],
        color: '#141312',
        end: ['#55524e', 0],
      }),
      exhaust(0.14, 120, {
        name: 'Fire',
        life: [0.2, 0.5],
        color: '#ff8c2e',
        opacity: 0.8,
        glow: 5,
        angle: 12,
        speed: [1, 3],
        end: ['#ff2000', 0],
        add: 0.15,
      }),
    ]),
  decoyFlares: () =>
    composed([
      {
        name: 'Wake',
        once: 4,
        rate: 80,
        ramp: [
          [0, 1],
          [0.7, 0.6],
          [1, 0],
        ],
        life: [1.5, 3],
        size: 0.18,
        color: '#e8e8e4',
        opacity: 0.22,
        dir: [0, -0.5, -1],
        angle: 50,
        speed: [6, 26],
        gravity: 0.2,
        end: ['#ffffff', 0],
        cover: 0.1,
      },
      {
        name: 'Flares',
        once: 4,
        bursts: [
          [0, 4],
          [0.3, 4],
          [0.6, 4],
        ],
        life: [2.5, 4],
        size: 0.08,
        color: '#fff4d8',
        glow: 30,
        dir: [0, -0.5, -1],
        angle: 50,
        speed: [15, 30],
        gravity: 0.25,
        add: 0.05,
      },
    ]),
  torpedoBubbles: () =>
    composed([
      {
        name: 'Haze',
        rate: 16,
        life: [1.5, 3],
        size: 0.25,
        color: '#dff2ff',
        opacity: 0.08,
        dir: BACK,
        angle: 12,
        speed: [0.4, 1.4],
        end: ['#ffffff', 0],
        cover: 0.2,
      },
      {
        name: 'Bubbles',
        rate: 120,
        life: [1, 2.2],
        size: 0.02,
        color: '#dff2ff',
        opacity: 0.6,
        dir: BACK,
        angle: 14,
        speed: [1, 3],
        push: [0, 1.2, 0],
        end: ['#ffffff', 0],
        cover: 0.02,
      },
    ]),
  barrelSmoke: () =>
    composed([
      {
        name: 'Wisp',
        rate: 14,
        life: [1, 2.5],
        size: 0.012,
        color: '#b9b6b0',
        opacity: 0.14,
        angle: 8,
        speed: [0.08, 0.2],
        push: [0.03, 0.22, 0],
        end: ['#d2d0cb', 0],
        cover: 0.01,
      },
    ]),
  gunSmokeCloud: () =>
    composed([
      {
        name: 'Cloud',
        rate: 12,
        box: [[3, 0.5, 3], 5],
        life: [4, 8],
        size: 0.7,
        color: '#b9b6b0',
        opacity: 0.1,
        angle: 180,
        speed: [0.02, 0.1],
        push: [0.03, 0.02, 0],
        end: ['#d2d0cb', 0],
        cover: 0.5,
      },
    ]),
  shellCasings: () =>
    composed([
      {
        name: 'Casings',
        every: 0.12,
        bursts: [[0, 1]],
        life: [0.6, 1],
        size: 0.007,
        color: '#d8b04a',
        glow: 1.4,
        dir: [1, 0.7, -0.2],
        angle: 12,
        speed: [1.8, 3],
        gravity: 1,
        cover: 0.01,
      },
    ]),
  shotgunShells: () =>
    composed([
      {
        name: 'Shells',
        every: 0.8,
        bursts: [[0, 1]],
        life: [0.7, 1],
        size: 0.012,
        color: '#a8281e',
        glow: 1.2,
        dir: [1, 0.8, -0.2],
        angle: 8,
        speed: [1.6, 2.4],
        gravity: 1,
        cover: 0.01,
      },
    ]),
  smokeGrenade: () =>
    composed([
      plume(1.2, { rate: 34, speed: [0.8, 1.6], opacity: 0.5, life: [4, 7], color: '#a9adb0' }),
    ]),
  smokeGrenadeColor: () =>
    composed(
      [
        plume(1.2, {
          rate: 34,
          speed: [0.8, 1.6],
          opacity: 0.55,
          life: [4, 7],
          color: '#d44a2a',
          end: ['#e88a6a', 0],
          linkColor: 'Color',
        }),
      ],
      tintable('#d44a2a'),
    ),
  tearGas: () =>
    composed([
      plume(0.9, {
        rate: 26,
        angle: 50,
        speed: [0.1, 0.4],
        opacity: 0.4,
        life: [3.5, 6],
        color: '#d8d6c0',
        end: ['#ecebdc', 0],
        push: [0.25, 0.04, 0],
      }),
    ]),
  signalFlare: () =>
    composed(
      [
        {
          name: 'Flame',
          rate: 170,
          life: [0.12, 0.3],
          size: 0.05,
          color: '#ff5040',
          glow: 12,
          angle: 12,
          speed: [0.4, 1],
          end: ['#a00a0a', 0],
          add: 0.05,
          linkColor: 'Color',
        },
        sparkBurst(0.4, {
          bursts: undefined,
          rate: 30,
          color: '#ffb0a0',
          end: ['#ff2010', 0],
          angle: 40,
        }),
        plume(0.45, { rate: 12, color: '#c8b0ac', opacity: 0.25, speed: [0.8, 1.4] }),
      ],
      tintable('#ff5040'),
    ),
  flareGunShot: () =>
    composed(
      [
        {
          name: 'Wake',
          once: 6,
          rate: 50,
          ramp: [
            [0, 1],
            [0.8, 1],
            [1, 0],
          ],
          life: [1.5, 3],
          size: 0.05,
          color: '#c8b0ac',
          opacity: 0.2,
          dir: FORWARD,
          angle: 1.5,
          speed: [2, 34],
          gravity: 0.2,
          end: ['#e8dcd8', 0],
          cover: 0.05,
        },
        {
          name: 'Ball',
          once: 6,
          bursts: [[0, 1]],
          life: [5, 6],
          size: 0.09,
          color: '#ff5040',
          glow: 40,
          dir: FORWARD,
          speed: [35, 38],
          gravity: 0.25,
          add: 0.05,
          linkColor: 'Color',
        },
        ...muzzle({ s: 1, tongues: 8, angle: 10, color: '#ffc27a', smoke: 2 }),
      ],
      tintable('#ff5040'),
    ),
  illuminationFlare: () =>
    composed([
      plume(0.8, { rate: 16, opacity: 0.3, life: [3, 6], color: '#d8d8d4', sphere: undefined }),
      {
        name: 'Flame',
        rate: 120,
        life: [0.1, 0.25],
        size: 0.18,
        color: '#fff8e8',
        glow: 12,
        angle: 30,
        speed: [0.3, 1],
        end: ['#ffd890', 0],
        add: 0.1,
      },
      sparkBurst(0.8, {
        bursts: undefined,
        rate: 40,
        color: '#fff4d8',
        end: ['#ff8a30', 0],
        angle: 180,
        life: [0.5, 1.6],
        speed: [0.3, 1.4],
      }),
    ]),
}

/** A large calibre's hit, this many times a small one's. */
const LARGE = 2.4

type Surface = {
  /** What is thrown up, born and at death. */
  cloud?: readonly [string, string]
  /** How long that cloud hangs, 1 the usual. */
  hang?: number
  sparks?: number
  chips?: {
    count: number
    color: string
    size?: number
    /** A share of the Earth's gravity: leaves flutter, plastic floats a little. */
    weight?: number
    life?: readonly [number, number]
  }
  /** Fine matter shot straight up: sand, wet earth. */
  spout?: { count: number; color: string; height: number; size?: number }
}

const CONCRETE: Surface = {
  cloud: ['#a8a59e', '#c9c6bf'],
  sparks: 6,
  chips: { count: 10, color: '#7a7870' },
}
const BRICK: Surface = {
  cloud: ['#a8644a', '#c9a08c'],
  sparks: 2,
  chips: { count: 12, color: '#8c3f28', size: 0.011 },
}
const ROCK: Surface = {
  cloud: ['#8a8880', '#aeaca4'],
  sparks: 8,
  chips: { count: 12, color: '#5a5850' },
}
const ASPHALT: Surface = {
  cloud: ['#4a4a48', '#7a7a76'],
  hang: 0.8,
  sparks: 3,
  chips: { count: 12, color: '#1e1e1c', size: 0.008 },
}
const TILE: Surface = {
  cloud: ['#d8d4cc', '#ece8e0'],
  hang: 0.7,
  sparks: 2,
  chips: { count: 18, color: '#e8e4dc', size: 0.01 },
}
const METAL: Surface = { sparks: 26 }
const SHEET_METAL: Surface = {
  cloud: ['#8a8e92', '#aab0b4'],
  hang: 0.6,
  sparks: 10,
  chips: { count: 6, color: '#9aa0a6', size: 0.006 },
}
const WOOD: Surface = {
  cloud: ['#7a5c3c', '#a08a6c'],
  chips: { count: 14, color: '#6a4a26', size: 0.012 },
}
const DIRT: Surface = {
  cloud: ['#5a4a38', '#8a7a64'],
  chips: { count: 18, color: '#3a2c1e', size: 0.014 },
  spout: { count: 10, color: '#3a2c1e', height: 0.7 },
}
const SAND: Surface = {
  cloud: ['#d8c08a', '#e8d8b0'],
  hang: 1.4,
  spout: { count: 24, color: '#cdb27a', height: 0.8, size: 0.005 },
}
const SNOW: Surface = {
  cloud: ['#f2f6fa', '#ffffff'],
  hang: 1.8,
  chips: { count: 10, color: '#ffffff', size: 0.012, weight: 0.7 },
  spout: { count: 16, color: '#ffffff', height: 0.6 },
}
const MUD: Surface = {
  cloud: ['#3f3225', '#5a4a38'],
  hang: 0.5,
  chips: { count: 20, color: '#2a2016', size: 0.016 },
  spout: { count: 8, color: '#2a2016', height: 0.5, size: 0.012 },
}
const GLASS: Surface = {
  cloud: ['#e4f2ff', '#ffffff'],
  hang: 0.5,
  chips: { count: 34, color: '#d9efff', size: 0.012 },
}
const ICE: Surface = {
  cloud: ['#dcecf8', '#f4fafe'],
  chips: { count: 24, color: '#c8e4f8', size: 0.011 },
}
const PLASTIC: Surface = {
  cloud: ['#d0d0d0', '#e8e8e8'],
  hang: 0.5,
  chips: { count: 10, color: '#e8e8e4', size: 0.008, weight: 0.6 },
}
const FLESH: Surface = {
  cloud: ['#7a1212', '#a02020'],
  hang: 0.6,
  chips: { count: 20, color: '#5a0808', size: 0.01 },
}
const FOLIAGE: Surface = {
  cloud: ['#5a7a3a', '#8aa060'],
  hang: 0.6,
  chips: { count: 22, color: '#4a7a2a', size: 0.012, weight: 0.22, life: [0.8, 2] },
}

/** A bullet on a surface facing +Y: more of everything, and further, for a large calibre. */
function hit({ cloud, hang = 1, sparks, chips, spout }: Surface, s = 1): Layer[] {
  const more = s ** 0.7
  const layers = impact({
    cloud,
    sparks: sparks ? Math.round(sparks * more) : 0,
    chips: chips ? { ...chips, count: Math.round(chips.count * more) } : undefined,
    s,
  }).map((one): Layer => {
    if (one.name === 'Cloud')
      return {
        ...one,
        bursts: [[0, Math.round(12 * more)]],
        life: [0.35 * hang * root(s), 0.9 * hang * root(s)],
      }
    if (one.name === 'Chips')
      return { ...one, gravity: chips?.weight ?? 1, life: chips?.life ?? one.life }
    return one
  })
  if (spout) {
    const speed = root(2 * EARTH_GRAVITY * spout.height * s)
    const flight = (2 * speed) / EARTH_GRAVITY
    layers.push({
      name: 'Spout',
      once: 1.2,
      bursts: [[0, Math.round(spout.count * more)]],
      life: [0.4 * flight, flight],
      size: (spout.size ?? 0.008) * root(s),
      color: spout.color,
      angle: 9,
      speed: [0.35 * speed, speed],
      gravity: 1,
      cover: 0.01,
    })
  }
  return layers
}

const onWater = (s: number): Layer[] => [
  {
    name: 'Column',
    once: 1.2,
    bursts: [[0, Math.round(44 * s ** 0.7)]],
    life: [0.25 * root(s), 0.7 * root(s)],
    size: 0.016 * root(s),
    color: '#e4f2ff',
    opacity: 0.8,
    angle: 14,
    speed: [1.5 * root(s), 5 * root(s)],
    gravity: 1,
    end: ['#bcd8ec', 0],
    cover: 0.02,
  },
  puff(0.6 * s, {
    name: 'Spray',
    once: 1.2,
    bursts: [[0, 10]],
    color: '#dfeeff',
    opacity: 0.3,
    life: [0.3 * root(s), 0.7 * root(s)],
    end: ['#ffffff', 0],
  }),
]

/** Steel on steel: a flick of light and thin sparks. */
const clash = (s: number, count: number): Layer[] => [
  flash(0.16 * s, {
    once: 1,
    bursts: [[0, 2]],
    life: [0.03, 0.06],
    glow: 10,
    add: 0.03,
    color: '#fff4d8',
  }),
  sparkBurst(0.7 * s, {
    once: 1,
    bursts: [[0, count]],
    angle: 70,
    life: [0.15, 0.5],
    size: 0.006 * root(s),
    speed: [1.5 * root(s), 5.5 * root(s)],
    glow: 16,
  }),
]

/** The way a glancing round leaves: along +Z, the way it came, lifted off the surface (+Y). */
const GLANCE: Vec3 = [0, 0.4, 1]

const glancing = (): Layer[] => [
  flash(0.1, { once: 1, bursts: [[0, 2]], life: [0.02, 0.05], glow: 10, add: 0.02 }),
  sparkBurst(0.6, {
    once: 1,
    bursts: [[0, 14]],
    dir: GLANCE,
    angle: 16,
    speed: [3, 9],
    life: [0.1, 0.35],
    size: 0.005,
  }),
  {
    name: 'Round',
    once: 1,
    bursts: [[0, 4]],
    life: [0.14, 0.18],
    size: 0.01,
    color: '#ffe0a0',
    glow: 30,
    dir: GLANCE,
    angle: 1,
    speed: [60, 90],
    add: 0.02,
  },
]

const glanceDust = (from: string, to: string): Layer =>
  puff(0.7, {
    name: 'Dust',
    once: 1,
    bursts: [[0, 10]],
    dir: GLANCE,
    angle: 24,
    speed: [0.6, 3],
    color: from,
    end: [to, 0],
    life: [0.4, 1],
  })

const spray = (over: Partial<Staged>): Staged => ({
  name: 'Spray',
  once: 1.4,
  bursts: [[0, 26]],
  life: [0.2, 0.55],
  size: 0.012,
  color: '#7a0a0a',
  angle: 32,
  speed: [1, 4.4],
  gravity: 1,
  cover: 0.015,
  ...over,
})

const mist = (s: number, over: Partial<Layer>): Layer =>
  puff(s, {
    name: 'Mist',
    once: 1.4,
    bursts: [[0, 8]],
    color: '#7a1212',
    opacity: 0.35,
    life: [0.2, 0.5],
    end: ['#a02020', 0],
    ...over,
  })

const onEnergy = (s: number, color: string, end: string): Layer[] => [
  flash(0.4 * s, { once: 0.8, color, end: [end, 0], life: [0.06, 0.14] }),
  sparkBurst(0.8 * s, {
    once: 0.8,
    bursts: [[0, Math.round(30 * s ** 0.7)]],
    color,
    end: [end, 0],
    gravity: 0.1,
    life: [0.15, 0.5],
  }),
]

/** What a shot does where it lands: rotate the actor so +Y is the surface's normal. */
export const IMPACT_SYSTEMS = {
  impactConcrete: () => composed(hit(CONCRETE)),
  impactConcreteLarge: () => composed(hit(CONCRETE, LARGE)),
  impactBrick: () => composed(hit(BRICK)),
  impactBrickLarge: () => composed(hit(BRICK, LARGE)),
  impactRock: () => composed(hit(ROCK)),
  impactRockLarge: () => composed(hit(ROCK, LARGE)),
  impactAsphalt: () => composed(hit(ASPHALT)),
  impactAsphaltLarge: () => composed(hit(ASPHALT, LARGE)),
  impactTile: () => composed(hit(TILE)),
  impactTileLarge: () => composed(hit(TILE, LARGE)),
  impactMetal: () => composed(hit(METAL)),
  impactMetalLarge: () => composed(hit(METAL, LARGE)),
  impactSheetMetal: () => composed(hit(SHEET_METAL)),
  impactSheetMetalLarge: () => composed(hit(SHEET_METAL, LARGE)),
  impactWood: () => composed(hit(WOOD)),
  impactWoodLarge: () => composed(hit(WOOD, LARGE)),
  impactDirt: () => composed(hit(DIRT)),
  impactDirtLarge: () => composed(hit(DIRT, LARGE)),
  impactSand: () => composed(hit(SAND)),
  impactSandLarge: () => composed(hit(SAND, LARGE)),
  impactSnow: () => composed(hit(SNOW)),
  impactSnowLarge: () => composed(hit(SNOW, LARGE)),
  impactMud: () => composed(hit(MUD)),
  impactMudLarge: () => composed(hit(MUD, LARGE)),
  impactWater: () => composed(onWater(1)),
  impactWaterLarge: () => composed(onWater(LARGE)),
  impactGlass: () => composed(hit(GLASS)),
  impactGlassLarge: () => composed(hit(GLASS, LARGE)),
  impactIce: () => composed(hit(ICE)),
  impactIceLarge: () => composed(hit(ICE, LARGE)),
  impactPlastic: () => composed(hit(PLASTIC)),
  impactPlasticLarge: () => composed(hit(PLASTIC, LARGE)),
  impactFoliage: () => composed(hit(FOLIAGE)),
  impactFoliageLarge: () => composed(hit(FOLIAGE, LARGE)),
  impactFlesh: () => composed(hit(FLESH)),
  impactFleshLarge: () => composed(hit(FLESH, LARGE)),
  impactBuckshot: () =>
    composed([
      puff(1, {
        name: 'Cloud',
        once: 1.2,
        bursts: [[0, 24]],
        box: [[0.7, 0, 0.7], 6],
        size: 0.08,
        color: '#a8a59e',
        opacity: 0.45,
        angle: 28,
        speed: [0.4, 1.6],
        life: [0.35, 0.9],
        end: ['#c9c6bf', 0],
        cover: 0.08,
      }),
      {
        name: 'Chips',
        once: 1.2,
        bursts: [[0, 36]],
        box: [[0.7, 0, 0.7], 6],
        life: [0.3, 0.8],
        size: 0.007,
        color: '#7a7870',
        angle: 40,
        speed: [1.2, 3.2],
        gravity: 1,
        cover: 0.01,
      },
    ]),
  ricochet: () => composed(glancing()),
  ricochetConcrete: () => composed([...glancing(), glanceDust('#a8a59e', '#c9c6bf')]),
  ricochetDirt: () =>
    composed([
      glanceDust('#5a4a38', '#8a7a64'),
      {
        name: 'Dirt',
        once: 1,
        bursts: [[0, 22]],
        life: [0.3, 0.7],
        size: 0.012,
        color: '#3a2c1e',
        dir: GLANCE,
        angle: 18,
        speed: [2, 6],
        gravity: 1,
        cover: 0.01,
      },
    ]),
  swordClash: () => composed(clash(1, 34)),
  swordClashHeavy: () => composed(clash(1.8, 70)),
  swordOnStone: () =>
    composed([
      ...clash(1.2, 40),
      ...hit({ cloud: ['#8a8880', '#aeaca4'], hang: 0.7, chips: { count: 8, color: '#5a5850' } }),
    ]),
  axeOnShield: () => composed([...hit(WOOD), ...clash(0.8, 12)]),
  impactEnergy: () => composed(onEnergy(1, '#9fdcff', '#2a4bff')),
  plasmaHit: () => composed(onEnergy(1.4, '#6ac8ff', '#2a2bff')),
  plasmaHitLarge: () =>
    composed([
      puff(1.4, {
        name: 'Scorch',
        once: 1.4,
        bursts: [[0.04, 12]],
        color: '#2a2c34',
        opacity: 0.45,
        life: [0.8, 1.8],
        end: ['#6a6e78', 0],
      }),
      ...onEnergy(3.2, '#6ac8ff', '#2a2bff'),
    ]),
  laserHit: () =>
    composed(
      [
        plume(0.2, { rate: 8, opacity: 0.2, sphere: undefined }),
        {
          name: 'Spot',
          rate: 60,
          life: [0.05, 0.1],
          size: 0.06,
          color: '#ff2030',
          glow: 8,
          angle: 180,
          speed: [0, 0.05],
          end: ['#ff2030', 0],
          add: 0.03,
          linkColor: 'Color',
          linkEnd: 'Color',
        },
        sparkBurst(0.4, { bursts: undefined, rate: 90, angle: 60, life: [0.12, 0.4] }),
      ],
      tintable('#ff2030'),
    ),
  laserHitLarge: () =>
    composed(
      [
        plume(0.6, { rate: 12, opacity: 0.3, sphere: undefined }),
        {
          name: 'Spot',
          rate: 90,
          life: [0.06, 0.12],
          size: 0.18,
          color: '#ff2030',
          glow: 8,
          angle: 180,
          speed: [0, 0.1],
          end: ['#ff2030', 0],
          add: 0.1,
          linkColor: 'Color',
          linkEnd: 'Color',
        },
        sparkBurst(1, { bursts: undefined, rate: 160, angle: 70, life: [0.2, 0.7] }),
      ],
      tintable('#ff2030'),
    ),
  bloodHit: () => composed([spray({ once: 1 }), mist(0.5, { once: 1 })]),
  bloodBurst: () =>
    composed([
      spray({
        bursts: [[0, 80]],
        life: [0.3, 0.9],
        size: 0.022,
        color: '#6a0808',
        angle: 90,
        speed: [1.5, 6],
        cover: 0.02,
      }),
      mist(1.4, {
        bursts: [[0, 16]],
        color: '#6a1010',
        opacity: 0.4,
        life: [0.3, 0.8],
        end: ['#902020', 0],
      }),
    ]),
  bloodMist: () =>
    composed([
      mist(1, { bursts: [[0, 18]], opacity: 0.28, life: [0.5, 1.2], speed: [0.2, 1], angle: 50 }),
      spray({ bursts: [[0, 8]], size: 0.006 }),
    ]),
  bloodHeadshot: () =>
    composed([
      spray({ bursts: [[0, 60]], life: [0.25, 0.7], size: 0.016, angle: 38, speed: [1.5, 7] }),
      mist(1.1, {
        bursts: [[0, 14]],
        color: '#a02828',
        opacity: 0.4,
        life: [0.3, 0.8],
        end: ['#c05050', 0],
        angle: 34,
      }),
    ]),
  bloodGround: () =>
    composed([
      spray({ bursts: [[0, 40]], angle: 78, speed: [0.8, 2.4], life: [0.15, 0.35], size: 0.009 }),
    ]),
  goreBurst: () =>
    composed([
      spray({ bursts: [[0, 70]], angle: 80, speed: [1.5, 6], size: 0.018, life: [0.3, 0.9] }),
      spray({
        name: 'Chunks',
        bursts: [[0, 16]],
        size: 0.035,
        color: '#3f0606',
        angle: 60,
        speed: [2, 6],
        life: [0.5, 1.1],
      }),
      mist(1.6, { bursts: [[0, 16]], opacity: 0.42, life: [0.3, 0.8] }),
    ]),
  bloodBlack: () =>
    composed([spray({ color: '#120c10' }), mist(0.5, { color: '#1c1418', end: ['#3a2c34', 0] })]),
  bloodAlien: () =>
    composed(
      [
        spray({ color: '#58c81e', linkColor: 'Color' }),
        {
          ...mist(0.5, { color: '#58c81e', end: ['#58c81e', 0], opacity: 0.3 }),
          linkColor: 'Color',
          linkEnd: 'Color',
        },
      ],
      tintable('#58c81e'),
    ),
}
