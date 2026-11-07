import { mdiImageFrame, mdiLandslide, mdiOfficeBuilding, mdiSofa, mdiWarehouse } from '@mdi/js'
import {
  ball,
  blob,
  block,
  fill,
  gathered,
  glow,
  ground,
  haze,
  lamp,
  matte,
  metal,
  peak,
  plain,
  post,
  room,
  scattered,
  softbox,
  spot,
  sunlight,
  wall,
  type Environment,
} from './kit'

/** Closed rooms: the sky light barely counts, so what lights them is what hangs in them. */

export const INTERIORS: readonly Environment[] = [
  {
    id: 'indoorWarm',
    icon: mdiSofa,
    mood: { ...plain('#1a1510', 0.1, 1.2), values: { colorSaturationMaster: 1.05 } },
    eye: [-2.4, 1.3, 3.2],
    at: [0.4, 0.9, -1.6],
    lens: 60,
    actors: () => [
      ...room(7, 8, 2.8, {
        floor: matte('#6a4a30', 0.45),
        walls: matte('#cdbfa8', 0.85),
        ceiling: matte('#e8e0d0'),
      }),
      fill('#5c4a38', '#2a2018', 0.6),
      lamp('Table Lamp', '#ffc98a', 8, [2.4, 1.05, -2.7], { shadow: true }),
      lamp('Floor Lamp', '#ffb877', 6, [-2.7, 1.6, -3], { reach: 9 }),
      ...gathered('Furniture', [
        block('Rug', [3.4, 0.02, 2.4], [0, 0.01, -1.6], matte('#7a3a2c')),
        block('Sofa Seat', [2.4, 0.42, 0.95], [0, 0.21, -3.2], matte('#8a7a66')),
        block('Sofa Back', [2.4, 0.5, 0.25], [0, 0.65, -3.6], matte('#8a7a66')),
        block('Coffee Table', [1.1, 0.06, 0.6], [0, 0.4, -1.6], matte('#4d3322', 0.4)),
        block('Side Table', [0.5, 0.6, 0.5], [2.4, 0.3, -2.7], matte('#4d3322', 0.4)),
        ball('Table Lamp Shade', 0.16, [2.4, 0.86, -2.7], glow('#ffcf9a', 2)),
        post('Floor Lamp Stand', 0.02, 1.5, [-2.7, 0, -3], metal('#3a342c', 0.4)),
        ball('Floor Lamp Shade', 0.18, [-2.7, 1.6, -3], glow('#ffc78e', 2)),
      ]),
    ],
  },
  {
    id: 'indoorOffice',
    icon: mdiOfficeBuilding,
    mood: plain('#c8d8e8', 0.3, 1.1),
    eye: [-5, 1.5, 3.8],
    at: [1.5, 1, -2.2],
    lens: 60,
    actors: () => {
      const walls = matte('#d9dbde', 0.8)
      const [width, depth, height] = [12, 9, 2.9]
      const panels = [-3.6, 0, 3.6].flatMap(x => [-2.2, 2.2].map((z): [number, number] => [x, z]))
      return [
        ground([width + 0.6, depth + 0.6], matte('#5b6068')),
        wall('Back Wall', [width + 0.6, height, 0.3], [0, height / 2, -depth / 2 - 0.15], walls),
        wall('Left Wall', [0.3, height, depth], [-width / 2 - 0.15, height / 2, 0], walls),
        wall('Front Wall', [width + 0.6, height, 0.3], [0, height / 2, depth / 2 + 0.15], walls),
        wall('Ceiling', [width + 0.6, 0.3, depth + 0.6], [0, height + 0.15, 0], matte('#e4e5e7')),
        // The right wall is a sill, a lintel and pillars: the sun comes in between them.
        wall('Sill', [0.3, 0.8, depth], [width / 2 + 0.15, 0.4, 0], walls),
        wall('Lintel', [0.3, 0.4, depth], [width / 2 + 0.15, height - 0.2, 0], walls),
        ...[-3, 0, 3].map((z, at) =>
          wall(`Window Pillar ${at + 1}`, [0.3, 1.7, 0.3], [width / 2 + 0.15, 1.65, z], walls),
        ),
        sunlight('Sun', '#fff4e4', 4, 32, 75),
        fill('#dfe6ee', '#5a5e64', 0.5),
        ...panels.map(([x, z], at) =>
          softbox(`Ceiling Panel ${at + 1}`, '#f2f5ff', 10, [x, height - 0.02, z], [1.2, 0.6]),
        ),
        ...gathered(
          'Light Panels',
          panels.map(([x, z], at) =>
            block(`Panel ${at + 1}`, [1.2, 0.02, 0.6], [x, height - 0.01, z], glow('#eef2ff', 2), {
              castShadow: false,
            }),
          ),
        ),
        ...gathered(
          'Desks',
          panels.flatMap(([x, z], at) => [
            block(`Desk ${at + 1}`, [1.6, 0.04, 0.8], [x, 0.74, z], matte('#b7a88f', 0.5)),
            block(`Desk Leg ${at + 1}`, [1.4, 0.72, 0.05], [x, 0.36, z - 0.3], matte('#3b3d42')),
            block(`Screen ${at + 1}`, [0.6, 0.36, 0.03], [x, 1, z - 0.2], matte('#17181b', 0.25)),
          ]),
        ),
      ]
    },
  },
  {
    id: 'warehouse',
    icon: mdiWarehouse,
    mood: {
      ...plain('#1b1e23', 0.15, 1.2),
      fog: { color: '#20242a', near: 20, far: 120 },
    },
    eye: [0, 1.7, 17],
    at: [0, 3, -6],
    actors: () => {
      const racks = [-13, -7, 7, 13].flatMap((x, at) => [
        block(`Rack ${at + 1}`, [2, 5, 20], [x, 2.5, -2], matte('#2f5a86', 0.5)),
        ...[0, 1, 2].map(row =>
          block(
            `Crate ${at + 1}-${row + 1}`,
            [1.6, 1.2, 1.6],
            [x + (at < 2 ? 1.9 : -1.9), 0.6 + row * 1.2, -8 + row * 5],
            matte('#8d6e4a'),
          ),
        ),
      ])
      return [
        ...room(40, 40, 10, {
          floor: matte('#6f7072', 0.6),
          walls: matte('#565b60', 0.7),
          ceiling: matte('#33363b'),
        }),
        fill('#3b4048', '#17181b', 0.4),
        ...[-14, 0, 14].flatMap(z =>
          [-9, 9].map(x =>
            // Only the middle pair throws shadows: six shadowed lamps for one hall cost too much.
            spot(`High Bay ${x < 0 ? 'L' : 'R'}${z}`, '#f6efe0', 70, [x, 9.5, z], [x, 0, z], 62, {
              shadow: z === 0,
            }),
          ),
        ),
        ...gathered('Racks', racks),
      ]
    },
  },
  {
    id: 'museumGallery',
    icon: mdiImageFrame,
    mood: plain('#26262a', 0.2, 1.1),
    eye: [0, 1.6, 7],
    at: [0, 1.7, -6],
    actors: () => {
      const pieces: [number, number][] = [
        [-5, -7.9],
        [0, -7.9],
        [5, -7.9],
      ]
      return [
        ...room(20, 16, 5, {
          floor: matte('#b9b3a8', 0.25),
          walls: matte('#efeeea', 0.85),
          ceiling: matte('#f5f4f0'),
        }),
        softbox('Skylight', '#f6f3ea', 18, [0, 4.95, 0], [12, 3]),
        fill('#e8e4da', '#8d8880', 0.5),
        ...pieces.map(([x, z], at) =>
          spot(`Track Spot ${at + 1}`, '#fff1dc', 28, [x, 4.8, z + 3.4], [x, 1.9, z], 20),
        ),
        ...gathered('Works', [
          ...pieces.flatMap(([x, z], at) => [
            block(`Frame ${at + 1}`, [2.2, 1.6, 0.08], [x, 1.9, z], matte('#2c261f', 0.5)),
            block(`Canvas ${at + 1}`, [1.9, 1.3, 0.1], [x, 1.9, z], matte('#8a8f94')),
          ]),
          block('Plinth', [0.8, 1.1, 0.8], [2.6, 0.55, -1], matte('#f2f1ed', 0.8)),
          ball('Sculpture', 0.35, [2.6, 1.45, -1], metal('#b08d57', 0.3)),
        ]),
        spot('Plinth Spot', '#fff1dc', 16, [2.6, 4.8, 1.5], [2.6, 1.2, -1], 14),
      ]
    },
  },
  {
    id: 'cave',
    icon: mdiLandslide,
    mood: {
      ...plain('#030303', 0.03, 1.3),
      // Damp air that shows the beam from the roof.
      heightFog: {
        ...haze(0.02, 0.1),
        color: [0.002, 0.002, 0.003],
        volumetric: { anisotropy: 0.1 },
      },
    },
    eye: [0, 1.5, 7],
    at: [0, 2, -3],
    actors: () => {
      const rock = matte('#2f2b27', 0.95)
      return [
        ground(120, matte('#2b2622', 0.95)),
        ...gathered(
          'Walls',
          scattered(22, 15, 19, 17, (at, x, z, size) => [
            blob(`Rock ${at + 1}`, [5 * size, 9 * size, 5 * size], [x, 3, z], rock),
          ]),
        ),
        ...gathered(
          'Roof',
          scattered(14, 2, 12, 19, (at, x, z, size) => [
            blob(`Roof Rock ${at + 1}`, [6 * size, 2.2 * size, 6 * size], [x, 12, z], rock),
          ]),
        ),
        ...gathered(
          'Spikes',
          scattered(16, 3, 10, 23, (at, x, z, size) => [
            at % 2 === 0
              ? peak(`Stalagmite ${at + 1}`, 0.35 * size, 2.2 * size, [x, 0, z], rock)
              : peak(`Stalactite ${at + 1}`, 0.3 * size, 2.4 * size, [x, 10.5, z], rock, true),
          ]),
        ),
        // The day falling through a gap in the roof, and a torch's warmth to answer it.
        spot('Shaft', '#a8c8d8', 240, [1.5, 9, -5], [0, 0, -4], 14, {
          shadow: false,
          fields: { fogScattering: 8 },
        }),
        lamp('Torch', '#ff9a50', 5, [-3.4, 1.7, -1], { shadow: true }),
        post('Torch Stick', 0.03, 1.5, [-3.4, 0, -1], matte('#2a1c12')),
        ball('Torch Flame', 0.07, [-3.4, 1.58, -1], glow('#ff9a50', 8)),
        fill('#141618', '#060504', 0.2),
      ]
    },
  },
]
