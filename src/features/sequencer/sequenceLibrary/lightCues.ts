import { lerp } from '@shared/numeric'
import { createRandom } from '@shared/random'
import type { ActorOf, LightType } from '@/model/level'
import { LIGHT_COLOR, type Interpolation } from '@/model/sequence'
import { ownChannels, type Draft, type Setup } from './draft'
import { cue, lightShare, noise, wave, type Recipes } from './moves'
import type { Look } from './pose'
import { LAMPS } from './stage'

/** Lights that change: every level is a share of what the scene gives the light, so a dim lamp stays dim. */

const SUN: readonly LightType[] = ['directional']
const SPOT: readonly LightType[] = ['spot']

/** A cue on one light, cast with the types it needs when it names some. */
const lit = (
  seconds: number,
  fill: (draft: Draft, lamp: ActorOf<'light'>) => void,
  options: Partial<Setup> & { types?: readonly LightType[] } = {},
) => {
  const { types, ...setup } = options
  return cue(seconds, draft => fill(draft, draft.light(types)), setup)
}

type Colours = readonly (readonly [number, string])[]

const coloured = (draft: Draft, lamp: ActorOf<'light'>, list: Colours, mode?: Interpolation) => {
  for (const [at, colour] of list) draft.colour(lamp, LIGHT_COLOR, at, colour, mode)
}

/** The level wandering between two shares, at a rate of keys per second, at rest at both ends. */
function wandering(
  draft: Draft,
  lamp: ActorOf<'light'>,
  options: { seed: number; rate: number; low: number; high: number; mode?: Interpolation },
) {
  const { next } = createRandom(options.seed)
  const steps = Math.round(draft.end * options.rate)
  draft.sweep(0, draft.end, steps, (share, at) => {
    const level = next()
    const held = share === 0 || share === 1 ? 1 : lerp(options.low, options.high, level)
    lightShare(draft, lamp, at, held, options.mode)
  })
}

/** On, then off, at a rhythm, off being a share of its level. */
function pulsing(draft: Draft, lamp: ActorOf<'light'>, period: number, on: number, off: number) {
  const beats = Math.round(draft.end / period)
  for (let beat = 0; beat < beats; beat++) {
    lightShare(draft, lamp, beat * period, on, 'constant')
    lightShare(draft, lamp, (beat + 0.5) * period, off, 'constant')
  }
}

/** A sky's flash: the storm's dark level, a bright double stroke, the glow dying. */
function strike(draft: Draft, lamp: ActorOf<'light'>, at: number, dark: number) {
  lightShare(draft, lamp, at - 0.04, dark, 'linear')
  lightShare(draft, lamp, at, 8, 'linear')
  lightShare(draft, lamp, at + 0.08, dark * 2, 'linear')
  lightShare(draft, lamp, at + 0.16, 6, 'linear')
  lightShare(draft, lamp, at + 0.6, dark, 'linear')
  // Sound is slower than light: a beat for the thunder, once the flash has gone.
  draft.event(at + 0.8, 'Thunder')
}

/** How high the sun stands as the scene has it, in degrees: never so low it has nowhere to go. */
const heightOf = (draft: Draft, lamp: ActorOf<'light'>): number =>
  Math.max(10, -draft.poseOf(lamp).look.pitch)

/** A sun's way across the sky, its azimuth the scene's, with its level and colour at each stage. */
function sunPath(
  draft: Draft,
  lamp: ActorOf<'light'>,
  stages: readonly { at: number; height: number; share: number; colour: string }[],
) {
  const { look } = draft.poseOf(lamp)
  for (const { at, height, share, colour } of stages) {
    const high: Look = { ...look, pitch: -height, roll: 0 }
    draft.aim(lamp, at, high)
    lightShare(draft, lamp, at, share)
    draft.colour(lamp, LIGHT_COLOR, at, colour)
  }
}

const RAINBOW = ['#ff2d2d', '#ffb02d', '#f2ff2d', '#2dff6a', '#2d9bff', '#b62dff']

export const LIGHT_CUES = {
  flicker: lit(
    4,
    (draft, lamp) =>
      wandering(draft, lamp, { seed: 81, rate: 9, low: 0.2, high: 1.05, mode: 'linear' }),
    {
      loop: true,
    },
  ),
  candleFlicker: lit(
    5,
    (draft, lamp) => {
      wandering(draft, lamp, { seed: 82, rate: 6, low: 0.75, high: 1.1 })
      draft.colour(lamp, LIGHT_COLOR, 0, '#ffb26b')
    },
    { loop: true },
  ),
  fireLight: lit(
    6,
    (draft, lamp) => {
      wandering(draft, lamp, { seed: 83, rate: 10, low: 0.55, high: 1.35 })
      const { next } = createRandom(84)
      draft.sweep(0, draft.end, 12, (share, at) => {
        // Reddens as it falls; back to its first colour at the seam.
        const red = share === 0 || share === 1 ? 0.5 : next()
        draft.key(lamp, LIGHT_COLOR, at, [1, lerp(0.42, 0.62, red), lerp(0.1, 0.22, red)])
      })
    },
    { loop: true },
  ),
  torchSway: lit(
    5,
    (draft, lamp) => {
      wandering(draft, lamp, { seed: 85, rate: 7, low: 0.7, high: 1.2 })
      draft.colour(lamp, LIGHT_COLOR, 0, '#ffa75a')
      const own = ownChannels(lamp)
      const next = noise(86)
      draft.sweep(0, draft.end, 15, (share, at) => {
        const strength = share === 0 || share === 1 ? 0 : 0.1
        draft.transform(lamp, at, {
          px: own.px + next() * strength,
          py: own.py + next() * strength,
          pz: own.pz + next() * strength,
        })
      })
    },
    { loop: true, types: LAMPS },
  ),
  swingingLamp: lit(
    5,
    (draft, lamp) => {
      const own = ownChannels(lamp)
      const cord = 1.5
      draft.sweep(0, draft.end, 24, (share, at) => {
        const angle = 0.5 * wave(share, 2)
        draft.transform(lamp, at, {
          px: own.px + cord * Math.sin(angle),
          py: own.py + cord * (1 - Math.cos(angle)),
        })
      })
    },
    { loop: true, types: LAMPS },
  ),
  strobe: lit(2, (draft, lamp) => pulsing(draft, lamp, 0.16, 2, 0), { loop: true }),
  lightning: lit(
    8,
    (draft, lamp) => {
      lightShare(draft, lamp, 0, 0.15, 'linear')
      strike(draft, lamp, 3, 0.15)
      draft.colour(lamp, LIGHT_COLOR, 0, '#cfdcff')
    },
    { loop: true },
  ),
  thunderstorm: lit(
    24,
    (draft, lamp) => {
      lightShare(draft, lamp, 0, 0.12, 'linear')
      for (const at of [3, 9.6, 11, 19]) strike(draft, lamp, at, 0.12)
      lightShare(draft, lamp, draft.end, 0.12, 'linear')
      draft.colour(lamp, LIGHT_COLOR, 0, '#c4d4ff')
    },
    { loop: true },
  ),
  alarm: lit(
    1.6,
    (draft, lamp) => {
      draft.colour(lamp, LIGHT_COLOR, 0, '#ff1f1f')
      lightShare(draft, lamp, 0, 0.1)
      lightShare(draft, lamp, 0.8, 1.6)
      lightShare(draft, lamp, 1.6, 0.1)
    },
    { loop: true },
  ),
  policeLights: lit(
    1,
    (draft, lamp) => {
      coloured(
        draft,
        lamp,
        [
          [0, '#ff1f1f'],
          [0.48, '#1f4bff'],
        ],
        'constant',
      )
      lightShare(draft, lamp, 0, 2, 'constant')
      lightShare(draft, lamp, 0.12, 0.1, 'constant')
      lightShare(draft, lamp, 0.2, 2, 'constant')
      lightShare(draft, lamp, 0.32, 0.1, 'constant')
      lightShare(draft, lamp, 0.48, 2, 'constant')
      lightShare(draft, lamp, 0.6, 0.1, 'constant')
      lightShare(draft, lamp, 0.68, 2, 'constant')
      lightShare(draft, lamp, 0.8, 0.1, 'constant')
    },
    { loop: true },
  ),
  neonBuzz: lit(
    5,
    (draft, lamp) => {
      const dropouts = [0.6, 0.72, 1.9, 3.1, 3.2, 3.36, 4.4]
      lightShare(draft, lamp, 0, 1, 'constant')
      for (const at of dropouts) {
        lightShare(draft, lamp, at, 0.15, 'constant')
        lightShare(draft, lamp, at + 0.04, 1, 'constant')
      }
    },
    { loop: true },
  ),
  lightsOut: lit(1.6, (draft, lamp) => {
    for (const [at, share] of [
      [0, 1],
      [0.4, 0.2],
      [0.48, 1],
      [0.8, 0.1],
      [0.92, 0.7],
      [1.2, 0],
    ] satisfies [number, number][])
      lightShare(draft, lamp, at, share, 'constant')
  }),
  lightsOn: lit(1.8, (draft, lamp) => {
    for (const [at, share] of [
      [0, 0],
      [0.4, 0.7],
      [0.48, 0],
      [0.8, 0.9],
      [0.92, 0.1],
      [1.2, 1],
    ] satisfies [number, number][])
      lightShare(draft, lamp, at, share, 'constant')
  }),
  lightBreathing: lit(
    4,
    (draft, lamp) => {
      lightShare(draft, lamp, 0, 0.5)
      lightShare(draft, lamp, 2, 1.1)
      lightShare(draft, lamp, 4, 0.5)
    },
    { loop: true },
  ),
  disco: lit(
    6,
    (draft, lamp) => {
      const beat = 0.48
      RAINBOW.forEach((colour, index) => {
        for (const round of [0, 2])
          draft.colour(lamp, LIGHT_COLOR, (index + round * 3) * beat, colour, 'constant')
      })
      draft.sweep(0, draft.end, 25, (share, at) => {
        lightShare(draft, lamp, at, 0.8 + 0.8 * Math.abs(wave(share, 6)), 'linear')
      })
    },
    { loop: true },
  ),
  rainbowCycle: lit(
    6,
    (draft, lamp) => {
      RAINBOW.forEach((colour, index) => draft.colour(lamp, LIGHT_COLOR, index, colour, 'linear'))
      draft.colour(lamp, LIGHT_COLOR, 6, RAINBOW[0] ?? '#ff2d2d', 'linear')
    },
    { loop: true },
  ),
  moodShift: lit(
    12,
    (draft, lamp) => {
      coloured(draft, lamp, [
        [0, '#ffb070'],
        [6, '#7fa8ff'],
        [12, '#ffb070'],
      ])
      lightShare(draft, lamp, 0, 1)
      lightShare(draft, lamp, 6, 0.75)
      lightShare(draft, lamp, 12, 1)
    },
    { loop: true },
  ),
  muzzleFlash: lit(0.6, (draft, lamp) => {
    draft.colour(lamp, LIGHT_COLOR, 0, '#ffd08a')
    for (const at of [0, 0.16, 0.32]) {
      lightShare(draft, lamp, at, 10, 'constant')
      lightShare(draft, lamp, at + 0.04, 0, 'constant')
    }
  }),
  spotlightSweep: lit(
    8,
    (draft, lamp) => {
      const { look } = draft.poseOf(lamp)
      draft.sweep(0, draft.end, 24, (share, at) => {
        draft.aim(lamp, at, { ...look, yaw: look.yaw + 35 * wave(share) })
      })
    },
    { loop: true, types: SPOT },
  ),
  sunrise: lit(
    16,
    (draft, lamp) => {
      sunPath(draft, lamp, [
        { at: 0, height: 2, share: 0.05, colour: '#ff5a2b' },
        { at: 6, height: heightOf(draft, lamp) * 0.3, share: 0.45, colour: '#ffa763' },
        { at: 16, height: heightOf(draft, lamp), share: 1, colour: lamp.color },
      ])
    },
    { types: SUN },
  ),
  sunset: lit(
    16,
    (draft, lamp) => {
      sunPath(draft, lamp, [
        { at: 0, height: heightOf(draft, lamp), share: 1, colour: lamp.color },
        { at: 10, height: heightOf(draft, lamp) * 0.3, share: 0.5, colour: '#ffa763' },
        { at: 16, height: 3, share: 0.12, colour: '#ff5a2b' },
      ])
    },
    { types: SUN },
  ),
  dayToNight: lit(
    24,
    (draft, lamp) => {
      sunPath(draft, lamp, [
        { at: 0, height: heightOf(draft, lamp), share: 1, colour: lamp.color },
        { at: 12, height: heightOf(draft, lamp) * 0.3, share: 0.5, colour: '#ffa763' },
        { at: 17, height: 3, share: 0.1, colour: '#ff5a2b' },
        { at: 24, height: 30, share: 0.04, colour: '#3a4c8c' },
      ])
    },
    { types: SUN },
  ),
} satisfies Recipes
