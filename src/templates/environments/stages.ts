import { mdiDramaMasks, mdiGuitarElectric, mdiStadium } from '@mdi/js'
import { hexToLinear } from '@shared/color'
import {
  ball,
  block,
  closedIn,
  fill,
  gathered,
  glow,
  ground,
  haze,
  lamp,
  matte,
  metal,
  post,
  spot,
  wall,
  type Environment,
} from './kit'

/**
 * Shows: a dark house and lights that carve the air. A fog this thin scatters little, so each spot
 * asks the volume for more than its own share (`fogScattering`) rather than blinding the floor.
 */

const house = (colour: string, density: number) =>
  ({
    background: colour,
    toneMapping: 'aces',
    heightFog: {
      ...haze(density, 0.05),
      color: hexToLinear(colour),
      volumetric: { anisotropy: 0.05 },
    },
  }) satisfies Partial<Environment['mood']>

const BEAM = { fields: { fogScattering: 6 } }

export const STAGES: readonly Environment[] = [
  {
    id: 'theatreStage',
    icon: mdiDramaMasks,
    mood: { ...house('#050404', 0.012), envIntensity: 0.05, exposure: 1.2 },
    eye: [0, 2.4, 16],
    at: [0, 2.4, 0],
    actors: () => {
      const curtain = matte('#6e0f14', 0.85)
      return [
        ground(80, matte('#0e0b0a')),
        fill('#191311', '#050403', 0.25),
        ...gathered('Stage', [
          wall('Boards', [16, 1, 10], [0, 0.5, -3], matte('#5b3a22', 0.55)),
          wall('Back Curtain', [16, 8, 0.3], [0, 5, -8], curtain),
          wall('Left Curtain', [3, 9, 0.4], [-7.5, 5.5, 1.5], curtain),
          wall('Right Curtain', [3, 9, 0.4], [7.5, 5.5, 1.5], curtain),
          wall('Valance', [16, 2, 0.4], [0, 9, 1.5], curtain),
          ...[-5, -2.5, 0, 2.5, 5].map(x =>
            ball(`Footlight ${x}`, 0.07, [x, 1.08, 1.7], glow('#ffcf8a', 5)),
          ),
          ...[-6, -3, 0, 3, 6].flatMap(x =>
            [7, 9.5].map(z =>
              block(`Seat ${x}, ${z}`, [2.4, 0.9, 0.9], [x, 0.45, z], matte('#3a0d10')),
            ),
          ),
        ]),
        // Three spots from over the house, and footlights to lift the faces.
        spot('Centre Spot', '#ffe0b0', 560, [0, 10, 9], [0, 1, -2], 15, BEAM),
        spot('Left Spot', '#ffd9a8', 380, [-7, 10, 7], [-3.5, 1, -2], 16, BEAM),
        spot('Right Spot', '#ffd9a8', 380, [7, 10, 7], [3.5, 1, -2], 16, BEAM),
        ...[-4, 0, 4].map(x =>
          lamp(`Footlight Glow ${x}`, '#ffcf8a', 1.4, [x, 1.2, 1.6], { reach: 5 }),
        ),
      ]
    },
  },
  {
    id: 'concertStage',
    icon: mdiGuitarElectric,
    mood: {
      ...house('#040407', 0.02),
      envIntensity: 0.05,
      exposure: 1.1,
      post: { bloom: { intensity: 0.6, threshold: 1 } },
    },
    eye: [0, 2, 18],
    at: [0, 4, 0],
    actors: () => {
      const colours = ['#ff2bb0', '#21e6ff', '#ffb02b', '#ffb02b', '#21e6ff', '#ff2bb0']
      const heads = [-10, -6, -2, 2, 6, 10]
      return [
        ground(120, matte('#0b0b0f', 0.5)),
        fill('#10101c', '#040406', 0.25),
        ...gathered('Stage', [
          wall('Deck', [24, 1.4, 12], [0, 0.7, -3], matte('#17171c', 0.5)),
          block('LED Wall', [20, 8, 0.3], [0, 5.5, -9], glow('#3a1a70', 1.2), {
            castShadow: false,
          }),
          block('Truss', [24, 0.5, 0.5], [0, 10, -1], metal('#3a3c42', 0.5)),
          post('Left Tower', 0.25, 10, [-12, 0, -1], metal('#3a3c42', 0.5)),
          post('Right Tower', 0.25, 10, [12, 0, -1], metal('#3a3c42', 0.5)),
          block('Left Speakers', [2, 4, 1.4], [-10.5, 3.4, 3], matte('#0e0e12')),
          block('Right Speakers', [2, 4, 1.4], [10.5, 3.4, 3], matte('#0e0e12')),
        ]),
        ...heads.map((x, at) =>
          spot(
            `Beam ${at + 1}`,
            colours[at] ?? '#ffffff',
            480,
            [x, 9.6, -1],
            [-x * 0.6, 1.4, 4],
            11,
            { fields: { fogScattering: 8 } },
          ),
        ),
      ]
    },
  },
  {
    id: 'stadiumLights',
    icon: mdiStadium,
    mood: {
      ...closedIn('#070a12', 120, 420, '#0b0f18'),
      envIntensity: 0.1,
      exposure: 1.2,
      post: { bloom: { intensity: 0.5, threshold: 1 } },
    },
    eye: [0, 16, 66],
    at: [0, 0, 0],
    actors: () => {
      const line = matte('#e8ece8')
      const stripe = (name: string, size: [number, number], x: number, z: number) =>
        block(name, [size[0], 0.02, size[1]], [x, 0.01, z], line, { castShadow: false })
      const towers: [number, number][] = [
        [-68, -46],
        [68, -46],
        [-68, 46],
        [68, 46],
      ]
      return [
        ground(320, matte('#141a15')),
        fill('#14203a', '#07080a', 0.3),
        ...gathered('Pitch', [
          block('Grass', [105, 0.02, 68], [0, 0, 0], matte('#2f6b33'), { castShadow: false }),
          stripe('Touchline N', [105, 0.15], 0, -34),
          stripe('Touchline S', [105, 0.15], 0, 34),
          stripe('Goal Line W', [0.15, 68], -52.5, 0),
          stripe('Goal Line E', [0.15, 68], 52.5, 0),
          stripe('Halfway Line', [0.15, 68], 0, 0),
        ]),
        ...gathered('Stands', [
          wall('Stand N', [130, 14, 18], [0, 7, -60], matte('#1d2127')),
          wall('Stand W', [18, 14, 100], [-78, 7, 0], matte('#1d2127')),
          wall('Stand E', [18, 14, 100], [78, 7, 0], matte('#1d2127')),
        ]),
        ...gathered(
          'Towers',
          towers.flatMap(([x, z], at) => [
            post(`Mast ${at + 1}`, 0.5, 40, [x, 0, z], metal('#50545c', 0.5)),
            block(`Lamps ${at + 1}`, [7, 4, 0.5], [x, 41, z], glow('#f4f6ff', 10), {
              castShadow: false,
              rotation: [0, x * z > 0 ? -35 : 35, 0],
            }),
          ]),
        ),
        // At some 74 m each and slanting: the four together put about 2.4 lux on the grass.
        ...towers.map(([x, z], at) =>
          spot(`Flood ${at + 1}`, '#f4f6ff', 6000, [x, 40, z], [x * 0.25, 0, z * 0.25], 38),
        ),
      ]
    },
  },
]
