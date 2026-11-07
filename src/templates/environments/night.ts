import {
  mdiCampfire,
  mdiCityVariantOutline,
  mdiGhostOutline,
  mdiLedStrip,
  mdiWeatherNight,
} from '@mdi/js'
import {
  ball,
  block,
  closedIn,
  effect,
  effectFiles,
  fill,
  gathered,
  glow,
  ground,
  lamp,
  leafy,
  matte,
  moonDisc,
  post,
  room,
  scattered,
  spot,
  stars,
  streetLamp,
  sunlight,
  testObjects,
  toward,
  turned,
  wall,
  wet,
  type Environment,
} from './kit'

/** After dark: a plain dark sky, a faint fill, and lamps that do the lighting. */

/** A dark house front with a few lit windows, on the far side of the street. */
function houseFront(name: string, x: number, width: number, height: number) {
  const windows = [0.28, 0.72].flatMap(across =>
    [0.3, 0.68].map((up, row) =>
      block(
        `${name} Window ${across < 0.5 ? 'L' : 'R'}${row + 1}`,
        [1.1, 1.5, 0.1],
        [x - width / 2 + width * across, height * up, -18.4],
        glow('#ffd79a', 1.6),
        { castShadow: false },
      ),
    ),
  )
  return [wall(name, [width, height, 3], [x, height / 2, -20], matte('#1a1e27')), ...windows]
}

export const NIGHT: readonly Environment[] = [
  {
    id: 'blueHour',
    icon: mdiCityVariantOutline,
    mood: {
      ...closedIn('#1c2c4c', 30, 220),
      envIntensity: 0.4,
      exposure: 1.5,
      post: { bloom: { intensity: 0.3, threshold: 1 } },
    },
    eye: [0, 1.6, 10],
    at: [0, 2.6, -14],
    actors: () => [
      ground(400, wet('#2a2e36', 0.35)),
      fill('#3b5a8c', '#141a26', 1.1),
      ...gathered('Street Lamps', [
        ...streetLamp('Lamp 1', -5, 2, '#ffc98a', 30),
        ...streetLamp('Lamp 2', 5, -5, '#ffc98a', 30),
        ...streetLamp('Lamp 3', -5, -12, '#ffc98a', 30),
      ]),
      ...gathered('Houses', [
        ...houseFront('House 1', -11, 11, 11),
        ...houseFront('House 2', 1, 9, 14),
        ...houseFront('House 3', 12, 10, 9),
      ]),
    ],
  },
  {
    id: 'moonlitNight',
    icon: mdiWeatherNight,
    mood: { ...closedIn('#070b16', 40, 260, '#0b1220'), envIntensity: 0.15, exposure: 1.6 },
    eye: [0, 1.7, 10],
    at: [0, 3.2, 0],
    actors: () => [
      ground(800, matte('#1f2a2e')),
      sunlight('Moon', '#9fb8e8', 0.9, 24, 155),
      moonDisc('Moon Disc', 7, toward(24, 155, 280), '#e8edf5'),
      fill('#1a2848', '#07090e', 0.35),
      ...stars(90, 320, 3),
      ...testObjects('#49566a'),
    ],
  },
  {
    id: 'neonNight',
    icon: mdiLedStrip,
    mood: {
      ...closedIn('#05060c', 15, 90, '#0a0c18'),
      envIntensity: 0.2,
      exposure: 1.2,
      post: { bloom: { intensity: 0.8, threshold: 1 } },
      values: { colorSaturationMaster: 1.15, chromaticAberration: 0.2 },
    },
    eye: [0, 1.4, 12],
    at: [0, 1.8, -6],
    actors: () => {
      const walls = matte('#14151c', 0.6)
      return [
        ground(120, wet('#0b0c11', 0.08)),
        fill('#1a1f3a', '#050508', 0.5),
        ...gathered('Alley', [
          wall('Left Wall', [1, 12, 40], [-6, 6, -6], walls),
          wall('Right Wall', [1, 12, 40], [6, 6, -6], walls),
          block('Pink Tube', [0.12, 0.12, 8], [-5.4, 3.2, -2], glow('#ff2bb0', 9), {
            castShadow: false,
          }),
          block('Cyan Tube', [0.12, 3, 0.12], [5.4, 2.6, -6], glow('#21e6ff', 9), {
            castShadow: false,
          }),
          block('Amber Sign', [2.6, 0.7, 0.1], [5.4, 4.4, 1], glow('#ffb02b', 6), {
            castShadow: false,
            rotation: [0, 90, 0],
          }),
          block('Violet Tube', [7, 0.12, 0.12], [0, 5, -18], glow('#8a3bff', 9), {
            castShadow: false,
          }),
        ]),
        lamp('Pink Glow', '#ff2bb0', 9, [-4.8, 3, -2], { reach: 14 }),
        lamp('Cyan Glow', '#21e6ff', 8, [4.8, 2.6, -6], { reach: 14 }),
        lamp('Amber Glow', '#ffb02b', 6, [4.6, 4.2, 1], { reach: 12 }),
        lamp('Violet Glow', '#8a3bff', 8, [0, 4.6, -17], { reach: 14 }),
      ]
    },
  },
  {
    id: 'campfireNight',
    icon: mdiCampfire,
    mood: {
      ...closedIn('#06070b', 8, 40),
      envIntensity: 0.1,
      exposure: 1.4,
      post: { bloom: { intensity: 0.4, threshold: 1 } },
    },
    eye: [0, 1.4, 5.5],
    at: [0, 0.8, 0],
    actors: () => {
      const log = (name: string, turn: number) =>
        turned(post(name, 0.07, 1.1, [0, -0.45, 0], matte('#2a1c12')), [0, turn, 78])
      return [
        ground(200, matte('#2a2620')),
        fill('#10141e', '#050403', 0.25),
        // Throws the shadows the flames would, for particles light nothing.
        lamp('Firelight', '#ff8a3c', 14, [0, 0.8, 0], { shadow: true }),
        ...gathered('Campfire', [
          log('Log 1', 0),
          log('Log 2', 120),
          log('Log 3', 240),
          ball('Embers', 0.22, [0, 0.14, 0], glow('#ff5a18', 3)),
          ...Array.from({ length: 9 }, (_, at) => {
            const round = (at / 9) * 2 * Math.PI
            return ball(
              `Stone ${at + 1}`,
              0.14,
              [Math.cos(round) * 0.75, 0.08, Math.sin(round) * 0.75],
              matte('#4b4842'),
            )
          }),
        ]),
        ...gathered(
          'Trees',
          scattered(14, 8, 20, 5, (at, x, z, size) =>
            leafy(`Tree ${at + 1}`, x, z, 12 * size, '#141c14'),
          ),
        ),
        ...stars(50, 300, 9),
        effect('Flames', [0, 0.25, 0]),
        effect('Smoke', [0, 1.3, 0]),
      ]
    },
    files: effectFiles({ Flames: 'fire', Smoke: 'smoke' }),
  },
  {
    id: 'horrorDark',
    icon: mdiGhostOutline,
    mood: {
      ...closedIn('#030404', 3, 26, '#050706'),
      envIntensity: 0.05,
      exposure: 1.1,
      post: { vignette: 0.7 },
      values: {
        colorSaturationMaster: 0.55,
        colorContrastMaster: 1.15,
        filmGrainIntensity: 0.25,
      },
    },
    eye: [0, 1.5, 8],
    at: [0, 1.3, -4],
    actors: () => [
      ...room(7, 22, 3, {
        floor: matte('#151715'),
        walls: matte('#1f2320', 0.95),
        ceiling: matte('#121412'),
      }),
      fill('#101814', '#020202', 0.25),
      // One bare bulb far down the cellar, and the dark between it and the viewer.
      ball('Bare Bulb', 0.06, [0, 2.65, -3], glow('#c7dccd', 6)),
      spot('Bulb Light', '#b9d0c0', 10, [0, 2.6, -3], [0, 0, -3], 70),
      ...gathered(
        'Pillars',
        [-6, -1, 4].flatMap((z, at) => [
          post(`Pillar L${at + 1}`, 0.2, 3, [-2.2, 0, z], matte('#262a26')),
          post(`Pillar R${at + 1}`, 0.2, 3, [2.2, 0, z], matte('#262a26')),
        ]),
      ),
    ],
  },
]
