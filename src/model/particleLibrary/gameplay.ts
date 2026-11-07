import type { Layer } from './recipes'
import {
  effect,
  flash,
  playedOnce,
  plume,
  puff,
  sparkBurst,
  BACK,
  FORWARD,
  looped,
  rateParameter,
  tinted,
} from './recipes'
import {
  aura,
  bits,
  charge,
  cloud,
  DOWN,
  glint,
  halo,
  motes,
  nova,
  tintedHues,
  type Hues,
} from './fantasyAndTech'

/** A coin-like reward: a short flash and points that climb. */
const reward = (color: string, end: string, over: Partial<Layer> = {}): Layer[] => [
  flash(0.28, { once: 1.2, color, end: [end, 0], glow: 4, life: [0.1, 0.2] }),
  sparkBurst(0.5, {
    once: 1.2,
    bursts: [[0, 22]],
    color,
    end: [end, 0],
    gravity: -0.05,
    angle: 180,
    speed: [0.5, 2],
    life: [0.35, 0.8],
    glow: 12,
    ...over,
  }),
]

type Rarity = { color: string; deep: string }

/** The rarity colours games share, from grey to orange. */
const COMMON: Rarity = { color: '#d8d8d8', deep: '#7a7a7a' }
const UNCOMMON: Rarity = { color: '#5cff6a', deep: '#1e8a2a' }
const RARE: Rarity = { color: '#4aa8ff', deep: '#1a4bdf' }
const EPIC: Rarity = { color: '#c05aff', deep: '#5a12c0' }
const LEGENDARY: Rarity = { color: '#ffb030', deep: '#d45a00' }

/** What taking an item looks like: the rarer, the bigger and the more staged, from 1 to 5. */
function pickup({ color, deep }: Rarity, rank: number): Layer[] {
  const layers = playedOnce(1.4, [
    flash(0.18 + rank * 0.08, { color: '#ffffff', end: [color, 0], life: [0.1, 0.2], glow: 4 }),
    glint('Rising', '#ffffff', color, {
      bursts: [[0, 10 + rank * 10]],
      speed: [0.5, 1 + rank * 0.4],
      push: [0, 0.8, 0],
      life: [0.35, 0.7 + rank * 0.1],
    }),
  ])
  if (rank < 3) return layers
  const ring = halo('Ring', color, deep, {
    once: 1.4,
    bursts: [[0, 50 + rank * 20]],
    size: 0.03,
    opacity: 0.7,
    glow: 6,
    speed: [1.6 + rank * 0.2, 1.8 + rank * 0.2],
    life: [0.24, 0.32],
    add: 0.03,
  })
  if (rank < 5) return [...layers, ring]
  return [
    ...layers,
    ring,
    glint('Second burst', '#ffffff', color, {
      once: 1.4,
      bursts: [[0.24, 60]],
      speed: [1, 4.5],
      gravity: 0.2,
      life: [0.5, 1.1],
    }),
    halo('Column', color, deep, {
      once: 1.4,
      bursts: [[0, 60]],
      size: 0.05,
      opacity: 0.6,
      glow: 5,
      angle: 3,
      speed: [1.5, 5],
      life: [0.4, 0.7],
      add: 0.05,
    }),
  ]
}

/** The light standing on a dropped item: the rarer, the higher and the busier, from 1 to 5. */
const lootBeam = ({ color, deep }: Rarity, rank: number): Layer[] => [
  halo('Beam', color, deep, {
    rate: 30 + rank * 14,
    size: 0.05 + rank * 0.006,
    opacity: 0.4,
    glow: 3 + rank * 0.5,
    angle: 0.8,
    speed: [1 + rank * 0.5, 1.4 + rank * 0.7],
    life: [0.9, 1.3],
    add: 0.05,
  }),
  halo('Pool', color, deep, {
    every: 1.4,
    rate: 8,
    ramp: [
      [0, 1],
      [0.5, 0.5],
      [1, 1],
    ],
    size: 0.3,
    opacity: 0.12,
    glow: 1.6,
    life: [0.5, 0.9],
    add: 0.15,
  }),
  glint('Rising', '#ffffff', color, {
    rate: 4 + rank * 5,
    box: [[0.4, 0, 0.4], 2],
    angle: 4,
    speed: [0.5, 1 + rank * 0.2],
    life: [0.8, 1.4],
  }),
]

/** What taking something gives: rarity by rarity, each a step above the last. */
export const LOOT_SYSTEMS = {
  pickupCommon: () => effect(pickup(COMMON, 1)),
  pickupUncommon: () => effect(pickup(UNCOMMON, 2)),
  pickupRare: () => effect(pickup(RARE, 3)),
  pickupEpic: () => effect(pickup(EPIC, 4)),
  pickupLegendary: () => effect(pickup(LEGENDARY, 5)),
  lootBeamCommon: () => effect(lootBeam(COMMON, 1)),
  lootBeamUncommon: () => effect(lootBeam(UNCOMMON, 2)),
  lootBeamRare: () => effect(lootBeam(RARE, 3)),
  lootBeamEpic: () => effect(lootBeam(EPIC, 4)),
  lootBeamLegendary: () => effect(lootBeam(LEGENDARY, 5)),
  healthPickup: () =>
    effect([
      ...pickup({ color: '#ff5a6a', deep: '#a00a1a' }, 2),
      motes('#ffc4c8', '#d01a2a', {
        once: 1.4,
        rate: undefined,
        bursts: [[0.02, 16]],
        size: 0.022,
        glow: 6,
        sphere: [0.2, 2],
        speed: [0.1, 0.3],
        push: [0, 1, 0],
      }),
    ]),
  manaPickup: () =>
    effect([
      ...pickup({ color: '#5a9aff', deep: '#1a2bdf' }, 2),
      motes('#c4dcff', '#1a4bdf', {
        once: 1.4,
        rate: undefined,
        bursts: [[0.02, 16]],
        size: 0.022,
        glow: 6,
        sphere: [0.2, 2],
        speed: [0.1, 0.3],
        push: [0, 1, 0],
      }),
    ]),
  ammoPickup: () =>
    effect(
      playedOnce(0.9, [
        flash(0.16, { color: '#fff2c8', end: ['#c49a30', 0], life: [0.05, 0.1], glow: 3 }),
        bits('Brass', '#d4a84a', {
          bursts: [[0, 12]],
          size: 0.01,
          glow: 2,
          angle: 60,
          speed: [0.8, 2.2],
          life: [0.2, 0.5],
        }),
      ]),
    ),
  chestOpen: () =>
    effect(
      playedOnce(2.2, [
        flash(0.5, {
          bursts: [[0.05, 2]],
          color: '#fff2c8',
          end: ['#ffb030', 0],
          life: [0.14, 0.26],
          glow: 4,
        }),
        halo('Light fan', '#ffe08a', '#ff9a10', {
          rate: 120,
          ramp: [
            [0, 1],
            [0.5, 0.5],
            [1, 0],
          ],
          size: 0.07,
          opacity: 0.4,
          glow: 5,
          angle: 26,
          speed: [1.6, 3.2],
          life: [0.35, 0.7],
          add: 0.05,
        }),
        glint('Sparkles', '#ffffff', '#ffb030', {
          rate: 70,
          ramp: [
            [0, 1],
            [0.6, 0.5],
            [1, 0],
          ],
          angle: 34,
          speed: [1, 3],
          gravity: 0.15,
          life: [0.6, 1.3],
        }),
        puff(0.5, {
          bursts: [[0, 12]],
          color: '#a89f8f',
          opacity: 0.25,
          end: ['#c9c2b4', 0],
          angle: 80,
        }),
      ]),
    ),
  coinFountain: () =>
    effect(
      [
        bits('Coins', '#ffd24a', {
          rate: 26,
          linkRate: 'Rate',
          size: 0.02,
          glow: 3,
          angle: 22,
          speed: [3, 5.5],
          life: [0.8, 1.2],
          end: ['#ffb030', 1],
        }),
        glint('Glints', '#ffffff', '#ffb030', {
          rate: 40,
          angle: 26,
          speed: [2.5, 5],
          gravity: 1,
          life: [0.3, 0.8],
          size: 0.008,
        }),
      ],
      rateParameter(26),
    ),
  doorUnlock: () =>
    effect(
      playedOnce(1, [
        glint('Fizz', '#fff2c8', '#ffb030', {
          bursts: [[0, 26]],
          speed: [0.3, 1.2],
          gravity: 0.3,
          life: [0.2, 0.6],
          size: 0.008,
        }),
        flash(0.14, { color: '#fff2c8', end: ['#ffb030', 0], life: [0.06, 0.12], glow: 4 }),
        cloud('Dust', '#a89f8f', '#c9c2b4', {
          bursts: [[0.02, 6]],
          size: 0.05,
          opacity: 0.2,
          angle: 60,
          speed: [0.1, 0.4],
          life: [0.4, 0.8],
          cover: 0.03,
        }),
      ]),
    ),
}

const HIT: Hues = { hot: '#ffffff', main: '#ffcf5a', deep: '#ff4d00' }

/** One status effect's tick: played on the target each time it takes damage. */
const tick = (hues: Hues, over: Partial<Layer> = {}): Layer[] =>
  playedOnce(0.8, [
    flash(0.22, { color: hues.hot, end: [hues.deep, 0], life: [0.05, 0.1], glow: 3 }),
    glint('Tick', hues.hot, hues.deep, {
      bursts: [[0, 14]],
      box: [[0.5, 1.2, 0.5], 3],
      speed: [0.2, 0.8],
      life: [0.25, 0.55],
      size: 0.014,
      glow: 9,
      ...over,
    }),
  ])

/** What a game says with light: a hit, a level gained, a way forward. */
export const GAMEPLAY_SYSTEMS = {
  coinBurst: () => effect(reward('#ffd24a', '#ff8a10')),
  pickupSparkle: () => effect(reward('#c4f0ff', '#2a8bff', { bursts: [[0, 14]], size: 0.012 })),
  xpOrbs: () =>
    effect(
      reward('#8affb0', '#1a8a4a', {
        bursts: [[0, 12]],
        size: 0.04,
        life: [0.7, 1.1],
        gravity: -0.15,
      }),
    ),
  levelUp: () =>
    effect([
      flash(1.4, { once: 2, color: '#fff2c8', end: ['#ffb030', 0], life: [0.2, 0.4], glow: 4 }),
      halo('Beam', '#ffe08a', '#ff9a10', {
        once: 2,
        rate: 180,
        ramp: [
          [0, 1],
          [0.5, 1],
          [1, 0],
        ],
        life: [0.5, 1],
        size: 0.05,
        opacity: 0.7,
        glow: 6,
        box: [[1.2, 0, 1.2], 5],
        angle: 0,
        speed: [2.4, 4.4],
        add: 0.05,
      }),
      sparkBurst(1.4, {
        once: 2,
        bursts: [[0, 70]],
        color: '#fff2c8',
        end: ['#ff9a10', 0],
        gravity: 0.15,
        angle: 180,
        speed: [1.5, 5],
        life: [0.7, 1.5],
      }),
    ]),
  powerUp: () =>
    tinted(
      '#7ac8ff',
      [
        aura('#7ac8ff', '#1a4bdf', {
          name: 'Glow',
          every: 1.1,
          rate: 30,
          life: [0.5, 0.9],
          size: 0.2,
          opacity: 0.25,
          sphere: [0.14, 3],
          speed: [0, 0.1],
        }),
      ],
      [
        glint('Rising', '#ffffff', '#2a7bff', {
          rate: 24,
          life: [0.7, 1.3],
          box: [[0.8, 0, 0.8], 4],
          angle: 0,
          speed: [0.5, 1.2],
        }),
      ],
    ),
  checkpoint: () =>
    tinted('#5cffb0', [
      halo('Beam', '#5cffb0', '#1a8a6a', {
        rate: 80,
        life: [1, 1.6],
        size: 0.06,
        opacity: 0.4,
        box: [[1.5, 0, 1.5], 6],
        angle: 0,
        speed: [2, 3.4],
        add: 0.06,
      }),
    ]),
  respawn: () =>
    effect([
      flash(1.2, { once: 1.6, color: '#d8f0ff', end: ['#2a7bff', 0], life: [0.2, 0.4], glow: 3 }),
      glint('Ring', '#c4e4ff', '#2a7bff', {
        once: 1.6,
        bursts: [[0, 80]],
        life: [0.5, 1],
        size: 0.022,
        glow: 10,
        box: [[1.4, 0, 1.4], 8],
        angle: 0,
        speed: [1, 3],
      }),
    ]),
  hitSpark: () =>
    effect([
      flash(0.32, { once: 0.7, life: [0.04, 0.09], color: '#ffffff', end: ['#ffcf5a', 0] }),
      sparkBurst(0.7, {
        once: 0.7,
        bursts: [[0, 20]],
        angle: 180,
        life: [0.12, 0.34],
        gravity: 0.3,
      }),
    ]),
  critHit: () =>
    effect([
      flash(0.9, { once: 1, life: [0.06, 0.14], color: '#ffffff', end: ['#ff2a10', 0] }),
      sparkBurst(1.3, {
        once: 1,
        bursts: [[0, 56]],
        angle: 180,
        color: '#ffe48a',
        end: ['#ff2a10', 0],
        life: [0.2, 0.55],
        gravity: 0.3,
        speed: [3, 10],
      }),
    ]),
  stunStars: () =>
    effect([
      glint('Stars', '#ffe68a', '#ff9a10', {
        every: 0.8,
        bursts: [[0, 6]],
        life: [0.5, 0.8],
        size: 0.028,
        glow: 8,
        box: [[0.6, 0, 0.6], 3],
        angle: 90,
        speed: [0.15, 0.35],
        add: 0.03,
      }),
    ]),
  trail: () =>
    tinted('#7ac8ff', [
      halo('Trail', '#7ac8ff', '#1a4bdf', {
        rate: 110,
        life: [0.25, 0.55],
        size: 0.05,
        opacity: 0.6,
        glow: 4,
        angle: 0,
        speed: [0, 0],
        add: 0.05,
      }),
    ]),
  dashPuff: () =>
    effect([
      puff(0.6, {
        once: 0.8,
        bursts: [[0, 12]],
        dir: [0, 0.1, -1],
        angle: 30,
        speed: [0.8, 2.4],
        life: [0.25, 0.55],
        color: '#ffffff',
        opacity: 0.45,
        end: ['#ffffff', 0],
      }),
    ]),
  jumpPuff: () =>
    effect([
      puff(0.5, {
        once: 0.8,
        bursts: [[0, 10]],
        angle: 85,
        speed: [0.4, 1.3],
        life: [0.25, 0.5],
        color: '#ffffff',
        opacity: 0.4,
        end: ['#ffffff', 0],
      }),
    ]),
  cartoonPoof: () =>
    effect([
      puff(1.3, {
        once: 1.2,
        bursts: [[0, 16]],
        angle: 180,
        speed: [0.5, 1.4],
        life: [0.35, 0.7],
        color: '#ffffff',
        opacity: 0.9,
        end: ['#eaeaea', 0],
      }),
      sparkBurst(0.6, {
        once: 1.2,
        bursts: [[0, 8]],
        color: '#ffe68a',
        end: ['#ff9a10', 0],
        size: 0.03,
        gravity: 0.5,
        angle: 90,
        life: [0.4, 0.7],
      }),
    ]),
  deathPoof: () =>
    effect([
      plume(0.7, {
        once: 2,
        rate: undefined,
        bursts: [[0, 22]],
        angle: 180,
        speed: [0.3, 1.2],
        life: [0.7, 1.5],
        color: '#28252a',
        opacity: 0.6,
        end: ['#5a5560', 0],
      }),
      sparkBurst(0.5, {
        once: 2,
        bursts: [[0, 18]],
        color: '#b03aff',
        end: ['#3a0a6a', 0],
        gravity: -0.1,
        angle: 180,
      }),
    ]),
  highlightBeacon: () =>
    tinted('#ffcf5a', [
      halo('Beacon', '#ffcf5a', '#ff9a10', {
        rate: 34,
        life: [1.2, 2],
        size: 0.04,
        opacity: 0.45,
        glow: 4,
        angle: 1,
        speed: [2.6, 3.4],
        add: 0.05,
      }),
    ]),
  hitBlock: () =>
    effect(
      playedOnce(0.7, [
        flash(0.26, { color: '#e8f0ff', end: ['#7a9acf', 0], life: [0.03, 0.07], glow: 5 }),
        glint('Sparks', '#ffffff', '#ffb040', {
          bursts: [[0, 22]],
          dir: FORWARD,
          angle: 70,
          speed: [1.5, 5],
          gravity: 0.6,
          life: [0.1, 0.32],
          size: 0.007,
          glow: 14,
        }),
        cloud('Thud dust', '#a89f8f', '#c9c2b4', {
          bursts: [[0, 6]],
          size: 0.07,
          opacity: 0.18,
          dir: FORWARD,
          angle: 60,
          speed: [0.2, 0.7],
          life: [0.25, 0.5],
          cover: 0.04,
        }),
      ]),
    ),
  parry: () =>
    effect(
      playedOnce(0.9, [
        flash(0.8, { color: '#ffffff', end: ['#ffcf5a', 0], life: [0.04, 0.09], glow: 12 }),
        halo('Ring', '#fff2c8', '#ff9a10', {
          bursts: [[0, 100]],
          size: 0.03,
          opacity: 0.85,
          glow: 8,
          speed: [6.2, 6.8],
          life: [0.14, 0.2],
          add: 0.03,
        }),
        glint('Sparks', '#ffffff', '#ffb040', {
          bursts: [[0, 44]],
          speed: [3, 9],
          gravity: 0.3,
          life: [0.14, 0.42],
          size: 0.009,
          glow: 16,
        }),
      ]),
    ),
  comboHit: () =>
    effect(
      playedOnce(1, [
        flash(0.3, {
          bursts: [
            [0, 1],
            [0.14, 1],
            [0.28, 2],
          ],
          color: '#ffffff',
          end: [HIT.main, 0],
          life: [0.03, 0.07],
        }),
        sparkBurst(0.7, {
          bursts: [
            [0, 12],
            [0.14, 18],
            [0.28, 28],
          ],
          angle: 180,
          life: [0.1, 0.3],
          gravity: 0.3,
        }),
      ]),
    ),
  comboFinisher: () =>
    effect(
      playedOnce(1.6, [
        ...nova(HIT, { radius: 2.4, seconds: 0.22, shell: 160, sparks: 80 }),
        plume(0.6, {
          rate: undefined,
          bursts: [[0.04, 10]],
          sphere: undefined,
          angle: 180,
          speed: [0.4, 1.2],
          color: '#3a3836',
          opacity: 0.32,
          end: ['#6a6864', 0],
          life: [0.5, 1.1],
        }),
      ]),
    ),
  chargeAttack: () => tintedHues(HIT, charge(HIT, { seconds: 1.2, reach: 0.5, size: 0.14 })),
  staminaDrain: () =>
    effect(
      looped(0.9, [
        cloud('Breath', '#e8eaec', '#ffffff', {
          bursts: [[0, 5]],
          size: 0.06,
          opacity: 0.2,
          dir: FORWARD,
          angle: 20,
          speed: [0.3, 0.7],
          push: [0, 0.1, 0],
          life: [0.4, 0.8],
          cover: 0.03,
        }),
        bits('Sweat', '#c4e4ff', {
          bursts: [[0.1, 3]],
          size: 0.005,
          angle: 60,
          speed: [0.4, 1],
          life: [0.25, 0.5],
        }),
      ]),
    ),
  staminaRecover: () =>
    tinted(
      '#c8ff5a',
      playedOnce(1.2, [
        halo('Pulse', '#c8ff5a', '#4a9a1a', {
          bursts: [[0, 6]],
          size: 0.45,
          opacity: 0.1,
          glow: 2,
          box: [[0.3, 1.2, 0.3], 2],
          life: [0.3, 0.5],
          add: 0.3,
        }),
      ]),
      playedOnce(1.2, [
        glint('Rising', '#ffffff', '#4a9a1a', {
          bursts: [[0, 34]],
          box: [[0.7, 0, 0.7], 3],
          angle: 4,
          speed: [0.8, 1.8],
          life: [0.4, 0.8],
        }),
      ]),
    ),
  sleepZzz: () =>
    tinted('#bcd8ff', [
      glint('Rising puffs', '#bcd8ff', '#7a9aff', {
        every: 1.3,
        bursts: [
          [0, 1],
          [0.42, 1],
          [0.84, 1],
        ],
        size: 0.05,
        opacity: 0.8,
        glow: 2,
        angle: 12,
        speed: [0.28, 0.36],
        push: [0.08, 0, 0],
        life: [1.6, 2],
        add: 0.03,
      }),
    ]),
  poisonTick: () =>
    effect(tick({ hot: '#e8ff9a', main: '#8ae02a', deep: '#2a7a1a' }, { push: [0, 0.6, 0] })),
  burnTick: () =>
    effect(tick({ hot: '#fff0c0', main: '#ff8c2e', deep: '#d42a00' }, { push: [0, 1.4, 0] })),
  freezeTick: () =>
    effect(tick({ hot: '#ffffff', main: '#9ce4ff', deep: '#2a7bdf' }, { gravity: 0.2 })),
  bleedTick: () =>
    effect(
      tick(
        { hot: '#ff8a7a', main: '#d01a1a', deep: '#4a0508' },
        { gravity: 1, angle: 40, dir: DOWN, speed: [0.2, 1] },
      ),
    ),
  shockTick: () =>
    effect(
      tick(
        { hot: '#ffffff', main: '#bcd8ff', deep: '#3a6bff' },
        { life: [0.03, 0.09], speed: [1.5, 5], size: 0.007, glow: 20 },
      ),
    ),
  sprintDust: () =>
    effect(
      looped(0.32, [
        cloud('Step dust', '#a89f8f', '#c9c2b4', {
          bursts: [[0, 5]],
          size: 0.1,
          opacity: 0.24,
          dir: [0, 0.5, -1],
          angle: 40,
          speed: [0.3, 1],
          life: [0.35, 0.7],
          cover: 0.05,
        }),
      ]),
    ),
  wallSlide: () =>
    effect([
      cloud('Scrape dust', '#a89f8f', '#c9c2b4', {
        rate: 26,
        size: 0.09,
        opacity: 0.24,
        angle: 40,
        speed: [0.2, 0.6],
        push: [0, 0.25, 0],
        life: [0.3, 0.7],
        cover: 0.05,
      }),
      bits('Grit', '#6a5a44', {
        rate: 18,
        size: 0.006,
        angle: 40,
        speed: [0.2, 0.9],
        life: [0.2, 0.5],
      }),
    ]),
  doubleJump: () =>
    tinted(
      '#c4f0ff',
      playedOnce(0.8, [
        halo('Air ring', '#c4f0ff', '#5c9aff', {
          bursts: [[0, 70]],
          size: 0.04,
          opacity: 0.5,
          glow: 2.5,
          dir: DOWN,
          angle: 80,
          speed: [2.4, 2.8],
          life: [0.16, 0.26],
          add: 0.03,
        }),
      ]),
      playedOnce(0.8, [
        glint('Sparkles', '#ffffff', '#5c9aff', {
          bursts: [[0, 18]],
          dir: DOWN,
          angle: 50,
          speed: [0.8, 2.2],
          life: [0.2, 0.5],
        }),
      ]),
    ),
  dashBurst: () =>
    tinted(
      '#7ac8ff',
      playedOnce(0.8, [
        halo('Streaks', '#7ac8ff', '#1a4bdf', {
          bursts: [[0, 60]],
          box: [[0.4, 1.4, 0.2], 3],
          size: 0.02,
          opacity: 0.7,
          glow: 6,
          dir: BACK,
          angle: 3,
          speed: [6, 14],
          life: [0.1, 0.24],
          add: 0.02,
        }),
      ]),
      playedOnce(0.8, [
        flash(0.5, { color: '#ffffff', end: ['#1a4bdf', 0], life: [0.04, 0.08], glow: 5 }),
      ]),
    ),
  slideSparks: () =>
    effect([
      sparkBurst(0.8, {
        bursts: undefined,
        rate: 120,
        dir: [0, 0.3, -1],
        angle: 24,
        speed: [2, 6],
        life: [0.15, 0.45],
        size: 0.008,
      }),
      cloud('Dust', '#a89f8f', '#c9c2b4', {
        rate: 12,
        size: 0.08,
        opacity: 0.18,
        dir: [0, 0.3, -1],
        angle: 30,
        speed: [0.4, 1.2],
        life: [0.3, 0.6],
        cover: 0.05,
      }),
    ]),
  groundPound: () =>
    effect(
      playedOnce(1.4, [
        puff(1.8, {
          bursts: [[0, 30]],
          angle: 88,
          speed: [1.6, 4.4],
          life: [0.4, 0.9],
          opacity: 0.38,
        }),
        bits('Chunks', '#5a4a38', {
          bursts: [[0, 34]],
          size: 0.03,
          angle: 45,
          speed: [1.8, 5],
          life: [0.35, 0.8],
        }),
        flash(0.5, { color: '#fff2c8', end: ['#ffb040', 0], life: [0.03, 0.07], glow: 4 }),
      ]),
    ),
  speedPad: () =>
    tinted(
      '#5cffb0',
      [
        halo('Arrows', '#5cffb0', '#0a8a6a', {
          rate: 90,
          box: [[1.2, 0, 2], 6],
          size: 0.03,
          opacity: 0.6,
          glow: 6,
          dir: FORWARD,
          angle: 1,
          speed: [3, 5],
          life: [0.25, 0.5],
          add: 0.03,
        }),
      ],
      [
        glint('Glints', '#ffffff', '#0a8a6a', {
          rate: 30,
          box: [[1.2, 0, 2], 2],
          dir: FORWARD,
          angle: 3,
          speed: [4, 7],
          life: [0.2, 0.4],
        }),
      ],
    ),
  jumpPad: () =>
    tinted(
      '#ffcf5a',
      looped(0.9, [
        halo('Pulse', '#ffcf5a', '#ff7a1a', {
          bursts: [[0, 40]],
          box: [[1.2, 0, 1.2], 4],
          size: 0.05,
          opacity: 0.6,
          glow: 5,
          angle: 2,
          speed: [3, 5],
          life: [0.2, 0.4],
          add: 0.04,
        }),
      ]),
      [
        glint('Rising', '#ffffff', '#ff7a1a', {
          rate: 26,
          box: [[1.2, 0, 1.2], 3],
          angle: 5,
          speed: [1.4, 3],
          life: [0.3, 0.7],
        }),
      ],
    ),
  checkpointReached: () =>
    tinted(
      '#5cffb0',
      playedOnce(1.8, [
        halo('Column', '#5cffb0', '#1a8a6a', {
          bursts: [[0, 180]],
          box: [[1.3, 0, 1.3], 6],
          size: 0.05,
          opacity: 0.55,
          glow: 5,
          angle: 0,
          speed: [1.6, 7],
          life: [0.4, 0.8],
          add: 0.05,
        }),
      ]),
      playedOnce(1.8, [
        flash(1.1, { color: '#ffffff', end: ['#1a8a6a', 0], life: [0.1, 0.2], glow: 4 }),
        glint('Sparkles', '#ffffff', '#1a8a6a', {
          bursts: [[0.03, 60]],
          speed: [0.8, 3.4],
          gravity: 0.15,
          life: [0.5, 1.2],
        }),
      ]),
    ),
  questMarker: () =>
    tinted(
      '#ffcf5a',
      [
        aura('#ffcf5a', '#ff9a10', {
          every: 1,
          rate: 12,
          size: 0.14,
          opacity: 0.45,
          glow: 4,
          sphere: undefined,
          life: [0.35, 0.6],
          speed: [0, 0.02],
          add: 0.05,
        }),
      ],
      [
        glint('Motes', '#ffffff', '#ff9a10', {
          rate: 12,
          sphere: [0.18, 2],
          speed: [0.05, 0.2],
          push: [0, 0.25, 0],
          life: [0.5, 1],
          size: 0.009,
        }),
      ],
    ),
  interactHighlight: () =>
    tinted(
      '#ffffff',
      [
        aura('#ffffff', '#c4d8ff', {
          every: 1.2,
          rate: 12,
          size: 0.1,
          opacity: 0.18,
          glow: 1.6,
          sphere: [0.2, 3],
          speed: [0, 0.03],
          life: [0.3, 0.6],
          add: 0.05,
        }),
      ],
      [
        glint('Glints', '#ffffff', '#c4d8ff', {
          rate: 12,
          sphere: [0.4, 3],
          speed: [0.2, 0.6],
          size: 0.007,
          life: [0.25, 0.6],
        }),
      ],
    ),
  destroyBlock: () =>
    tinted(
      '#a08a64',
      playedOnce(1.2, [
        bits('Chunks', '#a08a64', {
          bursts: [[0, 36]],
          box: [[0.8, 0.8, 0.8], 4],
          size: 0.05,
          angle: 100,
          speed: [1, 4],
          life: [0.4, 0.85],
          cover: 0.03,
        }),
        cloud('Dust', '#a08a64', '#c9b898', {
          bursts: [[0, 16]],
          box: [[0.7, 0.7, 0.7], 3],
          size: 0.22,
          opacity: 0.36,
          angle: 180,
          speed: [0.2, 0.9],
          life: [0.35, 0.8],
        }),
      ]),
    ),
  scorePopup: () =>
    tinted(
      '#ffd24a',
      playedOnce(1, [
        halo('Glow', '#ffd24a', '#ff8a10', {
          bursts: [[0, 4]],
          size: 0.3,
          opacity: 0.25,
          glow: 3,
          angle: 0,
          speed: [0.75, 0.85],
          life: [0.6, 0.8],
          add: 0.1,
        }),
      ]),
      playedOnce(1, [
        glint('Sparkles', '#ffffff', '#ff8a10', {
          bursts: [[0, 16]],
          sphere: [0.25, 2],
          speed: [0.3, 1.2],
          push: [0, 0.7, 0],
          life: [0.35, 0.8],
        }),
      ]),
    ),
  goalScored: () =>
    effect(
      playedOnce(3.2, [
        flash(1.6, { color: '#ffffff', end: ['#ffd24a', 0], life: [0.15, 0.3], glow: 4 }),
        glint('Gold burst', '#ffd24a', '#ff8a10', {
          bursts: [
            [0, 150],
            [0.55, 90],
          ],
          size: 0.025,
          angle: 55,
          speed: [3, 11],
          gravity: 0.5,
          life: [0.8, 1.8],
          add: 0.03,
        }),
        glint('White burst', '#ffffff', '#5cb4ff', {
          bursts: [
            [0.2, 110],
            [0.9, 70],
          ],
          size: 0.025,
          angle: 55,
          speed: [3, 10],
          gravity: 0.5,
          life: [0.8, 1.6],
          add: 0.03,
        }),
        bits('Paper', '#ffffff', {
          bursts: [[0, 70]],
          size: 0.02,
          angle: 45,
          speed: [3, 8],
          gravity: 0.3,
          life: [1.6, 3],
          end: ['#ffffff', 0],
        }),
      ]),
    ),
  winBurst: () =>
    effect(
      playedOnce(4, [
        halo('Light rise', '#ffe08a', '#ff9a10', {
          rate: 140,
          ramp: [
            [0, 1],
            [0.5, 0.6],
            [1, 0],
          ],
          box: [[3, 0, 3], 6],
          size: 0.06,
          opacity: 0.45,
          glow: 5,
          angle: 0,
          speed: [2, 5],
          life: [0.8, 1.4],
          add: 0.05,
        }),
        glint('Gold stars', '#fff2c8', '#ff8a10', {
          bursts: [
            [0, 120],
            [0.8, 90],
            [1.7, 90],
          ],
          size: 0.03,
          speed: [3, 9],
          gravity: 0.35,
          life: [0.8, 1.7],
          add: 0.03,
        }),
        bits('Red paper', '#e8372a', {
          bursts: [[0.1, 50]],
          size: 0.02,
          angle: 40,
          speed: [3, 8],
          gravity: 0.3,
          life: [1.8, 3.2],
          end: ['#e8372a', 0],
        }),
        bits('Blue paper', '#2a7bff', {
          bursts: [[0.1, 50]],
          size: 0.02,
          angle: 40,
          speed: [3, 8],
          gravity: 0.3,
          life: [1.8, 3.2],
          end: ['#2a7bff', 0],
        }),
      ]),
    ),
  loseFizzle: () =>
    effect(
      playedOnce(2.4, [
        cloud('Sad smoke', '#4a4a50', '#7a7a80', {
          rate: 14,
          ramp: [
            [0, 1],
            [1, 0],
          ],
          size: 0.22,
          opacity: 0.32,
          angle: 15,
          speed: [0.2, 0.6],
          life: [1, 1.9],
        }),
        glint('Last sparks', '#c4c8d0', '#5a5a60', {
          bursts: [
            [0, 10],
            [0.5, 6],
            [1, 3],
          ],
          speed: [0.3, 0.9],
          gravity: 0.6,
          life: [0.3, 0.7],
          glow: 5,
        }),
      ]),
    ),
  enemySpawn: () =>
    tinted(
      '#ff3a5a',
      playedOnce(1.6, [
        cloud('Smoke', '#ff3a5a', '#ff3a5a', {
          rate: 40,
          ramp: [
            [0, 1],
            [0.5, 0.8],
            [1, 0],
          ],
          box: [[1, 0, 1], 4],
          size: 0.3,
          opacity: 0.28,
          angle: 25,
          speed: [0.4, 1.4],
          life: [0.5, 1],
        }),
      ]),
      playedOnce(1.6, [
        flash(0.9, {
          bursts: [[0.7, 2]],
          color: '#ffffff',
          end: ['#a00a2a', 0],
          life: [0.08, 0.16],
        }),
        glint('Sparks', '#ffffff', '#a00a2a', {
          rate: 50,
          ramp: [
            [0, 1],
            [1, 0],
          ],
          box: [[1, 0, 1], 3],
          angle: 8,
          speed: [1, 3],
          life: [0.3, 0.8],
        }),
      ]),
    ),
  aoeTelegraph: () =>
    tinted(
      '#ff3a2a',
      looped(1, [
        halo('Warning', '#ff3a2a', '#a00a0a', {
          rate: 70,
          ramp: [
            [0, 0.3],
            [0.85, 1],
            [1, 1],
          ],
          box: [[5, 0, 5], 8],
          size: 1,
          opacity: 0.08,
          glow: 2.5,
          speed: [0, 0.04],
          life: [0.25, 0.5],
          add: 0.3,
        }),
      ]),
    ),
  bossEnrage: () =>
    tinted(
      '#ff2a1a',
      [
        halo('Tongues', '#ff2a1a', '#6a0505', {
          rate: 300,
          box: [[1.4, 0, 1.4], 8],
          size: 0.13,
          opacity: 0.5,
          glow: 5,
          angle: 7,
          speed: [2, 4.4],
          life: [0.25, 0.55],
          add: 0.1,
        }),
      ],
      [
        glint('Rising', '#ffd27a', '#6a0505', {
          rate: 60,
          box: [[1.6, 0, 1.6], 4],
          angle: 10,
          speed: [2, 5],
          life: [0.4, 0.9],
        }),
      ],
      [
        cloud('Dark smoke', '#14100e', '#3a3230', {
          rate: 12,
          box: [[1.2, 0, 1.2], 3],
          size: 0.32,
          opacity: 0.3,
          angle: 15,
          speed: [0.8, 1.6],
          life: [0.8, 1.5],
        }),
      ],
    ),
  powerDown: () =>
    tinted(
      '#7a7a8a',
      playedOnce(1.4, [
        cloud('Drain', '#7a7a8a', '#7a7a8a', {
          bursts: [[0, 12]],
          size: 0.18,
          opacity: 0.25,
          dir: DOWN,
          angle: 60,
          speed: [0.2, 0.7],
          life: [0.5, 1],
        }),
      ]),
      playedOnce(1.4, [
        glint('Falling', '#ffffff', '#3a3a4a', {
          bursts: [
            [0, 22],
            [0.25, 12],
            [0.5, 6],
          ],
          box: [[0.6, 1.5, 0.6], 4],
          dir: DOWN,
          angle: 15,
          speed: [0.5, 1.4],
          gravity: 0.15,
          life: [0.35, 0.7],
        }),
      ]),
    ),
}

/** One colour of a burst that hangs, then falls: a firework's star. */
const stars = (name: string, color: string, end: string, over: Partial<Layer> = {}): Layer => ({
  name,
  bursts: [[0, 60]],
  life: [0.9, 1.6],
  size: 0.04,
  color,
  glow: 12,
  angle: 180,
  speed: [8, 14],
  gravity: 0.4,
  end: [end, 0],
  add: 0.05,
  ...over,
})

const paper = (name: string, color: string, over: Partial<Layer> = {}): Layer => ({
  name,
  once: 3,
  bursts: [[0, 44]],
  life: [1.6, 3],
  size: 0.022,
  color,
  angle: 28,
  speed: [4, 9],
  gravity: 0.32,
  cover: 0.02,
  ...over,
})

/** The four papers of every party, on their own seeds so they spread apart. */
const PAPERS = ['#e8372a', '#2a7bff', '#ffd21a', '#2ac85a']

/** Celebrations: fireworks burst where the actor stands, so stand it where they should bloom. */
export const FESTIVE_SYSTEMS = {
  confetti: () =>
    effect([
      paper('Red', '#e8372a'),
      paper('Blue', '#2a7bff'),
      paper('Yellow', '#ffd21a'),
      paper('Green', '#2ac85a'),
    ]),
  confettiRain: () =>
    effect(
      PAPERS.map((color, at): Layer => ({
        name: `Paper ${at + 1}`,
        rate: 10,
        life: [5, 7],
        size: 0.02,
        color,
        box: [[8, 0, 8], 4],
        dir: DOWN,
        angle: 30,
        speed: [0.8, 1.4],
        push: [0.08, 0, 0],
        cover: 0.02,
      })),
    ),
  fireworkRed: () =>
    effect([
      stars('Stars', '#ff4a3a', '#a00a0a', { every: 2.4 }),
      flash(0.8, { every: 2.4, color: '#ffe4d8', end: ['#ff4a3a', 0] }),
    ]),
  fireworkGold: () =>
    effect([
      stars('Stars', '#ffd27a', '#ff6a10', {
        every: 2.8,
        bursts: [[0, 90]],
        size: 0.02,
        life: [1.4, 2.4],
        gravity: 0.5,
      }),
      flash(0.8, { every: 2.8, color: '#fff2c8', end: ['#ff9a10', 0] }),
    ]),
  fireworkMulti: () =>
    effect([
      stars('Green stars', '#5cff8a', '#1e8a4a', { every: 3 }),
      stars('Violet stars', '#b06aff', '#3a12c0', { every: 3, bursts: [[0.9, 60]] }),
      stars('Blue stars', '#5cb4ff', '#1a4bdf', { every: 3, bursts: [[1.8, 60]] }),
      flash(0.6, {
        every: 3,
        bursts: [
          [0, 1],
          [0.9, 1],
          [1.8, 1],
        ],
        color: '#ffffff',
        end: ['#bcd8ff', 0],
      }),
    ]),
  fireworkFountain: () =>
    effect([
      sparkBurst(1, {
        bursts: undefined,
        rate: 240,
        angle: 14,
        speed: [5, 8],
        life: [0.9, 1.5],
        size: 0.012,
        gravity: 0.8,
      }),
      plume(0.3, { rate: 8, color: '#b0b2b4', opacity: 0.18 }),
    ]),
  sparkler: () =>
    effect([
      sparkBurst(0.45, {
        bursts: undefined,
        rate: 200,
        angle: 180,
        speed: [0.6, 2.2],
        life: [0.1, 0.32],
        gravity: 0.2,
        size: 0.006,
        color: '#fff2c8',
      }),
      flash(0.06, { bursts: undefined, rate: 22, life: [0.05, 0.1], glow: 14 }),
    ]),
  balloonPop: () =>
    tinted('#ff5a7a', [
      puff(0.3, {
        once: 0.8,
        bursts: [[0, 8]],
        color: '#ff5a7a',
        opacity: 0.4,
        end: ['#ffc4d0', 0],
        life: [0.15, 0.3],
        angle: 180,
      }),
      bits('Shreds', '#ff5a7a', {
        once: 0.8,
        bursts: [[0, 14]],
        angle: 180,
        size: 0.012,
        speed: [1.6, 4],
        gravity: 0.6,
        life: [0.3, 0.7],
      }),
    ]),
  discoSparkle: () =>
    effect([
      stars('Pink', '#ff5ac8', '#6a0a5a', {
        bursts: undefined,
        rate: 12,
        speed: [0.2, 0.8],
        size: 0.02,
        gravity: 0,
        life: [0.3, 0.8],
        box: [[6, 3, 6], 4],
      }),
      stars('Cyan', '#5cf0ff', '#0a4a6a', {
        bursts: undefined,
        rate: 12,
        speed: [0.2, 0.8],
        size: 0.02,
        gravity: 0,
        life: [0.3, 0.8],
        box: [[6, 3, 6], 4],
      }),
    ]),
  fireworkPeony: () =>
    tinted(
      '#ff5ac8',
      [
        stars('Stars', '#ff5ac8', '#a0107a', {
          every: 3,
          bursts: [[0, 220]],
          size: 0.09,
          speed: [13, 15],
          gravity: 0.35,
          life: [1, 1.5],
          add: 0.1,
        }),
      ],
      [
        flash(3, { every: 3, color: '#ffffff', end: ['#a0107a', 0], life: [0.08, 0.16] }),
        stars('Inner stars', '#ffffff', '#a0107a', {
          every: 3,
          bursts: [[0.02, 90]],
          size: 0.05,
          speed: [6, 8],
          gravity: 0.35,
          life: [0.8, 1.2],
        }),
      ],
    ),
  fireworkWillow: () =>
    effect([
      stars('Gold threads', '#ffcf7a', '#c45a10', {
        every: 5,
        bursts: [[0, 400]],
        size: 0.03,
        glow: 8,
        speed: [5, 15],
        gravity: 0.32,
        life: [2.6, 4.2],
      }),
      flash(2.2, { every: 5, color: '#fff2c8', end: ['#c45a10', 0], life: [0.08, 0.16] }),
    ]),
  fireworkChrysanthemum: () =>
    tinted(
      '#7ad0ff',
      [
        stars('Petals', '#7ad0ff', '#2a5bff', {
          every: 3.4,
          bursts: [[0, 500]],
          size: 0.03,
          speed: [3, 16],
          gravity: 0.3,
          life: [1, 1.8],
        }),
      ],
      [
        stars('Tips', '#ffffff', '#2a5bff', {
          every: 3.4,
          bursts: [[0, 110]],
          size: 0.06,
          glow: 16,
          speed: [15, 16],
          gravity: 0.3,
          life: [1.3, 1.8],
        }),
        flash(2.4, { every: 3.4, color: '#ffffff', end: ['#2a5bff', 0], life: [0.08, 0.16] }),
      ],
    ),
  fireworkPalm: () =>
    effect([
      stars('Fronds', '#ffb060', '#d45a10', {
        every: 4,
        bursts: [[0, 240]],
        size: 0.05,
        glow: 10,
        angle: 62,
        speed: [10, 18],
        gravity: 0.7,
        life: [1.4, 2.4],
      }),
      flash(2.2, { every: 4, color: '#fff2c8', end: ['#d45a10', 0], life: [0.08, 0.16] }),
    ]),
  fireworkStrobe: () =>
    tinted(
      '#ffffff',
      [],
      [
        ...[0.1, 0.3].map((from, at) =>
          stars(`Twinkles ${at + 1}`, '#ffffff', '#bcd8ff', {
            every: 3.2,
            bursts: [0, 0.4, 0.8, 1.2, 1.6].map((time): [number, number] => [from + time, 60]),
            size: 0.05,
            sphere: [9, 10],
            glow: 18,
            speed: [0, 0.6],
            gravity: 0.15,
            life: [0.06, 0.16],
          }),
        ),
        flash(1.4, { every: 3.2, color: '#ffffff', end: ['#bcd8ff', 0], life: [0.06, 0.12] }),
      ],
    ),
  fireworkFinale: () =>
    effect(
      looped(5, [
        stars('Red', '#ff4a3a', '#a00a0a', {
          bursts: [
            [0, 120],
            [1.5, 90],
          ],
          speed: [10, 16],
          size: 0.06,
        }),
        stars('Gold', '#ffd27a', '#ff6a10', {
          bursts: [
            [0.5, 130],
            [2.1, 120],
          ],
          speed: [10, 18],
          size: 0.03,
          life: [1.4, 2.4],
          gravity: 0.5,
        }),
        stars('Blue', '#5cb4ff', '#1a4bdf', {
          bursts: [
            [0.9, 110],
            [2.4, 90],
          ],
          speed: [8, 15],
          size: 0.06,
        }),
        stars('Green', '#5cff8a', '#1e8a4a', {
          bursts: [
            [1.2, 100],
            [2.7, 80],
          ],
          speed: [12, 17],
          size: 0.06,
        }),
        flash(3, {
          bursts: [
            [0, 1],
            [0.5, 1],
            [0.9, 1],
            [1.2, 1],
            [1.5, 1],
            [2.1, 1],
            [2.4, 1],
            [2.7, 1],
          ],
          color: '#ffffff',
          end: ['#ffcf7a', 0],
          life: [0.08, 0.16],
        }),
      ]),
    ),
  fireworkLaunch: () =>
    effect(
      playedOnce(1.8, [
        halo('Shell', '#ffd27a', '#ff6a10', {
          bursts: [[0, 6]],
          size: 0.06,
          opacity: 1,
          glow: 12,
          angle: 0.8,
          speed: [25, 25.4],
          gravity: 0.9,
          life: [1.6, 1.7],
          add: 0.05,
        }),
        glint('Trail', '#ffd27a', '#ff4d00', {
          bursts: [[0, 140]],
          angle: 2.4,
          speed: [5, 24.6],
          gravity: 1,
          life: [0.4, 1.3],
          size: 0.01,
        }),
        flash(0.5, { color: '#fff2c8', end: ['#ff6a10', 0], life: [0.04, 0.09] }),
        plume(0.3, {
          rate: undefined,
          bursts: [[0, 6]],
          sphere: undefined,
          color: '#b0b2b4',
          opacity: 0.3,
          life: [0.8, 1.5],
        }),
      ]),
    ),
  rainbowBurst: () =>
    effect(
      playedOnce(2.2, [
        ...['#ff3a3a', '#ff9a2a', '#ffe02a', '#3aff6a', '#3aa8ff', '#b05aff'].map(
          (color, at): Layer =>
            stars(`Colour ${at + 1}`, color, color, {
              bursts: [[0, 60]],
              size: 0.035,
              speed: [3 + at * 1.6, 3.6 + at * 1.6],
              gravity: 0.25,
              life: [0.9, 1.5],
            }),
        ),
        flash(1.2, { color: '#ffffff', end: ['#ffe02a', 0], life: [0.08, 0.16] }),
      ]),
    ),
  confettiCannon: () =>
    effect([
      ...PAPERS.map((color, at) =>
        paper(`Paper ${at + 1}`, color, {
          once: 3.4,
          bursts: [
            [0, 60],
            [0.1, 40],
          ],
          dir: FORWARD,
          angle: 13,
          speed: [4, 9],
          gravity: 0.28,
          life: [1.4, 2.4],
        }),
      ),
      cloud('Puff', '#e8e8e6', '#ffffff', {
        once: 3.4,
        bursts: [[0, 10]],
        size: 0.14,
        opacity: 0.3,
        dir: FORWARD,
        angle: 18,
        speed: [1, 4],
        life: [0.3, 0.7],
        cover: 0.05,
      }),
    ]),
  partyPopper: () =>
    effect([
      ...PAPERS.map((color, at) =>
        paper(`Paper ${at + 1}`, color, {
          once: 2,
          bursts: [[0, 14]],
          size: 0.012,
          dir: FORWARD,
          angle: 22,
          speed: [1.6, 5],
          gravity: 0.3,
          life: [0.9, 1.8],
        }),
      ),
      flash(0.09, { once: 2, color: '#fff2c8', end: ['#ff9a10', 0], life: [0.02, 0.05] }),
    ]),
  streamers: () =>
    effect(
      ['#ff5ac8', '#5cf0ff', '#ffd21a'].map((color, at) =>
        paper(`Ribbon ${at + 1}`, color, {
          once: 3.4,
          bursts: [
            [0, 130],
            [0.22, 90],
          ],
          size: 0.016,
          angle: 5,
          dir: [0, 1, 0.18],
          speed: [3, 10],
          gravity: 0.2,
          life: [1.6, 3.2],
          end: [color, 0.2],
        }),
      ),
    ),
  snowGlobe: () =>
    effect([
      glint('Flakes', '#ffffff', '#dff0ff', {
        rate: 40,
        sphere: [0.3, 10],
        size: 0.004,
        opacity: 0.95,
        glow: 2,
        speed: [0.02, 0.1],
        push: [0, -0.02, 0],
        life: [2, 4],
      }),
      halo('Glass glow', '#dff0ff', '#a8c8ff', {
        rate: 3,
        size: 0.4,
        opacity: 0.04,
        glow: 1.4,
        life: [1, 1.8],
        add: 0.2,
      }),
    ]),
  carnivalShower: () =>
    effect(
      ['#ff5ac8', '#5cf0ff', '#ffd21a', '#7aff5a'].map((color, at): Layer =>
        glint(`Glitter ${at + 1}`, color, color, {
          rate: 40,
          box: [[7, 0, 7], 5],
          size: 0.009,
          glow: 7,
          dir: DOWN,
          angle: 18,
          speed: [0.8, 1.8],
          push: [0.1, 0, 0],
          life: [2.2, 3.4],
        }),
      ),
    ),
  goldRain: () =>
    tinted(
      '#ffd27a',
      [],
      [
        glint('Glitter', '#ffffff', '#ffd27a', {
          rate: 180,
          box: [[8, 0, 8], 10],
          size: 0.007,
          dir: DOWN,
          angle: 14,
          speed: [0.6, 1.4],
          life: [2.4, 3.6],
          glow: 8,
        }),
      ],
    ),
  stagePyro: () =>
    tinted(
      '#ff8c2e',
      looped(2.4, [
        halo('Flame jet', '#ff8c2e', '#d42a00', {
          rate: 720,
          ramp: [
            [0, 1],
            [0.25, 1],
            [0.3, 0],
            [1, 0],
          ],
          size: 0.26,
          opacity: 0.6,
          glow: 6,
          angle: 4,
          speed: [7, 13],
          push: [0, 1.4, 0],
          life: [0.28, 0.5],
          add: 0.2,
        }),
      ]),
      looped(2.4, [
        halo('Heart', '#fff0c0', '#ff8c2e', {
          rate: 260,
          ramp: [
            [0, 1],
            [0.25, 1],
            [0.3, 0],
            [1, 0],
          ],
          size: 0.12,
          opacity: 1,
          glow: 9,
          angle: 2,
          speed: [6, 11],
          life: [0.14, 0.26],
          add: 0.1,
        }),
      ]),
    ),
  coldSparks: () =>
    effect(
      [
        glint('Fountain', '#ffffff', '#ffd27a', {
          rate: 320,
          linkRate: 'Rate',
          size: 0.009,
          angle: 7,
          speed: [5, 8],
          gravity: 0.9,
          life: [0.7, 1.3],
          glow: 18,
        }),
      ],
      rateParameter(320),
    ),
  co2Jet: () =>
    effect(
      looped(3.2, [
        cloud('Jet', '#f6f8fa', '#ffffff', {
          rate: 300,
          ramp: [
            [0, 1],
            [0.35, 1],
            [0.42, 0],
            [1, 0],
          ],
          size: 0.14,
          opacity: 0.4,
          angle: 5,
          speed: [9, 15],
          gravity: 0.1,
          life: [0.35, 0.7],
          cover: 0.08,
        }),
        cloud('Falling fog', '#e8ecf0', '#ffffff', {
          rate: 40,
          ramp: [
            [0, 1],
            [0.35, 1],
            [0.42, 0],
            [1, 0],
          ],
          size: 0.4,
          opacity: 0.18,
          angle: 10,
          speed: [3, 7],
          gravity: 0.18,
          life: [1.2, 2],
          cover: 0.2,
        }),
      ]),
    ),
  lanternRise: () =>
    effect([
      halo('Lanterns', '#ffb060', '#ff6a10', {
        rate: 1.4,
        box: [[20, 0, 20], 8],
        size: 0.28,
        opacity: 0.6,
        glow: 3,
        angle: 8,
        speed: [0.8, 1.3],
        push: [0.1, 0, 0],
        life: [8, 14],
        add: 0.1,
      }),
      halo('Far lanterns', '#ffb060', '#ff6a10', {
        rate: 1.4,
        box: [[20, 0, 20], 4],
        size: 0.14,
        opacity: 0.7,
        glow: 4,
        angle: 8,
        speed: [0.8, 1.3],
        push: [0.1, 0, 0],
        life: [8, 14],
        add: 0.05,
      }),
    ]),
  weddingToss: () =>
    effect(
      ['#ffffff', '#ffc4d8', '#ffe4c4'].map((color, at) =>
        paper(`Petals ${at + 1}`, color, {
          once: 3,
          bursts: [[0, 30]],
          size: 0.014,
          angle: 34,
          speed: [1.5, 4],
          gravity: 0.12,
          push: [0.08, 0, 0],
          life: [1.8, 3],
          end: [color, 0],
        }),
      ),
    ),
  cakeFountain: () =>
    effect([
      sparkBurst(0.4, {
        bursts: undefined,
        rate: 120,
        angle: 18,
        speed: [1.4, 2.4],
        life: [0.3, 0.6],
        size: 0.005,
        gravity: 0.7,
        color: '#fff2c8',
      }),
      plume(0.08, { rate: 4, color: '#c4c6c8', opacity: 0.14, life: [0.8, 1.5] }),
    ]),
}
