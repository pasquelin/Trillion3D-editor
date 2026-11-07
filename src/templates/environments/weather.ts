import {
  mdiSnowflake,
  mdiWeatherCloudy,
  mdiWeatherDust,
  mdiWeatherFog,
  mdiWeatherLightningRainy,
  mdiWeatherRainy,
  mdiWeatherSnowyHeavy,
} from '@mdi/js'
import { hexToLinear } from '@shared/color'
import {
  blob,
  closedIn,
  effect,
  effectFiles,
  fill,
  fir,
  gathered,
  ground,
  haze,
  leafy,
  matte,
  OPEN_AIR,
  post,
  scattered,
  streetLamp,
  sunlight,
  testObjects,
  wet,
  type Environment,
} from './kit'

/** Grey and thick skies: where the air is left out, the background and the fog are one colour. */

/** Tall dark posts down both sides of the view, so the distance reads as they fade. */
const fadingPosts = (count: number, gap: number, height: number) =>
  gathered(
    'Posts',
    Array.from({ length: count }, (_, at) =>
      post(`Post ${at + 1}`, 0.16, height, [at % 2 === 0 ? -4 : 4, 0, -at * gap], matte('#26231f')),
    ),
  )

export const WEATHER: readonly Environment[] = [
  {
    id: 'overcast',
    icon: mdiWeatherCloudy,
    mood: { ...closedIn('#aab2b9', 40, 400), envIntensity: 0.6, exposure: 1.3 },
    eye: [0, 1.7, 10],
    at: [0, 1, 0],
    actors: () => [
      ground(800, matte('#66705a')),
      // A sun behind cloud: it barely marks a shadow, the fill does the lighting.
      sunlight('Sun', '#e8edf2', 0.6, 60, 30),
      fill('#c8d0d6', '#6f6f66', 2.2),
      ...testObjects('#8a5a48'),
    ],
  },
  {
    id: 'foggyMorning',
    icon: mdiWeatherFog,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1.3,
      exposure: 1.4,
      heightFog: {
        color: hexToLinear('#8f9aa3'),
        baseDensity: 0.035,
        falloff: 0.05,
        baseHeight: 0,
        directional: { exponent: 8, startDistance: 10, color: [0.4, 0.35, 0.28] },
      },
    },
    eye: [0, 1.6, 10],
    at: [0, 2, -30],
    actors: () => [
      ground(600, matte('#5a6650')),
      // In the picture, low: the fog glows around it.
      sunlight('Sun', '#fff2e0', 3, 14, 160),
      ...gathered(
        'Trees',
        Array.from({ length: 14 }, (_, at) =>
          leafy(`Tree ${at + 1}`, at % 2 === 0 ? -7 : 7, -at * 7, 11, '#39492f'),
        ).flat(),
      ),
    ],
  },
  {
    id: 'rainyDusk',
    icon: mdiWeatherRainy,
    mood: {
      ...closedIn('#1e2a36', 12, 120),
      envIntensity: 0.3,
      exposure: 1.4,
      post: { bloom: { intensity: 0.25, threshold: 1 } },
      values: { colorSaturationMaster: 0.85 },
    },
    eye: [0, 1.5, 9],
    at: [0, 1.6, -4],
    actors: () => [
      ground(300, wet('#1c1f24', 0.12)),
      sunlight('Last Light', '#9db4d0', 0.25, 12, 150),
      fill('#3a4a5c', '#14181d', 0.8),
      ...gathered('Street Lamps', [
        ...streetLamp('Lamp 1', -4, 2, '#ffc27a', 40),
        ...streetLamp('Lamp 2', 4, -7, '#ffc27a', 40),
      ]),
      effect('Rain', [0, 4, 3]),
    ],
    files: effectFiles({ Rain: 'rain' }),
  },
  {
    id: 'thunderstorm',
    icon: mdiWeatherLightningRainy,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1,
      exposure: 1.5,
      heightFog: haze(0.008, 0.03),
      // The engine's storm: thick dark clouds that flash from within.
      clouds: { stormAmount: 1, coverageBias: 0.1 },
    },
    eye: [0, 1.5, 11],
    at: [0, 4, 0],
    actors: () => [
      ground(800, wet('#2f352e', 0.3)),
      sunlight('Sun', '#aab8c8', 1.2, 35, 30),
      ...testObjects('#5f5048'),
      effect('Rain', [0, 4, 5]),
    ],
    files: effectFiles({ Rain: 'rain' }),
  },
  {
    id: 'snowyDay',
    icon: mdiSnowflake,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1.6,
      exposure: 1,
      heightFog: haze(0.002),
    },
    eye: [0, 1.7, 14],
    at: [0, 2, 0],
    actors: () => [
      ground(800, matte('#eef2f6', 0.85)),
      sunlight('Sun', '#fff4ea', 3.2, 25, -50),
      ...gathered('Snow Banks', [
        blob('Bank 1', [12, 1.6, 8], [-9, 0, -6], matte('#f2f5f8', 0.85)),
        blob('Bank 2', [18, 2.4, 10], [12, 0, -14], matte('#eef2f6', 0.85)),
      ]),
      ...gathered(
        'Firs',
        scattered(14, 14, 40, 11, (at, x, z, size) =>
          fir(`Fir ${at + 1}`, x, z, 9 * size, '#2d4a3a'),
        ),
      ),
      ...testObjects('#7c3b32'),
    ],
  },
  {
    id: 'blizzard',
    icon: mdiWeatherSnowyHeavy,
    mood: { ...closedIn('#d5dde4', 2, 45), envIntensity: 0.6, exposure: 1.2 },
    eye: [0, 1.6, 8],
    at: [0, 1.6, -10],
    actors: () => [
      ground(400, matte('#e6ebef', 0.85)),
      sunlight('Sun', '#ffffff', 0.8, 40, 30),
      fill('#e6edf3', '#b7c0c8', 2.2),
      ...gathered(
        'Firs',
        scattered(16, 7, 34, 13, (at, x, z, size) =>
          fir(`Fir ${at + 1}`, x, z, 8 * size, '#31453c'),
        ),
      ),
    ],
  },
  {
    id: 'sandstorm',
    icon: mdiWeatherDust,
    mood: {
      ...closedIn('#b98a52', 3, 70),
      envIntensity: 0.6,
      exposure: 1.2,
      values: { colorSaturationMaster: 0.9 },
    },
    eye: [0, 1.6, 10],
    at: [0, 1.6, -14],
    actors: () => [
      ground(500, matte('#b58a55')),
      sunlight('Sun', '#ffcf94', 1.5, 40, 120),
      fill('#d9a86a', '#6e4a2a', 1.6),
      ...fadingPosts(12, 5, 7),
      effect('Dust', [0, 1.2, 4]),
    ],
    files: effectFiles({ Dust: 'dust' }),
  },
]
