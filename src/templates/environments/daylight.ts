import {
  mdiBeach,
  mdiCactus,
  mdiForest,
  mdiImageFilterHdr,
  mdiWeatherPartlyCloudy,
  mdiWeatherSunny,
  mdiWeatherSunset,
  mdiWeatherSunsetUp,
} from '@mdi/js'
import {
  blob,
  block,
  gathered,
  ground,
  haze,
  leafy,
  matte,
  OPEN_AIR,
  peak,
  post,
  scattered,
  sunlight,
  testObjects,
  turned,
  wet,
  type Environment,
} from './kit'

/**
 * Open air under the engine's sky: the air is drawn and tints the sun itself by its height, so each
 * sun below is near white. A low sun lights the ground little and the sky less, which is why the
 * exposure rises as it sets, as a photographer's would.
 */

export const DAYLIGHT: readonly Environment[] = [
  {
    id: 'sunnyDay',
    icon: mdiWeatherSunny,
    mood: { ...OPEN_AIR, envIntensity: 1.2, exposure: 1, heightFog: haze(0.0015) },
    eye: [0, 1.7, 10],
    at: [0, 1, 0],
    actors: () => [
      ground(800, matte('#6b8f4e')),
      sunlight('Sun', '#fff6e8', 4, 55, 35),
      ...testObjects(),
    ],
  },
  {
    id: 'partlyCloudy',
    icon: mdiWeatherPartlyCloudy,
    mood: { ...OPEN_AIR, envIntensity: 1.3, exposure: 1.1, heightFog: haze(0.0015), clouds: true },
    eye: [0, 1.7, 10],
    at: [0, 2.2, 0],
    actors: () => [
      ground(800, matte('#5f8249')),
      // The clouds' shadows run over the ground with their wind.
      sunlight('Sun', '#fff6e8', 3.4, 50, -40, { castCloudShadows: true }),
      ...testObjects(),
    ],
  },
  {
    id: 'goldenHour',
    icon: mdiWeatherSunsetUp,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1.5,
      exposure: 2.2,
      heightFog: haze(0.003, 0.03),
      post: { bloom: { intensity: 0.15, threshold: 1.2 } },
      values: { colorSaturationMaster: 1.05 },
    },
    eye: [0, 1.5, 9],
    at: [0, 1, 0],
    actors: () => [
      ground(800, matte('#8a7a45')),
      sunlight('Sun', '#ffe9cf', 6, 9, -60),
      ...testObjects('#7c4a2d'),
    ],
  },
  {
    id: 'sunset',
    icon: mdiWeatherSunset,
    mood: {
      ...OPEN_AIR,
      envIntensity: 2,
      exposure: 3,
      heightFog: haze(0.002, 0.03),
      post: { bloom: { intensity: 0.3, threshold: 1 }, vignette: 0.2 },
    },
    eye: [0, 1.3, 16],
    at: [0, 3, 0],
    actors: () => [
      ground(800, matte('#3f3a30')),
      // In the picture, just over the horizon: everything stands against it.
      sunlight('Sun', '#ffffff', 8, 3, 172, { shaftBloom: true, shaftBloomScale: 0.4 }),
      ...gathered(
        'Silhouettes',
        [-14, -9, -5, 6, 11, 16].map((x, at) =>
          post(`Post ${at + 1}`, 0.14, 5 + (at % 3), [x, 0, -8 - at], matte('#14110d')),
        ),
      ),
    ],
  },
  {
    id: 'desertNoon',
    icon: mdiCactus,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1.4,
      exposure: 0.9,
      heightFog: { ...haze(0.002, 0.01), skyContribution: [1.25, 1, 0.75] },
      values: { colorSaturationMaster: 0.9, colorContrastMaster: 0.95 },
    },
    eye: [0, 1.7, 14],
    at: [0, 1.6, 0],
    actors: () => [
      ground(1000, matte('#d6b27a')),
      // Nearly overhead: short hard shadows.
      sunlight('Sun', '#fff1d6', 5, 78, 20),
      ...gathered('Dunes', [
        blob('Dune 1', [40, 7, 22], [-34, 0, -60], matte('#d1aa6f')),
        blob('Dune 2', [60, 11, 30], [38, 0, -90], matte('#cca46a')),
        blob('Dune 3', [28, 4, 18], [14, 0, -34], matte('#d9b57d')),
        blob('Dune 4', [90, 16, 40], [-60, 0, -170], matte('#c79f65')),
      ]),
      ...testObjects('#8f5a2f'),
    ],
  },
  {
    id: 'tropicalBeach',
    icon: mdiBeach,
    mood: { ...OPEN_AIR, envIntensity: 1.4, exposure: 1, heightFog: haze(0.001) },
    eye: [-3, 1.7, 13],
    at: [1, 1.8, -4],
    actors: () => {
      const palm = (name: string, x: number, z: number, lean: number) => [
        turned(post(name, 0.18, 7, [x, 0, z], matte('#7a6448')), [0, 0, lean]),
        blob(`${name} Crown`, [2.6, 0.7, 2.6], [x - lean * 0.06, 7.1, z], matte('#2f6b3a', 0.7)),
      ]
      return [
        ground(800, matte('#e3cfa0')),
        // Past the shore, a sheet of glossy water the sky shows in, just over the sand.
        block('Sea', [800, 1, 380], [0, -0.46, -200], wet('#1c8fa0', 0.08), {
          castShadow: false,
          physics: 'static',
        }),
        sunlight('Sun', '#fff5e0', 4.5, 62, -25),
        ...gathered('Palms', [...palm('Palm 1', -7, 0, 5), ...palm('Palm 2', -11, -3, -4)]),
      ]
    },
  },
  {
    id: 'forestClearing',
    icon: mdiForest,
    mood: {
      ...OPEN_AIR,
      envIntensity: 0.9,
      exposure: 1.2,
      // A thin mist in which the sun's beams show between the crowns.
      heightFog: { ...haze(0.006, 0.08), volumetric: { anisotropy: 0.3 } },
      values: { colorSaturationMaster: 1.05 },
    },
    eye: [0, 1.6, 15],
    at: [0, 2.6, 0],
    actors: () => [
      ground(300, matte('#4a5a2c')),
      sunlight('Sun', '#fff0d0', 3.5, 38, 130, { fogScattering: 4 }),
      ...gathered(
        'Trees',
        scattered(18, 13, 26, 7, (at, x, z, size) =>
          leafy(`Tree ${at + 1}`, x, z, 13 * size, at % 3 === 0 ? '#3c6a2b' : '#477a30'),
        ),
      ),
      ...testObjects('#6f5a36'),
    ],
  },
  {
    id: 'alpineDawn',
    icon: mdiImageFilterHdr,
    mood: { ...OPEN_AIR, envIntensity: 1.6, exposure: 2, heightFog: haze(0.0012, 0.01) },
    eye: [0, 2, 22],
    at: [0, 14, -100],
    actors: () => [
      ground(1400, matte('#c9d3dc', 0.85)),
      // Low and from the side: the east faces catch it and the valley stays blue.
      sunlight('Sun', '#ffd9c2', 5, 6, -75),
      ...gathered('Peaks', [
        peak('Peak 1', 70, 110, [-70, 0, -200], matte('#dfe5ea', 0.75)),
        peak('Peak 2', 95, 165, [30, 0, -290], matte('#e6ebf0', 0.75)),
        peak('Peak 3', 60, 85, [115, 0, -190], matte('#d7dee4', 0.75)),
        peak('Peak 4', 110, 140, [-190, 0, -330], matte('#dfe5ea', 0.75)),
      ]),
    ],
  },
]
