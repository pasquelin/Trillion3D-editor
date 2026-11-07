import type { Layer } from './recipes'
import { fallTime, fromSky, motes, pulsed, tidy, recoloured, veil } from './atmosphere'
import {
  bank,
  EARTH_GRAVITY,
  effect,
  embers,
  fall,
  flames,
  plume,
  puff,
  sparkBurst,
} from './recipes'

const WATER = '#cfe6ff'
const FOAM = '#f3f8fc'
const PAINT_RED = '#d62828'
const PAINT_BLUE = '#2878d6'
const CHEMICAL = '#6dff3a'
const CLUB = '#d43aff'

const droplets = (over: Partial<Layer>): Layer => ({
  name: 'Drops',
  rate: 200,
  life: [0.8, 1.3],
  size: 0.02,
  color: WATER,
  opacity: 0.8,
  angle: 8,
  speed: [5, 7],
  gravity: 1,
  end: ['#a8c8e6', 0.2],
  cover: 0.02,
  ...over,
})

const spray = (over: Partial<Layer>): Layer =>
  puff(1, {
    name: 'Spray',
    rate: 16,
    bursts: undefined,
    life: [0.5, 1],
    size: 0.2,
    color: '#eaf4ff',
    opacity: 0.16,
    angle: 60,
    speed: [0.3, 1.2],
    end: ['#ffffff', 0],
    ...over,
  })

type Pour = Partial<Layer> & {
  /** Metres it falls: the actor hangs this high over what it lands on. */
  drop: number
  /** Radius of the stream, metres. */
  radius: number
  color: string
  /** A share of the Earth's gravity: a thick liquid is drawn falling slower. */
  gravity?: number
  /** Metres a second it leaves at. */
  start?: number
}

/** A stream falling from one point: as many discs as it takes for them to touch to the end. */
const pour = ({ drop, radius, gravity = 1, start = 0.3, ...over }: Pour): Layer => {
  const pull = EARTH_GRAVITY * gravity
  const seconds = fallTime(drop, start, pull)
  return droplets({
    name: 'Stream',
    rate: Math.ceil((1.2 * Math.sqrt(start * start + 2 * pull * drop)) / radius),
    life: [tidy(seconds), tidy(seconds * 1.05)],
    size: radius,
    dir: [0, -1, 0],
    angle: 0.8,
    speed: [tidy(start * 0.9), tidy(start * 1.1)],
    gravity,
    end: [over.color, over.opacity ?? 1],
    opacity: 1,
    cover: radius,
    ...over,
  })
}

/** Water, and what flows like it. */
export const LIQUID_SYSTEMS = {
  // Fountains and falls.
  fountain: () =>
    effect([
      droplets({ rate: 320, speed: [4.5, 6], angle: 7 }),
      spray({ rate: 8, opacity: 0.1, speed: [2, 4], angle: 15, gravity: 0.4 }),
    ]),
  plazaFountain: () =>
    effect([
      droplets({
        name: 'Jet',
        rate: 520,
        speed: [10, 11.5],
        angle: 2.5,
        life: [2, 2.35],
        size: 0.03,
      }),
      droplets({
        name: 'Ring',
        rate: 420,
        box: [[4, 0, 4], 6],
        speed: [3.5, 4.5],
        angle: 5,
        life: [0.7, 0.92],
        size: 0.018,
      }),
      spray({ rate: 10, opacity: 0.08, speed: [5, 8], angle: 10, gravity: 0.45, life: [1, 2] }),
    ]),
  wallSpout: () =>
    effect([
      droplets({
        name: 'Spout',
        rate: 220,
        dir: [0, 0.1, 1],
        angle: 1,
        speed: [1.6, 1.9],
        life: [0.45, 0.55],
        size: 0.011,
        opacity: 0.7,
      }),
    ]),
  waterfall: () =>
    effect([
      droplets({
        rate: 900,
        box: [[3, 0, 0.3], 10],
        dir: [0, -1, 0.05],
        angle: 3,
        speed: [1, 2],
        life: [1.1, 1.5],
        size: 0.035,
        opacity: 0.6,
      }),
      spray({
        rate: 22,
        box: [[3, 0, 0.3], 4],
        dir: [0, -1, 0],
        angle: 12,
        speed: [4, 7],
        life: [1, 1.6],
        size: 0.5,
      }),
    ]),
  waterfallTall: () =>
    effect([
      droplets({
        rate: 2400,
        box: [[8, 0, 0.5], 14],
        dir: [0, -1, 0.04],
        angle: 2,
        speed: [1.5, 3],
        life: [2.2, 2.5],
        size: 0.07,
        opacity: 0.55,
        color: FOAM,
      }),
      spray({
        rate: 34,
        box: [[8, 0, 0.5], 6],
        dir: [0, -1, 0.1],
        angle: 8,
        speed: [8, 14],
        life: [1.6, 2.6],
        size: 1.1,
        opacity: 0.1,
      }),
    ]),
  plungeMist: () =>
    effect([
      spray({
        name: 'Cloud',
        rate: 26,
        box: [[5, 0.5, 3], 4],
        angle: 40,
        speed: [1, 2.2],
        life: [2, 4],
        size: 1.2,
        opacity: 0.12,
        push: [0.1, 0.2, 0],
      }),
      droplets({
        rate: 150,
        box: [[5, 0, 3], 4],
        angle: 40,
        speed: [3, 6],
        life: [0.6, 1.2],
        size: 0.025,
        opacity: 0.7,
      }),
    ]),
  trickle: () =>
    effect([
      droplets({
        name: 'Trickle',
        rate: 110,
        box: [[0.5, 0, 0.05], 3],
        dir: [0, -1, 0],
        angle: 1,
        speed: [0.05, 0.2],
        life: [0.42, 0.5],
        size: 0.006,
        opacity: 0.6,
      }),
    ]),
  damSpillway: () =>
    effect([
      droplets({
        rate: 1600,
        box: [[24, 0, 0.5], 16],
        dir: [0, -0.25, 1],
        angle: 3,
        speed: [5, 8],
        life: [1.6, 2.4],
        size: 0.07,
        opacity: 0.7,
        color: FOAM,
      }),
      spray({
        rate: 20,
        box: [[24, 0, 0.5], 8],
        dir: [0, -0.3, 1],
        angle: 12,
        speed: [5, 9],
        gravity: 0.5,
        life: [1.5, 3],
        size: 1.2,
        opacity: 0.12,
      }),
    ]),

  // Splashes and drips.
  waterSplash: () =>
    effect([
      droplets({ once: 1.5, rate: undefined, bursts: [[0, 90]], angle: 30, speed: [1.6, 5] }),
      spray({ once: 1.5, rate: undefined, bursts: [[0, 12]], speed: [0.4, 1.4] }),
    ]),
  pebbleSplash: () =>
    effect([
      droplets({
        name: 'Crown',
        once: 1,
        rate: undefined,
        bursts: [[0, 28]],
        angle: 20,
        speed: [1, 2.2],
        life: [0.25, 0.45],
        size: 0.008,
      }),
      droplets({
        name: 'Rebound',
        once: 1,
        rate: undefined,
        bursts: [[0.12, 8]],
        angle: 3,
        speed: [1.6, 2],
        life: [0.33, 0.4],
        size: 0.012,
      }),
    ]),
  puddleSplash: () =>
    effect([
      droplets({
        once: 0.8,
        rate: undefined,
        bursts: [[0, 26]],
        angle: 45,
        speed: [0.8, 2.2],
        life: [0.25, 0.5],
        size: 0.012,
        color: '#b4c2cc',
      }),
    ]),
  bigSplash: () =>
    effect([
      droplets({
        name: 'Crown',
        once: 2.6,
        rate: undefined,
        bursts: [[0, 240]],
        angle: 34,
        speed: [3, 7.5],
        life: [0.7, 1.5],
        size: 0.03,
      }),
      droplets({
        name: 'Column',
        once: 2.6,
        rate: undefined,
        bursts: [[0.25, 80]],
        angle: 6,
        speed: [5, 7],
        life: [1, 1.4],
        size: 0.035,
      }),
      spray({
        name: 'Cloud',
        once: 2.6,
        rate: undefined,
        bursts: [[0.03, 16]],
        speed: [0.8, 2.4],
        life: [1, 2.2],
        size: 0.6,
        opacity: 0.2,
      }),
    ]),
  waterDrip: () =>
    effect([
      droplets({
        rate: 2,
        dir: [0, -1, 0],
        speed: [0, 0.05],
        angle: 0,
        life: [0.9, 1.1],
        size: 0.012,
      }),
    ]),
  roofDrips: () =>
    effect([
      droplets({
        rate: 9,
        box: [[6, 0, 0.05], 6],
        dir: [0, -1, 0],
        speed: [0, 0.05],
        angle: 0,
        life: [0.7, 0.75],
        size: 0.008,
      }),
    ]),
  caveDrips: () =>
    effect([
      droplets({
        rate: 3,
        box: [[8, 0, 8], 6],
        dir: [0, -1, 0],
        speed: [0, 0.05],
        angle: 0,
        life: [0.88, 0.92],
        size: 0.007,
      }),
    ]),

  // Hoses, taps and pipes.
  hoseJet: () =>
    effect([
      droplets({
        rate: 520,
        dir: [0, 0.25, 1],
        angle: 2.5,
        speed: [9, 11],
        life: [0.8, 1.2],
        size: 0.014,
      }),
      spray({ dir: [0, 0.25, 1], angle: 7, speed: [6, 9], rate: 10, gravity: 0.5 }),
    ]),
  gardenHose: () =>
    effect([
      droplets({
        rate: 300,
        dir: [0, 0.35, 1],
        angle: 3,
        speed: [4, 5],
        life: [0.75, 0.95],
        size: 0.01,
        opacity: 0.75,
      }),
    ]),
  fireHose: () =>
    effect([
      droplets({
        rate: 1100,
        dir: [0, 0.3, 1],
        angle: 1.8,
        speed: [18, 22],
        life: [1.6, 2],
        size: 0.028,
      }),
      spray({
        dir: [0, 0.3, 1],
        angle: 6,
        speed: [12, 18],
        rate: 22,
        gravity: 0.6,
        life: [1, 1.8],
        size: 0.5,
        opacity: 0.1,
      }),
    ]),
  pressureWasher: () =>
    effect([
      droplets({
        rate: 1000,
        dir: [0, -0.1, 1],
        angle: 6,
        speed: [14, 18],
        life: [0.2, 0.4],
        size: 0.006,
        opacity: 0.7,
      }),
      spray({
        name: 'Mist',
        dir: [0, -0.1, 1],
        angle: 16,
        speed: [2, 5],
        rate: 18,
        life: [0.5, 1.1],
        size: 0.2,
        opacity: 0.1,
      }),
    ]),
  lawnSprinkler: () =>
    effect([
      droplets({
        rate: 420,
        angle: 58,
        speed: [5, 7.5],
        life: [0.7, 1.3],
        size: 0.008,
        opacity: 0.7,
      }),
      spray({
        name: 'Mist',
        rate: 8,
        angle: 60,
        speed: [1, 2.6],
        life: [0.8, 1.6],
        size: 0.35,
        opacity: 0.05,
      }),
    ]),
  ceilingSprinkler: () =>
    effect([
      droplets({
        rate: 800,
        dir: [0, -1, 0],
        angle: 60,
        speed: [3, 5],
        life: [0.45, 0.7],
        size: 0.007,
        opacity: 0.7,
      }),
    ]),
  irrigationLine: () =>
    effect([
      droplets({
        rate: 1000,
        box: [[24, 0, 0], 5],
        angle: 38,
        speed: [6, 8.5],
        life: [1.1, 1.6],
        size: 0.009,
        opacity: 0.65,
      }),
    ]),
  tap: () => effect([pour({ drop: 0.35, radius: 0.006, color: '#d6e8f5', opacity: 0.55 })]),
  shower: () =>
    effect([
      droplets({
        rate: 700,
        dir: [0, -1, 0],
        angle: 13,
        speed: [2, 3],
        life: [0.44, 0.5],
        size: 0.005,
        opacity: 0.55,
      }),
      plume(0.5, {
        name: 'Steam',
        rate: 5,
        sphere: undefined,
        dir: [0, -1, 0],
        angle: 25,
        speed: [0.2, 0.6],
        life: [2, 3.5],
        color: '#eef2f5',
        opacity: 0.05,
        end: ['#ffffff', 0],
        push: [0, 0.18, 0],
      }),
    ]),
  pipeLeak: () =>
    effect([
      droplets({
        rate: 60,
        dir: [0, 0.3, 1],
        angle: 5,
        speed: [3, 4],
        life: [0.4, 0.7],
        size: 0.004,
        opacity: 0.7,
      }),
    ]),
  burstPipe: () =>
    effect([
      droplets({
        name: 'Jet',
        rate: 900,
        dir: [0, 0.15, 1],
        angle: 8,
        speed: [8, 11],
        life: [0.8, 1.3],
        size: 0.016,
      }),
      droplets({
        name: 'Dribble',
        rate: 120,
        dir: [0, -1, 0],
        angle: 7,
        speed: [0.2, 0.5],
        life: [0.5, 0.7],
        size: 0.012,
      }),
      spray({
        name: 'Mist',
        dir: [0, 0.15, 1],
        angle: 18,
        speed: [2.5, 5],
        rate: 16,
        life: [0.6, 1.2],
        size: 0.3,
        opacity: 0.1,
      }),
    ]),
  brokenHydrant: () =>
    effect([
      droplets({ rate: 1400, angle: 3.5, speed: [11, 14], life: [2.2, 2.9], size: 0.025 }),
      spray({
        name: 'Mist',
        rate: 20,
        angle: 12,
        speed: [6, 10],
        gravity: 0.5,
        life: [1.5, 2.6],
        size: 0.5,
        opacity: 0.08,
      }),
    ]),
  rainGutter: () =>
    effect([
      pour({ drop: 3, radius: 0.02, color: '#c6d8e6', opacity: 0.6, start: 0.8, angle: 2.2 }),
    ]),
  gutterOverflow: () =>
    effect([
      droplets({
        rate: 300,
        box: [[3, 0, 0.05], 5],
        dir: [0, -1, 0],
        angle: 1.5,
        speed: [0.1, 0.3],
        life: [0.68, 0.74],
        size: 0.012,
        opacity: 0.55,
      }),
    ]),
  bucketDump: () =>
    effect([
      droplets({
        once: 1.8,
        rate: 800,
        dir: [0, -0.6, 0.7],
        angle: 12,
        speed: [1, 2.5],
        life: [0.45, 0.65],
        size: 0.03,
        opacity: 0.7,
      }),
    ]),

  // The sea and rivers.
  seaSpray: () =>
    effect([
      droplets({
        rate: 90,
        box: [[6, 0, 1], 6],
        angle: 32,
        speed: [1.5, 4],
        size: 0.014,
        life: [0.5, 1],
      }),
      spray({ rate: 12, box: [[6, 0, 1], 4], push: [0.6, 0.2, 0], size: 0.5, opacity: 0.1 }),
    ]),
  boatWake: () =>
    effect([
      droplets({
        rate: 500,
        dir: [0, 0.25, -1],
        angle: 20,
        speed: [1.5, 4],
        life: [0.4, 0.8],
        size: 0.02,
        color: FOAM,
      }),
      spray({
        name: 'Foam',
        rate: 30,
        dir: [0, 0.1, -1],
        angle: 25,
        speed: [0.5, 1.5],
        life: [1, 1.8],
        size: 0.25,
        opacity: 0.2,
      }),
    ]),
  shipBowSpray: () =>
    effect(
      pulsed(
        4,
        [
          [0, 0],
          [0.1, 1],
          [0.3, 0.6],
          [0.45, 0],
          [1, 0],
        ],
        [
          droplets({
            rate: 1200,
            dir: [0, 0.7, 0.7],
            angle: 28,
            speed: [5, 11],
            life: [1, 1.9],
            size: 0.03,
            color: FOAM,
          }),
          spray({
            name: 'Mist',
            rate: 30,
            dir: [0, 0.7, 0.7],
            angle: 30,
            speed: [3, 7],
            gravity: 0.4,
            life: [1, 2],
            size: 0.9,
            opacity: 0.12,
          }),
        ],
      ),
    ),
  surf: () =>
    effect(
      pulsed(
        7,
        [
          [0, 0],
          [0.2, 0.1],
          [0.35, 1],
          [0.55, 0.7],
          [0.75, 0.1],
          [1, 0],
        ],
        [
          droplets({
            rate: 1400,
            box: [[24, 0, 2], 8],
            angle: 30,
            speed: [2, 5],
            life: [0.6, 1.1],
            size: 0.03,
            color: FOAM,
          }),
          spray({
            name: 'Foam cloud',
            rate: 30,
            box: [[24, 0, 2], 6],
            angle: 50,
            speed: [0.6, 1.6],
            life: [2, 4],
            size: 1.1,
            opacity: 0.14,
            push: [0, 0.2, 0.5],
          }),
        ],
      ),
    ),
  riverRapids: () =>
    effect([
      droplets({
        rate: 240,
        box: [[6, 0.1, 10], 10],
        dir: [0, 1, 0.35],
        angle: 35,
        speed: [0.8, 2.2],
        life: [0.3, 0.6],
        size: 0.02,
        color: FOAM,
      }),
      spray({
        name: 'Foam',
        rate: 16,
        box: [[6, 0.1, 10], 6],
        angle: 40,
        speed: [0.1, 0.4],
        life: [0.8, 1.6],
        size: 0.25,
        opacity: 0.2,
        push: [0, 0, 0.6],
      }),
    ]),
  blowhole: () =>
    effect(
      pulsed(
        6,
        [
          [0, 0],
          [0.04, 1],
          [0.2, 0.5],
          [0.3, 0],
          [1, 0],
        ],
        [
          droplets({ rate: 1600, angle: 11, speed: [7, 12], life: [1.3, 2.3], size: 0.03 }),
          spray({
            name: 'Mist',
            rate: 40,
            angle: 18,
            speed: [5, 9],
            gravity: 0.6,
            life: [1, 2.2],
            size: 0.8,
            opacity: 0.12,
          }),
        ],
      ),
    ),
  geyser: () =>
    effect([
      droplets({ rate: 500, angle: 5, speed: [10, 14], life: [1.4, 2.2], size: 0.03 }),
      plume(1.6, { rate: 16, color: '#eef3f6', opacity: 0.28, end: ['#ffffff', 0], speed: [3, 6] }),
    ]),

  // Bubbles.
  bubbles: () =>
    effect([
      {
        name: 'Bubbles',
        rate: 16,
        life: [1.6, 3.2],
        size: 0.02,
        color: '#cfe8ff',
        opacity: 0.35,
        glow: 1.2,
        sphere: [0.15, 3],
        angle: 14,
        speed: [0.15, 0.4],
        push: [0, 0.35, 0],
        end: ['#ffffff', 0.05],
        add: 0.02,
      },
    ]),
  diverBubbles: () =>
    effect(
      pulsed(
        4,
        [
          [0, 0],
          [0.05, 1],
          [0.3, 0.4],
          [0.35, 0],
          [1, 0],
        ],
        [
          {
            name: 'Big bubbles',
            rate: 24,
            life: [5, 9],
            size: 0.015,
            color: '#cfe8ff',
            opacity: 0.45,
            glow: 1.3,
            angle: 18,
            speed: [0.4, 0.7],
            push: [0, 0.1, 0],
            end: ['#ffffff', 0.1],
            add: 0.02,
          },
          {
            name: 'Small bubbles',
            rate: 60,
            life: [4, 8],
            size: 0.006,
            color: '#dff0ff',
            opacity: 0.45,
            glow: 1.3,
            angle: 24,
            speed: [0.3, 0.6],
            push: [0, 0.1, 0],
            end: ['#ffffff', 0.1],
            add: 0.01,
          },
        ],
      ),
    ),
  boilingWater: () =>
    effect([
      droplets({
        name: 'Spit',
        rate: 40,
        box: [[0.25, 0, 0.25], 3],
        angle: 25,
        speed: [0.5, 1],
        life: [0.1, 0.2],
        size: 0.006,
      }),
      plume(0.28, {
        name: 'Steam',
        rate: 14,
        sphere: [0.08, 2],
        angle: 12,
        speed: [0.25, 0.5],
        life: [1, 2],
        color: '#f0f2f4',
        opacity: 0.14,
        end: ['#ffffff', 0],
      }),
    ]),
  sodaFizz: () =>
    effect([
      {
        name: 'Fizz',
        rate: 40,
        life: [1.5, 2.5],
        size: 0.0015,
        color: '#f2f8ff',
        opacity: 0.6,
        box: [[0.05, 0, 0.05], 2],
        angle: 4,
        speed: [0.03, 0.06],
        push: [0, 0.05, 0],
        end: ['#ffffff', 0.2],
        add: 0.005,
      },
    ]),
  champagnePop: () =>
    effect([
      droplets({
        name: 'Foam jet',
        once: 1.6,
        rate: 90,
        bursts: [[0, 110]],
        angle: 9,
        speed: [3, 5],
        life: [0.5, 1],
        size: 0.012,
        color: '#fbf3d8',
      }),
      spray({
        name: 'Fizz',
        once: 1.6,
        rate: undefined,
        bursts: [[0, 12]],
        angle: 18,
        speed: [0.8, 2],
        life: [0.5, 1],
        size: 0.08,
        opacity: 0.18,
        color: '#fff8e0',
      }),
    ]),
  soapBubbles: () =>
    effect([
      {
        name: 'Bubbles',
        rate: 3,
        life: [4, 7],
        size: 0.03,
        color: '#cfefff',
        opacity: 0.18,
        glow: 1.3,
        angle: 60,
        speed: [0.15, 0.4],
        push: [0.02, 0.02, 0],
        end: ['#ffc8ef', 0.04],
        add: 0.02,
      },
    ]),

  // Blood, drink, paint and what is thicker than water.
  bloodDrip: () =>
    effect([
      droplets({
        rate: 3,
        dir: [0, -1, 0],
        speed: [0, 0.05],
        angle: 0,
        life: [0.45, 0.5],
        size: 0.006,
        color: '#5c0508',
        opacity: 1,
        end: ['#3c0305', 1],
      }),
    ]),
  arterialSpray: () =>
    effect(
      pulsed(
        0.75,
        [
          [0, 1],
          [0.25, 0.7],
          [0.35, 0],
          [1, 0],
        ],
        [
          droplets({
            rate: 240,
            dir: [0, 0.5, 1],
            angle: 7,
            speed: [3, 5],
            life: [0.5, 0.9],
            size: 0.006,
            color: '#7a0a0c',
            opacity: 1,
            end: ['#4c0406', 1],
          }),
        ],
      ),
    ),
  paintPour: () =>
    recoloured(PAINT_RED, [pour({ drop: 0.6, radius: 0.012, color: PAINT_RED, gravity: 0.6 })]),
  paintSpray: () =>
    recoloured(PAINT_BLUE, [
      {
        name: 'Jet',
        rate: 500,
        life: [0.15, 0.3],
        size: 0.006,
        color: PAINT_BLUE,
        opacity: 0.8,
        dir: [0, 0, 1],
        angle: 9,
        speed: [4, 6],
        end: [PAINT_BLUE, 0.5],
        cover: 0.01,
      },
      {
        name: 'Mist',
        rate: 26,
        life: [0.5, 1],
        size: 0.06,
        color: PAINT_BLUE,
        opacity: 0.06,
        dir: [0, 0, 1],
        angle: 20,
        speed: [1, 2],
        end: [PAINT_BLUE, 0],
        cover: 0.05,
      },
    ]),
  winePour: () => effect([pour({ drop: 0.3, radius: 0.007, color: '#5a0a1c' })]),
  milkPour: () => effect([pour({ drop: 0.3, radius: 0.009, color: '#f4f1e8' })]),
  honeyDrizzle: () =>
    effect([
      pour({
        drop: 0.4,
        radius: 0.006,
        color: '#d08a18',
        gravity: 0.25,
        start: 0.15,
        angle: 0.3,
        glow: 1.1,
      }),
    ]),
  tarDrip: () =>
    effect([
      pour({ drop: 0.6, radius: 0.012, color: '#0e0c0b', gravity: 0.15, start: 0.1, angle: 0.3 }),
    ]),
  chemicalLeak: () =>
    recoloured(CHEMICAL, [
      pour({ drop: 0.8, radius: 0.008, color: CHEMICAL, glow: 2.5, opacity: 0.9 }),
      plume(0.2, {
        name: 'Fumes',
        rate: 6,
        sphere: undefined,
        speed: [0.1, 0.25],
        life: [0.8, 1.6],
        opacity: 0.08,
        push: [0.02, 0.1, 0],
      }),
    ]),
  moltenPour: () =>
    effect([
      pour({
        name: 'Metal',
        drop: 1.5,
        radius: 0.025,
        color: '#ffb13a',
        end: ['#ff5a14', 1],
        glow: 8,
        cover: undefined,
        add: 0.03,
      }),
      sparkBurst(0.7, {
        name: 'Spatter',
        bursts: undefined,
        rate: 14,
        dir: [0, -1, 0],
        angle: 30,
        speed: [0.6, 2.4],
        life: [0.35, 0.8],
      }),
      plume(0.8, {
        name: 'Fume',
        rate: 5,
        sphere: undefined,
        speed: [0.25, 0.6],
        life: [1.6, 3],
        color: '#55504a',
        opacity: 0.14,
        end: ['#8a857e', 0],
      }),
    ]),
  slime: () =>
    effect([
      droplets({
        rate: 40,
        color: '#79d62a',
        end: ['#3f8a10', 0.3],
        size: 0.028,
        angle: 40,
        speed: [0.7, 2.4],
        gravity: 0.7,
        opacity: 1,
      }),
      plume(0.3, {
        rate: 4,
        color: '#a9e860',
        opacity: 0.12,
        end: ['#d4ff9a', 0],
        life: [0.8, 1.8],
      }),
    ]),
  oilLeak: () =>
    effect([
      droplets({
        rate: 10,
        color: '#14110e',
        end: ['#14110e', 0.6],
        opacity: 1,
        dir: [0, -1, 0],
        speed: [0, 0.2],
        angle: 3,
        size: 0.012,
      }),
    ]),
  acidHiss: () =>
    effect([
      droplets({
        rate: 16,
        color: '#c0f02e',
        end: ['#6a9a10', 0.3],
        size: 0.014,
        angle: 60,
        speed: [0.3, 1.2],
        life: [0.3, 0.7],
      }),
      plume(0.28, {
        rate: 20,
        color: '#c8e88a',
        opacity: 0.2,
        end: ['#eaffc0', 0],
        life: [0.6, 1.3],
        speed: [0.3, 0.8],
      }),
    ]),
  lavaSpurt: () =>
    effect([
      {
        name: 'Lava',
        rate: 44,
        life: [0.9, 1.7],
        size: 0.05,
        color: '#ffb347',
        glow: 9,
        angle: 22,
        speed: [3, 6.5],
        gravity: 1,
        end: ['#a01400', 0.6],
        add: 0.05,
      },
      plume(0.8, { rate: 8, color: '#3a3431', opacity: 0.3, end: ['#807a74', 0] }),
      flames(0.5, { rate: 40, sphere: undefined }),
    ]),
  mudSplat: () =>
    effect([
      droplets({
        once: 1.2,
        rate: undefined,
        bursts: [[0, 44]],
        color: '#3a2a1a',
        end: ['#3a2a1a', 0.8],
        opacity: 1,
        size: 0.026,
        angle: 42,
        speed: [1.2, 3.8],
        life: [0.4, 0.8],
      }),
    ]),
  mudPot: () =>
    effect([
      droplets({
        name: 'Gloops',
        every: 2,
        rate: undefined,
        bursts: [
          [0, 12],
          [0.9, 8],
        ],
        box: [[1.2, 0, 1.2], 3],
        angle: 30,
        speed: [1.5, 3],
        life: [0.3, 0.6],
        size: 0.025,
        color: '#5a4a3a',
        end: ['#5a4a3a', 0.9],
        opacity: 1,
      }),
      plume(0.5, {
        name: 'Steam',
        rate: 5,
        sphere: [0.4, 2],
        angle: 16,
        speed: [0.3, 0.6],
        life: [1.5, 3],
        color: '#d6d4cc',
        opacity: 0.1,
        end: ['#f0efe9', 0],
      }),
    ]),
  inkCloud: () =>
    effect([
      {
        name: 'Ink',
        once: 1.5,
        rate: 20,
        bursts: [[0, 24]],
        life: [3, 6],
        size: 0.25,
        color: '#0d0f1c',
        opacity: 0.35,
        angle: 180,
        speed: [0.2, 0.8],
        end: ['#1c2038', 0],
        cover: 0.2,
      },
    ]),
  sewerOutflow: () =>
    effect([
      droplets({
        rate: 600,
        dir: [0, -0.1, 1],
        angle: 3,
        speed: [1.6, 2.2],
        life: [0.5, 0.7],
        size: 0.028,
        color: '#6a6242',
        end: ['#55502f', 0.6],
      }),
      spray({
        name: 'Stench',
        rate: 4,
        angle: 40,
        speed: [0.1, 0.3],
        life: [2, 3.5],
        size: 0.4,
        opacity: 0.05,
        color: '#8f8a5c',
        end: ['#b3ae80', 0],
      }),
    ]),
}

const FLY = '#17140f'

/** The air of a shot: what makes a beam of light or a slow scene feel inhabited. */
export const AMBIENT_SYSTEMS = {
  // Light caught in the air.
  dustMotes: () =>
    effect([
      motes([4, 3, 4], 6, {
        rate: 26,
        life: [6, 10],
        size: 0.008,
        color: '#fff2d6',
        opacity: 0.55,
        glow: 1.6,
        push: [0.006, 0.004, 0],
      }),
    ]),
  godRayDust: () =>
    effect([
      motes([1.2, 5, 1.2], 5, {
        name: 'Bright motes',
        rate: 40,
        life: [5, 9],
        size: 0.006,
        color: '#fff4d8',
        opacity: 0.7,
        glow: 3,
      }),
      veil({
        size: [1.2, 5, 1.2],
        particle: 0.7,
        color: '#ffe9c2',
        thick: 0.2,
        opacity: 0.03,
        seconds: [4, 6],
        places: 5,
        name: 'Glow',
        light: true,
      }),
    ]),
  atticDust: () =>
    effect([
      motes([6, 2.5, 6], 6, {
        name: 'Fine dust',
        rate: 50,
        life: [6, 11],
        size: 0.005,
        color: '#ffe9c7',
        opacity: 0.6,
        glow: 1.5,
        push: [0.004, -0.003, 0],
      }),
      motes([6, 2.5, 6], 4, {
        name: 'Close dust',
        rate: 8,
        life: [6, 11],
        size: 0.016,
        color: '#ffe0b0',
        opacity: 0.22,
        glow: 1.2,
      }),
    ]),
  candleDust: () =>
    effect([
      motes([2, 1.6, 2], 4, {
        rate: 14,
        life: [3, 6],
        size: 0.003,
        color: '#ffb866',
        glow: 5,
        push: [0, 0.015, 0],
      }),
    ]),
  barnChaff: () =>
    effect([
      motes([6, 3, 6], 6, {
        name: 'Chaff',
        rate: 26,
        life: [5, 9],
        size: 0.009,
        color: '#d9b366',
        opacity: 0.75,
        push: [0.01, -0.03, 0],
        cover: 0.02,
      }),
      motes([6, 3, 6], 4, {
        name: 'Fine dust',
        rate: 40,
        life: [5, 9],
        size: 0.004,
        color: '#f4dca0',
        opacity: 0.6,
        glow: 1.5,
      }),
    ]),
  backlitHaze: () =>
    effect([
      veil({
        size: [12, 4, 12],
        particle: 3.5,
        color: '#ffe3b8',
        thick: 0.2,
        opacity: 0.025,
        places: 8,
        glow: 1.2,
        name: 'Glow',
        light: true,
      }),
    ]),
  atmosphericHaze: () =>
    effect([
      bank([14, 3, 14], {
        particle: 3.2,
        color: '#b0bcc8',
        opacity: 0.035,
        rate: 8,
        life: [8, 13],
      }),
    ]),
  sunsetHaze: () =>
    effect([
      veil({
        size: [40, 10, 40],
        particle: 9,
        color: '#ff9a55',
        end: '#ff6a55',
        thick: 0.3,
        opacity: 0.025,
        seconds: [9, 14],
        places: 10,
        name: 'Glow',
        light: true,
      }),
    ]),
  moonlitMist: () =>
    effect([
      veil({
        size: [24, 1, 24],
        particle: 2.2,
        color: '#5c7aa8',
        end: '#7f9ac4',
        thick: 0.5,
        drift: [0.3, 0, 0.05],
        places: 22,
        name: 'Mist',
      }),
    ]),
  bokehLights: () =>
    effect([
      motes([14, 6, 14], 6, {
        name: 'Warm lights',
        rate: 2.5,
        life: [4, 8],
        speed: [0.05, 0.2],
        size: 0.16,
        color: '#ffb766',
        opacity: 0.1,
        glow: 3,
        add: 0.1,
      }),
      motes([14, 6, 14], 5, {
        name: 'Cool lights',
        rate: 1.5,
        life: [4, 8],
        speed: [0.05, 0.2],
        size: 0.12,
        color: '#7fb6ff',
        opacity: 0.1,
        glow: 3,
        add: 0.1,
      }),
    ]),

  // Rooms and machines.
  smokyRoom: () =>
    effect([
      veil({
        size: [7, 1.4, 7],
        particle: 1.1,
        color: '#9d9a92',
        end: '#b8b5ad',
        thick: 0.45,
        places: 12,
        name: 'Layer',
      }),
      plume(0.4, {
        name: 'Curls',
        rate: 3,
        sphere: undefined,
        box: [[7, 1, 7], 4],
        angle: 60,
        speed: [0.05, 0.15],
        life: [4, 7],
        color: '#a8a59d',
        opacity: 0.09,
        end: ['#c0bdb5', 0],
        push: [0.01, 0.01, 0],
      }),
    ]),
  concertHaze: () =>
    effect([
      veil({
        size: [16, 6, 12],
        particle: 3,
        color: '#b9bec6',
        thick: 0.25,
        opacity: 0.05,
        seconds: [8, 13],
        places: 10,
        name: 'Haze',
      }),
    ]),
  clubHaze: () =>
    recoloured(CLUB, [
      veil({
        size: [12, 3.5, 12],
        particle: 2.6,
        color: CLUB,
        thick: 0.3,
        opacity: 0.03,
        places: 10,
        glow: 1.4,
        name: 'Haze',
        light: true,
      }),
    ]),
  neonHaze: () =>
    effect([
      veil({
        size: [16, 5, 16],
        particle: 3.4,
        color: '#ff2fa8',
        thick: 0.2,
        opacity: 0.02,
        places: 8,
        glow: 1.5,
        name: 'Magenta',
        light: true,
      }),
      veil({
        size: [16, 5, 16],
        particle: 3,
        color: '#2fd8ff',
        thick: 0.2,
        opacity: 0.02,
        places: 8,
        glow: 1.5,
        name: 'Cyan',
        light: true,
      }),
    ]),
  spaceshipHaze: () =>
    effect([
      veil({
        size: [6, 2.4, 14],
        particle: 1.3,
        color: '#9fc4e0',
        thick: 0.12,
        opacity: 0.03,
        places: 10,
        name: 'Haze',
      }),
      motes([6, 2.4, 14], 5, {
        name: 'Motes',
        rate: 16,
        life: [5, 9],
        size: 0.004,
        color: '#bfe4ff',
        opacity: 0.6,
        glow: 3,
      }),
    ]),
  mineDust: () =>
    effect([
      veil({
        size: [7, 3, 7],
        particle: 1.8,
        color: '#7a6448',
        end: '#94805f',
        thick: 0.45,
        places: 6,
        name: 'Brown air',
      }),
      motes([7, 3, 7], 6, {
        rate: 40,
        life: [4, 8],
        size: 0.005,
        color: '#c9ad82',
        opacity: 0.6,
        glow: 1.3,
      }),
      {
        name: 'Grit',
        rate: 5,
        life: [0.6, 0.9],
        size: 0.004,
        color: '#5c4c38',
        box: [[7, 0, 7], 3],
        dir: [0, -1, 0],
        speed: [0, 0.1],
        gravity: 1,
        cover: 0.01,
      },
    ]),
  cryptMist: () =>
    effect([
      veil({
        size: [10, 0.5, 10],
        particle: 1,
        color: '#8f9c94',
        end: '#a9b4ac',
        thick: 0.5,
        drift: [0.15, 0, 0.03],
        places: 16,
        name: 'Mist',
      }),
      motes([10, 2.5, 10], 4, {
        rate: 12,
        life: [6, 11],
        size: 0.005,
        color: '#b8c4ba',
        opacity: 0.45,
      }),
    ]),

  // Weather as mood.
  groundMist: () =>
    effect([
      bank([14, 0.15, 14], {
        particle: 1.4,
        color: '#d6dee4',
        opacity: 0.07,
        rate: 18,
        life: [6, 10],
        box: [[14, 0.15, 14], 18],
        dir: [1, 0, 0.2],
        angle: 25,
        speed: [0.15, 0.35],
      }),
    ]),
  forestFloorFog: () =>
    effect([
      veil({
        size: [16, 0.3, 16],
        particle: 1.5,
        color: '#cfdccf',
        thick: 0.6,
        seconds: [8, 12],
        drift: [0.2, 0, 0.05],
        places: 18,
        name: 'Fog',
      }),
      motes([16, 2, 16], 5, {
        name: 'Pollen',
        rate: 16,
        life: [6, 11],
        size: 0.005,
        color: '#efe8b0',
        opacity: 0.6,
        glow: 1.4,
      }),
    ]),
  swampMist: () =>
    effect([
      veil({
        size: [18, 0.5, 18],
        particle: 1.6,
        color: '#a7b38a',
        end: '#c3cda8',
        thick: 0.6,
        seconds: [8, 12],
        drift: [0.25, 0, 0.05],
        places: 18,
        name: 'Mist',
      }),
      motes([18, 2.5, 18], 5, {
        name: 'Midges',
        rate: 28,
        life: [1, 2],
        speed: [0.2, 0.5],
        size: 0.003,
        color: FLY,
        opacity: 0.8,
        cover: 0.01,
      }),
    ]),
  hauntedMoor: () =>
    effect([
      veil({
        size: [24, 0.6, 24],
        particle: 2.2,
        color: '#7f8ea0',
        end: '#a3afbf',
        thick: 0.6,
        seconds: [8, 13],
        drift: [0.3, 0, 0.05],
        places: 20,
        name: 'Mist',
      }),
      motes([24, 2, 24], 5, {
        name: 'Pale lights',
        rate: 2,
        life: [3, 6],
        speed: [0.05, 0.2],
        size: 0.05,
        color: '#b7d6ff',
        opacity: 0.25,
        glow: 3,
        add: 0.05,
      }),
    ]),
  desertAir: () =>
    effect([
      veil({
        size: [30, 4, 30],
        particle: 5,
        color: '#e2c79a',
        thick: 0.15,
        opacity: 0.04,
        places: 8,
        drift: [0.5, 0, 0],
        name: 'Haze',
      }),
      motes([20, 2, 20], 6, {
        name: 'Grains',
        rate: 30,
        life: [2, 4],
        dir: [1, 0.1, 0],
        angle: 40,
        speed: [0.6, 1.4],
        size: 0.003,
        color: '#d8bb86',
        opacity: 0.7,
        cover: 0.01,
      }),
    ]),
  arcticAir: () =>
    effect([
      motes([12, 4, 12], 8, {
        name: 'Crystals',
        rate: 60,
        life: [3, 6],
        size: 0.004,
        color: '#eaf6ff',
        glow: 10,
        push: [0.12, 0, 0],
      }),
      veil({
        size: [24, 0.3, 24],
        particle: 1.2,
        color: '#e6edf3',
        thick: 0.25,
        seconds: [3, 5],
        drift: [1.6, 0, 0.1],
        places: 12,
        name: 'Blown snow',
      }),
    ]),
  summerMeadow: () =>
    effect([
      motes([12, 2.5, 12], 6, {
        name: 'Pollen',
        rate: 24,
        life: [5, 9],
        size: 0.005,
        color: '#ffe68a',
        opacity: 0.65,
        glow: 1.4,
      }),
      {
        name: 'Seeds',
        rate: 2,
        life: [6, 10],
        size: 0.008,
        color: '#f6f3e6',
        opacity: 0.85,
        box: [[12, 1, 12], 3],
        dir: [1, 0.15, 0.1],
        angle: 26,
        speed: [0.25, 0.45],
        end: ['#f6f3e6', 0],
        cover: 0.01,
      },
      motes([12, 1.5, 12], 3, {
        name: 'Gnats',
        rate: 12,
        life: [0.8, 1.6],
        speed: [0.15, 0.4],
        size: 0.0025,
        color: FLY,
        opacity: 0.9,
        cover: 0.01,
      }),
    ]),
  floatingEmbers: () =>
    effect([
      embers(1, {
        rate: 14,
        box: [[8, 0.5, 8], 6],
        speed: [0.25, 0.7],
        push: [0.12, 0.12, 0],
        life: [3.5, 6.5],
        size: 0.012,
        angle: 45,
      }),
    ]),
  cinemaSparks: () =>
    effect([
      fall({
        rate: 7,
        across: 10,
        size: 0.009,
        speed: [0.3, 0.9],
        life: [2.2, 3.8],
        color: '#ffcf7a',
        opacity: 1,
        glow: 16,
        spread: 26,
        gravity: 0.12,
        places: 5,
        name: 'Slow sparks',
      }),
    ]),
  battlefieldAsh: () =>
    effect([
      fall({
        rate: 40,
        across: 14,
        size: 0.012,
        speed: [0.2, 0.5],
        life: [7, 11],
        color: '#9a9690',
        opacity: 0.7,
        spread: 50,
        wind: [0.12, 0, 0.02],
        places: 8,
        name: 'Ash',
        cover: true,
      }),
      embers(0.5, {
        rate: 3,
        box: [[14, 0, 14], 3],
        speed: [0.1, 0.4],
        life: [3, 6],
        push: [0.1, 0.02, 0],
      }),
      bank([14, 1, 14], { particle: 2.4, color: '#7a726a', opacity: 0.05, rate: 5 }),
    ]),
  warZoneHaze: () =>
    effect([
      fromSky({
        rate: 70,
        across: 18,
        height: 5,
        size: 0.012,
        speed: [0.3, 0.7],
        color: '#7f7a73',
        opacity: 0.75,
        places: 6,
        spread: 46,
        wind: [0.3, 0, 0.05],
        name: 'Ash',
        cover: true,
      }),
      veil({
        size: [40, 5, 40],
        particle: 6,
        color: '#6e6355',
        end: '#8d8373',
        thick: 0.5,
        seconds: [8, 12],
        drift: [0.5, 0.02, 0],
        places: 10,
        name: 'Smoke',
      }),
      embers(0.6, {
        rate: 7,
        box: [[18, 1, 18], 3],
        speed: [0.2, 0.6],
        life: [3, 6],
        push: [0.2, 0.05, 0],
      }),
      {
        name: 'Far fires',
        every: 11,
        bursts: [
          [2, 1],
          [2.2, 1],
          [7, 1],
        ],
        life: [0.6, 1.4],
        size: 8,
        color: '#ff8a3a',
        opacity: 0.08,
        glow: 2,
        box: [[80, 3, 80], 3],
        angle: 180,
        speed: [0, 0.1],
        end: ['#a02a10', 0],
        add: 4,
      },
    ]),

  // Under water.
  underwater: () =>
    effect([
      motes([10, 5, 10], 8, {
        name: 'Particulate',
        rate: 40,
        life: [6, 10],
        size: 0.008,
        color: '#bfe8e4',
        opacity: 0.45,
      }),
      {
        name: 'Bubbles',
        rate: 3,
        life: [3, 6],
        size: 0.018,
        color: '#d9f4ff',
        opacity: 0.4,
        box: [[10, 0, 10], 4],
        angle: 10,
        speed: [0.2, 0.5],
        push: [0, 0.1, 0],
        add: 0.02,
      },
    ]),
  underwaterSilt: () =>
    effect([
      motes([12, 1.2, 12], 8, {
        name: 'Silt',
        rate: 60,
        life: [4, 8],
        size: 0.005,
        color: '#8d9470',
        opacity: 0.6,
        push: [0.03, 0, 0],
        cover: 0.01,
      }),
      veil({
        size: [12, 0.6, 12],
        particle: 1.1,
        color: '#76805f',
        thick: 0.35,
        seconds: [5, 9],
        drift: [0.1, 0, 0],
        places: 12,
        name: 'Cloud',
      }),
    ]),
  marineSnow: () =>
    effect([
      {
        name: 'Marine snow',
        rate: 60,
        life: [8, 14],
        size: 0.006,
        color: '#d5dcda',
        opacity: 0.7,
        box: [[12, 6, 12], 8],
        dir: [0, -1, 0],
        angle: 60,
        speed: [0.1, 0.25],
        end: ['#d5dcda', 0],
        cover: 0.01,
      },
    ]),
  plankton: () =>
    effect([
      motes([8, 4, 8], 12, {
        name: 'Plankton',
        rate: 40,
        life: [2, 5],
        speed: [0.15, 0.4],
        size: 0.004,
        color: '#58f2e0',
        glow: 8,
        end: ['#0a6a78', 0],
      }),
    ]),
  // Each place is one animal: a glow that stays there and pulses.
  jellyfishGlow: () =>
    effect([
      {
        name: 'Blue glow',
        every: 3,
        rate: 3,
        ramp: [
          [0, 1],
          [0.3, 0.2],
          [1, 1],
        ],
        life: [4, 7],
        size: 0.3,
        color: '#4fa8ff',
        opacity: 0.05,
        glow: 2.5,
        box: [[8, 5, 8], 4],
        angle: 30,
        speed: [0.05, 0.15],
        end: ['#4fa8ff', 0],
        add: 0.2,
      },
      {
        name: 'Pink glow',
        every: 4,
        rate: 2,
        ramp: [
          [0, 0.2],
          [0.5, 1],
          [1, 0.2],
        ],
        life: [4, 7],
        size: 0.22,
        color: '#ff7ad0',
        opacity: 0.05,
        glow: 2.5,
        box: [[8, 5, 8], 3],
        angle: 30,
        speed: [0.05, 0.15],
        end: ['#ff7ad0', 0],
        add: 0.15,
      },
    ]),
  fishSchool: () =>
    effect([
      {
        name: 'Glints',
        rate: 26,
        life: [1.5, 3],
        size: 0.02,
        color: '#d9ecf2',
        opacity: 0.8,
        glow: 2,
        box: [[6, 3, 3], 4],
        dir: [1, 0, 0],
        angle: 12,
        speed: [1.5, 2.5],
        end: ['#7fa7b8', 0],
        add: 0.02,
      },
    ]),

  // Plants and fungi.
  pollen: () =>
    effect([
      motes([10, 2.5, 10], 8, {
        name: 'Pollen',
        rate: 24,
        life: [5, 9],
        size: 0.006,
        color: '#ffe68a',
        opacity: 0.7,
        glow: 1.4,
        push: [0.02, 0.008, 0],
      }),
    ]),
  spores: () =>
    effect([
      motes([6, 1, 6], 6, {
        name: 'Spores',
        rate: 16,
        life: [4, 8],
        size: 0.012,
        color: '#8ae8d8',
        opacity: 0.6,
        glow: 4,
        push: [0, 0.03, 0],
        end: ['#2a8a7a', 0],
      }),
    ]),
  fungalGlow: () =>
    effect([
      motes([6, 0.5, 6], 5, {
        name: 'Blue spores',
        rate: 14,
        life: [4, 8],
        size: 0.009,
        color: '#6a9cff',
        opacity: 0.7,
        glow: 5,
        push: [0, 0.05, 0],
        end: ['#2a2a9a', 0],
      }),
      motes([6, 0.5, 6], 4, {
        name: 'Violet spores',
        rate: 9,
        life: [4, 8],
        size: 0.005,
        color: '#c58aff',
        opacity: 0.7,
        glow: 6,
        push: [0, 0.07, 0],
        end: ['#5a1a9a', 0],
      }),
    ]),
  dandelionSeeds: () =>
    effect([
      {
        name: 'Seeds',
        rate: 5,
        life: [6, 10],
        size: 0.006,
        color: '#f8f6ec',
        opacity: 0.9,
        box: [[4, 1, 4], 3],
        dir: [1, 0.15, 0.1],
        angle: 28,
        speed: [0.2, 0.4],
        push: [0.02, 0.01, 0],
        end: ['#f8f6ec', 0],
        cover: 0.01,
      },
    ]),
  butterflyDust: () =>
    effect([
      sparkBurst(0.4, {
        bursts: undefined,
        rate: 6,
        color: '#ffe4f4',
        end: ['#a06aff', 0],
        gravity: 0.03,
        speed: [0.05, 0.3],
        life: [1, 2.5],
        angle: 180,
      }),
    ]),

  // Lamps and falling things.
  snowInLamp: () =>
    effect([
      {
        name: 'Lit flakes',
        rate: 60,
        life: [5, 8],
        size: 0.012,
        color: '#ffe2b0',
        opacity: 0.8,
        glow: 2.2,
        dir: [0, -1, 0],
        angle: 22,
        speed: [0.6, 0.9],
        end: ['#ffc98a', 0.3],
        add: 0.02,
      },
    ]),
  rainInLamp: () =>
    effect([
      {
        name: 'Lit drops',
        rate: 400,
        life: [0.5, 0.6],
        size: 0.008,
        color: '#ffdca8',
        opacity: 0.6,
        glow: 2.4,
        dir: [0, -1, 0],
        angle: 20,
        speed: [7, 8.5],
        end: ['#ffc98a', 0.3],
        add: 0.02,
      },
    ]),
  featherFall: () =>
    effect([
      fromSky({
        rate: 4,
        across: 6,
        height: 4,
        size: 0.02,
        speed: [0.25, 0.5],
        color: '#f6f3ec',
        opacity: 1,
        places: 3,
        spread: 50,
        wind: [0.06, 0, 0.02],
        name: 'Feathers',
        cover: true,
      }),
    ]),
  seaGlitter: () =>
    effect([
      {
        name: 'Glints',
        rate: 700,
        life: [0.1, 0.22],
        size: 0.02,
        color: '#fff6dc',
        glow: 18,
        box: [[12, 0, 12], 24],
        dir: [1, 0, 0],
        angle: 12,
        speed: [2.5, 5],
        end: ['#ffd9a0', 0],
        add: 0.02,
      },
    ]),

  // Insects and birds.
  fireflies: () =>
    effect([
      motes([8, 2, 8], 6, {
        name: 'Fireflies',
        rate: 3,
        life: [2.5, 5],
        speed: [0.15, 0.5],
        size: 0.012,
        color: '#d4ff6a',
        glow: 14,
        end: ['#6a9a10', 0],
      }),
    ]),
  fireflyGlade: () =>
    effect([
      motes([12, 2.5, 12], 8, {
        name: 'Green fireflies',
        rate: 8,
        life: [1.6, 3.2],
        speed: [0.25, 0.7],
        size: 0.012,
        color: '#d4ff6a',
        glow: 14,
        end: ['#6a9a10', 0],
      }),
      motes([12, 2.5, 12], 5, {
        name: 'Amber fireflies',
        rate: 4,
        life: [1.6, 3.2],
        speed: [0.25, 0.7],
        size: 0.01,
        color: '#ffd35a',
        glow: 14,
        end: ['#a05a10', 0],
      }),
    ]),
  gnats: () =>
    effect([
      {
        name: 'Gnats',
        rate: 30,
        life: [0.8, 1.6],
        size: 0.0025,
        color: FLY,
        opacity: 0.9,
        sphere: [0.35, 5],
        angle: 180,
        speed: [0.1, 0.35],
        end: [FLY, 0.2],
        cover: 0.01,
      },
    ]),
  mosquitoes: () =>
    effect([
      {
        name: 'Mosquitoes',
        rate: 16,
        life: [1, 2],
        size: 0.0035,
        color: '#3a3226',
        opacity: 0.85,
        sphere: [0.8, 5],
        angle: 180,
        speed: [0.2, 0.55],
        end: ['#3a3226', 0.2],
        cover: 0.01,
      },
    ]),
  flySwarm: () =>
    effect([
      {
        name: 'Flies',
        rate: 24,
        life: [0.5, 1],
        size: 0.005,
        color: FLY,
        opacity: 1,
        sphere: [0.6, 4],
        angle: 180,
        speed: [0.6, 1.4],
        end: [FLY, 0.4],
        cover: 0.01,
      },
    ]),
  beeSwarm: () =>
    effect([
      {
        name: 'Bees',
        rate: 50,
        life: [1, 2],
        size: 0.006,
        color: '#c98a1a',
        opacity: 1,
        sphere: [1.2, 6],
        angle: 180,
        speed: [0.5, 1.3],
        end: ['#7a5010', 0.5],
        cover: 0.01,
      },
      {
        name: 'Dark bees',
        rate: 20,
        life: [1, 2],
        size: 0.005,
        color: FLY,
        opacity: 1,
        sphere: [1.2, 3],
        angle: 180,
        speed: [0.5, 1.3],
        end: [FLY, 0.5],
        cover: 0.01,
      },
    ]),
  midgeColumn: () =>
    effect([
      {
        name: 'Midges',
        rate: 40,
        life: [0.8, 1.5],
        size: 0.002,
        color: '#3a3a30',
        opacity: 0.9,
        box: [[0.6, 2, 0.6], 4],
        angle: 180,
        speed: [0.2, 0.6],
        end: ['#3a3a30', 0.2],
        cover: 0.01,
      },
    ]),
  batsAtDusk: () =>
    effect([
      {
        name: 'Bats',
        rate: 8,
        life: [4, 7],
        size: 0.03,
        color: '#0f0d10',
        opacity: 1,
        dir: [0.2, 1, 0.1],
        angle: 24,
        speed: [3, 6],
        end: ['#0f0d10', 0.6],
        cover: 0.02,
      },
    ]),
  distantBirds: () =>
    effect([
      {
        name: 'Flock',
        rate: 1.5,
        life: [12, 18],
        size: 0.2,
        color: '#1a1a1e',
        opacity: 1,
        box: [[10, 6, 10], 3],
        dir: [1, 0, 0],
        angle: 6,
        speed: [10, 13],
        end: ['#1a1a1e', 0.5],
        cover: 0.1,
      },
    ]),

  // The night sky.
  starfield: () =>
    effect([
      motes([160, 160, 160], 28, {
        name: 'Stars',
        rate: 40,
        life: [20, 40],
        speed: [0.35, 1.05],
        size: 0.06,
        color: '#ffffff',
        glow: 6,
        end: ['#bcd8ff', 0],
        add: 0.5,
      }),
    ]),
  // Each place is one star: they stay still, and overlapping short lives make them flicker.
  twinkleStars: () =>
    effect([
      {
        name: 'Twinkles',
        rate: 60,
        life: [0.6, 1.6],
        size: 0.1,
        color: '#fff6e6',
        glow: 10,
        box: [[160, 100, 160], 28],
        end: ['#a8c8ff', 0],
        add: 0.5,
      },
    ]),
  shootingStars: () =>
    effect([
      {
        name: 'Streak A',
        every: 7,
        bursts: [[1, 26]],
        life: [0.3, 0.55],
        size: 0.08,
        color: '#ffffff',
        glow: 12,
        box: [[200, 30, 200], 1],
        dir: [1, -0.25, 0.2],
        speed: [70, 110],
        end: ['#8ab4ff', 0],
        add: 1,
      },
      {
        name: 'Streak B',
        every: 11,
        bursts: [[4, 22]],
        life: [0.25, 0.5],
        size: 0.06,
        color: '#fff4d8',
        glow: 12,
        box: [[200, 30, 200], 1],
        dir: [-0.8, -0.3, 0.4],
        speed: [60, 100],
        end: ['#ffb46a', 0],
        add: 1,
      },
    ]),
  milkyWay: () =>
    effect([
      motes([220, 8, 40], 22, {
        name: 'Band stars',
        rate: 90,
        life: [16, 28],
        size: 0.04,
        color: '#e8efff',
        glow: 5,
        end: ['#c8d8ff', 0],
        add: 0.5,
      }),
      veil({
        size: [220, 8, 40],
        particle: 28,
        color: '#6878b8',
        end: '#a08ac0',
        thick: 0.25,
        opacity: 0.03,
        seconds: [8, 13],
        places: 8,
        name: 'Band glow',
        light: true,
      }),
    ]),
  auroraGlow: () =>
    effect([
      {
        name: 'Curtain',
        every: 11,
        rate: 22,
        ramp: [
          [0, 0.6],
          [0.4, 1],
          [0.7, 0.5],
          [1, 0.6],
        ],
        life: [4, 7],
        size: 16,
        color: '#3cff9a',
        opacity: 0.05,
        glow: 2.2,
        box: [[240, 6, 10], 8],
        angle: 15,
        speed: [3, 7],
        end: ['#7a4aff', 0],
        add: 8,
      },
      {
        name: 'Rays',
        every: 7,
        rate: 90,
        ramp: [
          [0, 0.4],
          [0.3, 1],
          [0.6, 0.3],
          [1, 0.4],
        ],
        life: [1.6, 3],
        size: 3.5,
        color: '#7affb4',
        opacity: 0.12,
        glow: 2.5,
        box: [[240, 2, 10], 12],
        angle: 2,
        speed: [18, 30],
        end: ['#9a5aff', 0],
        add: 2,
      },
    ]),
  nebula: () =>
    effect([
      bank([40, 20, 40], {
        name: 'Violet',
        particle: 9,
        color: '#6a3aff',
        opacity: 0.05,
        rate: 6,
        cover: undefined,
        add: 8,
        glow: 2,
      }),
      bank([40, 20, 40], {
        name: 'Teal',
        particle: 7,
        color: '#2adfd0',
        opacity: 0.04,
        rate: 5,
        cover: undefined,
        add: 6,
        glow: 2,
      }),
    ]),
}
