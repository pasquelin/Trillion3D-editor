import {
  mdiAccountBox,
  mdiBrightness1,
  mdiBrightness5,
  mdiCarSports,
  mdiMovieRoll,
  mdiRotateOrbit,
} from '@mdi/js'
import type { MaterialDesc } from '@/model/level'
import { mesh } from '../build'
import {
  ball,
  block,
  fill,
  gathered,
  ground,
  matte,
  metal,
  plain,
  post,
  softbox,
  spot,
  turned,
  turning,
  wall,
  type Environment,
} from './kit'

/** Sets for one subject: a plain background, lights placed by hand, nothing in the way. */

/** A plain backdrop standing behind the floor. */
const backdrop = (colour: string, z: number) =>
  wall('Backdrop', [40, 14, 0.2], [0, 7, z], matte(colour))

export const STUDIOS: readonly Environment[] = [
  {
    id: 'studioWhite',
    icon: mdiBrightness5,
    mood: plain('#f4f4f4', 0.8, 1.2),
    eye: [0, 1.4, 6],
    at: [0, 0.9, 0],
    actors: () => [
      ground(60, matte('#f2f2f2', 0.7)),
      backdrop('#f4f4f4', -8),
      // High key: big soft lights from above and both sides, almost no shadow.
      softbox('Top Softbox', '#ffffff', 22, [0, 4.2, 0], [4, 3]),
      softbox('Left Softbox', '#ffffff', 14, [-4, 2.6, 2], [2, 3], [0, 0.9, 0]),
      softbox('Right Softbox', '#ffffff', 14, [4, 2.6, 2], [2, 3], [0, 0.9, 0]),
      fill('#ffffff', '#e6e6e6', 1.2),
      ball('Subject', 0.8, [0, 0.8, 0], matte('#9a9a9a', 0.5)),
    ],
  },
  {
    id: 'studioBlack',
    icon: mdiBrightness1,
    mood: { ...plain('#000000', 0.02, 1.1), post: { vignette: 0.2 } },
    eye: [0, 1.2, 6],
    at: [0, 0.9, 0],
    actors: () => [
      // Polished: the rims of the subject double in it.
      ground(60, matte('#050505', 0.15)),
      // Low key: two rims from behind draw the edges, a weak top keeps the form.
      softbox('Left Rim', '#dfe8ff', 11, [-2.6, 1.6, -2], [0.5, 3], [0, 0.9, 0]),
      softbox('Right Rim', '#ffffff', 11, [2.6, 1.6, -2], [0.5, 3], [0, 0.9, 0]),
      softbox('Top', '#ffffff', 5, [0, 3.2, 0.4], [2, 2]),
      ball('Subject', 0.8, [0, 0.8, 0], metal('#bfc3c9', 0.3)),
    ],
  },
  {
    id: 'productTurntable',
    icon: mdiRotateOrbit,
    mood: plain('#d4d6da', 0.7, 1.1),
    eye: [0, 1.25, 3.4],
    at: [0, 0.62, 0],
    lens: 30,
    actors: () => {
      const table = mesh(
        'cylinder',
        'Turntable',
        { radiusTop: 0.65, radiusBottom: 0.65, height: 0.08 },
        {
          position: [0, 0.34, 0],
          material: matte('#2b2d31', 0.35),
          components: [turning(30)],
        },
      )
      return [
        ground(40, matte('#d4d6da', 0.7)),
        backdrop('#d4d6da', -6),
        post('Plinth', 0.7, 0.3, [0, 0, 0], matte('#c2c4c9', 0.6)),
        table,
        // Under the table, so it turns with it: put the product there.
        mesh(
          'torus',
          'Product',
          { radius: 0.3, tube: 0.09 },
          {
            position: [0, 0.32, 0],
            material: metal('#cfa44d', 0.25),
            parentId: table.id,
          },
        ),
        // Three lights: a key, a fill on the other side, a kicker from behind for the edge.
        softbox('Key', '#ffffff', 20, [-2.2, 2.6, 1.8], [1.6, 1.6], [0, 0.6, 0]),
        softbox('Fill', '#ffffff', 6, [2.6, 1.4, 1.8], [2, 2], [0, 0.6, 0]),
        softbox('Kicker', '#ffffff', 12, [1, 2.6, -2.6], [1, 1], [0, 0.6, 0]),
        fill('#f2f2f4', '#b8b9bc', 0.7),
      ]
    },
  },
  {
    id: 'portraitStudio',
    icon: mdiAccountBox,
    mood: {
      ...plain('#3c3f44', 0.1, 1.1),
      // Long lens, wide open, sharp on the face.
      post: { depthOfField: { focusDistance: 3.2, aperture: 2.8 }, vignette: 0.25 },
    },
    eye: [0, 1.55, 3.2],
    at: [0, 1.5, 0],
    lens: 28,
    actors: () => [
      ground(40, matte('#35373b')),
      backdrop('#44474c', -3),
      // Rembrandt: the key high on one side leaves a triangle of light on the far cheek.
      spot('Key', '#fff4e6', 16, [-1.6, 2.7, 1.8], [0, 1.55, 0], 18),
      softbox('Fill', '#e8eeff', 2, [2, 1.5, 1.8], [1.5, 2], [0, 1.5, 0]),
      spot('Hair Light', '#ffffff', 7, [0.8, 3, -1.6], [0, 1.65, 0], 22),
      ...gathered('Stand-in', [
        mesh(
          'capsule',
          'Shoulders',
          { radius: 0.22, length: 0.3 },
          {
            position: [0, 1.08, 0],
            rotation: [0, 0, 90],
            material: matte('#2d3036', 0.8),
          },
        ),
        post('Neck', 0.06, 0.16, [0, 1.3, 0], matte('#b69a84', 0.6)),
        ball('Head', 0.13, [0, 1.56, 0], matte('#b69a84', 0.6)),
      ]),
    ],
  },
  {
    id: 'greenScreen',
    icon: mdiMovieRoll,
    mood: plain('#00b140', 0.2, 1),
    eye: [0, 1.5, 8],
    at: [0, 1.3, 0],
    actors: () => {
      const chroma = matte('#00b140', 0.95)
      return [
        ground(40, chroma),
        wall('Screen', [40, 12, 0.2], [0, 6, -5], chroma),
        // Flat and even, four soft lights and a strong fill: a shadow on the green keys badly.
        ...[-5, 5].flatMap(x =>
          [-2, 3].map(z =>
            softbox(
              `Panel ${x < 0 ? 'L' : 'R'}${z}`,
              '#ffffff',
              30,
              [x, 5, z],
              [3, 3],
              [x * 0.4, 0, z],
            ),
          ),
        ),
        fill('#ffffff', '#d0d0d0', 1.2),
        ...gathered(
          'Tracking Marks',
          [-4, 0, 4].flatMap(x =>
            [2, 5].map(y =>
              block(`Mark ${x}-${y}`, [0.12, 0.12, 0.02], [x, y, -4.89], matte('#f4f4f4'), {
                castShadow: false,
              }),
            ),
          ),
        ),
        mesh(
          'capsule',
          'Stand-in',
          { radius: 0.28, length: 1.2 },
          { position: [0, 0.88, 0], material: matte('#8a8a8a') },
        ),
      ]
    },
  },
  {
    id: 'carShowroom',
    icon: mdiCarSports,
    mood: { ...plain('#0c0d10', 0.05, 1.1), post: { bloom: { intensity: 0.2, threshold: 1.2 } } },
    eye: [5.4, 1.2, 6.2],
    at: [0, 0.6, 0],
    lens: 35,
    actors: () => {
      const paint: MaterialDesc = {
        kind: 'physical',
        color: '#a0141c',
        roughness: 0.35,
        metalness: 0.6,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }
      return [
        ground(60, matte('#101114', 0.12)),
        // A long softbox overhead: its reflection runs along the bonnet and the roof.
        softbox('Overhead', '#f4f6ff', 60, [0, 5, 0], [8, 4]),
        softbox('Left Strip', '#ffffff', 10, [-5.5, 1.6, 0], [6, 0.5], [0, 0.5, 0]),
        softbox('Right Strip', '#ffffff', 10, [5.5, 1.6, 0], [6, 0.5], [0, 0.5, 0]),
        fill('#191c24', '#090a0c', 0.3),
        ...gathered('Stand-in Car', [
          block('Body', [1.8, 0.55, 4.4], [0, 0.62, 0], paint),
          block('Cabin', [1.56, 0.5, 2.1], [0, 1.12, -0.2], matte('#0e1014', 0.12)),
          ...[-1.45, 1.45].flatMap(z =>
            [-0.9, 0.9].map(x =>
              turned(
                post(`Wheel ${x}, ${z}`, 0.34, 0.26, [x, 0.21, z], matte('#14151a', 0.5)),
                [0, 0, 90],
              ),
            ),
          ),
        ]),
      ]
    },
  },
]
