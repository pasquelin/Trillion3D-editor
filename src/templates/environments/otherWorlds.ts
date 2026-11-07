import {
  mdiAlien,
  mdiDoorSliding,
  mdiMoonFull,
  mdiRocketLaunch,
  mdiVolcano,
  mdiWaves,
} from '@mdi/js'
import { hexToLinear } from '@shared/color'
import { mesh } from '../build'
import {
  ball,
  blob,
  block,
  closedIn,
  effect,
  effectFiles,
  fill,
  gathered,
  glow,
  ground,
  haze,
  lamp,
  matte,
  metal,
  moonDisc,
  OPEN_AIR,
  peak,
  plain,
  room,
  scattered,
  softbox,
  stars,
  sunlight,
  testObjects,
  toward,
  type Environment,
} from './kit'

/** Places the Earth's air does not reach: the mood is a field of the sky or none at all. */

const SEA = '#06343f'

export const OTHER_WORLDS: readonly Environment[] = [
  {
    id: 'underwater',
    icon: mdiWaves,
    mood: {
      ...plain(SEA, 0.3, 1.3),
      // Water rather than air: thick and uniform, half the light gone every 11 m, the sun in beams.
      heightFog: {
        ...haze(0.09, 0),
        color: hexToLinear(SEA),
        volumetric: { anisotropy: 0.6 },
      },
      values: { sceneColorTintRed: 0.7 },
    },
    eye: [0, 2, 12],
    at: [0, 3, 0],
    gravity: 2,
    actors: () => [
      ground(300, matte('#b5a77e', 0.95)),
      // The surface shows from below and lets the sun down through it.
      block('Surface', [300, 0.02, 300], [0, 22, 0], glow('#2c9aa0', 0.6), { castShadow: false }),
      sunlight('Sun', '#9fe6e0', 1.8, 75, 150, { fogScattering: 6 }),
      fill('#3a8f96', '#0d2c30', 0.7),
      ...gathered(
        'Reef',
        scattered(16, 4, 22, 29, (at, x, z, size) =>
          at % 3 === 0
            ? [
                block(
                  `Weed ${at + 1}`,
                  [0.12, 5 * size, 0.12],
                  [x, 2.5 * size, z],
                  matte('#2e6b4a'),
                ),
              ]
            : [
                blob(
                  `Rock ${at + 1}`,
                  [1.8 * size, 1.1 * size, 1.5 * size],
                  [x, 0.3, z],
                  matte('#6d6a5c'),
                ),
              ],
        ),
      ),
      effect('Plankton', [0, 2, 5]),
    ],
    files: effectFiles({ Plankton: 'dust' }),
  },
  {
    id: 'deepSpace',
    icon: mdiRocketLaunch,
    mood: {
      ...plain('#000000', 0, 1),
      post: { bloom: { intensity: 0.5, threshold: 1 } },
    },
    eye: [4, 2.2, 14],
    at: [-4, 0.8, -6],
    gravity: 0,
    actors: () => [
      // No sky to fill the shadows: what the sun misses is black, but for the planet's glow.
      ground(24, metal('#3a3e45', 0.45)),
      sunlight('Star', '#ffffff', 6, 14, -125),
      moonDisc('Star Disc', 26, toward(14, -125, 640), '#fff7e6'),
      fill('#1b2a44', '#000000', 0.08),
      {
        ...mesh(
          'sphere',
          'Planet',
          { radius: 70 },
          { position: [-60, -14, -190], material: matte('#3a5d8f', 0.8) },
        ),
        castShadow: false,
      },
      {
        ...mesh(
          'sphere',
          'Moon',
          { radius: 8 },
          { position: [24, 22, -130], material: matte('#8a8782') },
        ),
        castShadow: false,
      },
      ...stars(160, 620, 31),
      ...testObjects('#7c8896'),
    ],
  },
  {
    id: 'moonSurface',
    icon: mdiMoonFull,
    mood: plain('#000000', 0, 0.9),
    eye: [0, 1.7, 12],
    at: [0, 1.8, 0],
    gravity: 1.62,
    actors: () => [
      ground(800, matte('#77756f', 1)),
      // A hard low sun with nothing to soften it: shadows are black and long.
      sunlight('Sun', '#ffffff', 8, 20, -110),
      fill('#20242c', '#0e0e0e', 0.1),
      moonDisc('Earth', 16, toward(14, 160, 420), '#6d9bd6'),
      ...stars(120, 480, 37),
      ...gathered(
        'Craters',
        scattered(9, 6, 36, 41, (at, x, z, size) => [
          mesh(
            'torus',
            `Crater ${at + 1}`,
            { radius: 2.4 * size, tube: 0.4 * size },
            {
              position: [x, 0, z],
              rotation: [90, 0, 0],
              scale: [1, 1, 0.5],
              material: matte('#6f6d67', 1),
            },
          ),
        ]),
      ),
      ...testObjects('#8f8d86'),
    ],
  },
  {
    id: 'alienPlanet',
    icon: mdiAlien,
    mood: {
      ...OPEN_AIR,
      envIntensity: 1.3,
      exposure: 1.1,
      // The air scatters red and blue and lets green through: a violet day.
      air: { rayleighScattering: [0.02, 0.005, 0.03] },
      heightFog: haze(0.004),
      values: { colorSaturationMaster: 1.1 },
    },
    eye: [0, 1.7, 14],
    at: [0, 6, -30],
    gravity: 5,
    actors: () => [
      ground(800, matte('#1f6e6a', 0.8)),
      sunlight('Sun', '#ffd9f0', 4, 30, 40),
      moonDisc('Giant Moon', 60, toward(26, 170, 420), '#d9b98a'),
      ...gathered(
        'Spires',
        scattered(14, 18, 60, 43, (at, x, z, size) => [
          peak(`Spire ${at + 1}`, 2.4 * size, 26 * size, [x, 0, z - 60], matte('#37245e', 0.5)),
        ]),
      ),
      ...testObjects('#c23f8c'),
    ],
  },
  {
    id: 'lavaCavern',
    icon: mdiVolcano,
    mood: {
      ...closedIn('#060302', 6, 70, '#1a0803'),
      envIntensity: 0.05,
      exposure: 1.1,
      post: { bloom: { intensity: 0.7, threshold: 1 } },
    },
    eye: [0, 2.2, 13],
    at: [0, 1.4, -4],
    actors: () => {
      const basalt = matte('#181412', 0.9)
      return [
        ground(160, basalt),
        fill('#2a1208', '#050201', 0.3),
        ...gathered('Lava', [
          block('Lava River', [5, 0.04, 70], [3, 0.02, -14], glow('#ff4a10', 3), {
            castShadow: false,
          }),
          block('Lava Pool', [18, 0.04, 9], [-3, 0.02, -24], glow('#ff5a14', 3.4), {
            castShadow: false,
          }),
        ]),
        ...[-8, -18, -28].map((z, at) =>
          lamp(`Lava Glow ${at + 1}`, '#ff5a1e', 22, [3, 0.9, z], { reach: 24 }),
        ),
        lamp('Pool Glow', '#ff5a1e', 30, [-3, 1, -24], { reach: 28 }),
        ...gathered(
          'Rocks',
          // None behind the viewer: the arc closes the picture, and the camera stands clear of it.
          scattered(24, 16, 34, 47, (at, x, z, size) =>
            z > 12
              ? []
              : [blob(`Rock ${at + 1}`, [6 * size, 8 * size, 6 * size], [x, 2, z - 8], basalt)],
          ),
        ),
        ...gathered(
          'Roof',
          scattered(12, 4, 26, 53, (at, x, z, size) => [
            peak(`Stalactite ${at + 1}`, 1.4 * size, 7 * size, [x, 16, z - 8], basalt, true),
          ]),
        ),
      ]
    },
  },
  {
    id: 'sciFiCorridor',
    icon: mdiDoorSliding,
    mood: {
      ...closedIn('#070b10', 15, 70),
      envIntensity: 0.05,
      exposure: 1.1,
      post: { bloom: { intensity: 0.5, threshold: 1 } },
    },
    eye: [0, 1.6, 14],
    at: [0, 1.6, -8],
    lens: 62,
    actors: () => {
      const hull = metal('#3a4048', 0.4)
      const bays = [12, 8, 4, 0, -4, -8, -12, -16]
      return [
        ...room(5, 40, 3.2, {
          floor: metal('#23272d', 0.32),
          walls: hull,
          ceiling: metal('#2c3138', 0.45),
        }),
        fill('#0e1722', '#050709', 0.3),
        ...gathered('Frames', [
          ...bays.flatMap(z => [
            block(`Rib L${z}`, [0.3, 3.2, 0.4], [-2.35, 1.6, z], metal('#59616b', 0.35)),
            block(`Rib R${z}`, [0.3, 3.2, 0.4], [2.35, 1.6, z], metal('#59616b', 0.35)),
            block(`Rib Top${z}`, [5, 0.3, 0.4], [0, 3.05, z], metal('#59616b', 0.35)),
          ]),
          block('Left Strip', [0.05, 0.05, 40], [-2.2, 0.12, 0], glow('#21e6ff', 6), {
            castShadow: false,
          }),
          block('Right Strip', [0.05, 0.05, 40], [2.2, 0.12, 0], glow('#21e6ff', 6), {
            castShadow: false,
          }),
          block('Ceiling Strip', [0.3, 0.03, 40], [0, 3.17, 0], glow('#cfe6ff', 3), {
            castShadow: false,
          }),
          block('Door', [4, 3, 0.2], [0, 1.5, -19.8], metal('#7c858f', 0.3)),
          ball('Door Lamp', 0.12, [0, 2.8, -19.6], glow('#ff3030', 9)),
        ]),
        ...bays.map(z => softbox(`Bay Light ${z}`, '#d5e7ff', 7, [0, 3.14, z + 2], [1.2, 0.4])),
        lamp('Door Glow', '#ff3030', 2.5, [0, 2.6, -19], { reach: 8 }),
      ]
    },
  },
]
