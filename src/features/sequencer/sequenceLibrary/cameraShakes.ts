import { ownChannels, type Channels, type Setup } from './draft'
import { fading, film, shake, swell, wave, type Recipes, type Tremor } from './moves'

/** A camera that trembles where it stands: seeded, so a preset is the same each time it is made. */

const trembling = (seconds: number, tremor: Tremor, setup?: Partial<Setup>) =>
  film(seconds, ({ draft, camera }) => shake(draft, camera, 0, seconds, tremor), setup)

/** Rises to full strength, stays, and dies down: a tremor that comes and goes. */
const comesAndGoes = (share: number) => Math.min(1, swell(share) * 1.6)

/** A camera moved by a rhythm rather than by chance, as offsets from where it stands. */
const rocking = (seconds: number, steps: number, offsets: (share: number) => Channels) =>
  film(
    seconds,
    ({ draft, camera }) => {
      const own = ownChannels(camera)
      draft.sweep(0, seconds, steps, (share, at) => {
        const by = offsets(share)
        draft.transform(camera, at, {
          px: own.px + (by.px ?? 0),
          py: own.py + (by.py ?? 0),
          pz: own.pz + (by.pz ?? 0),
          rx: own.rx + (by.rx ?? 0),
          ry: own.ry + (by.ry ?? 0),
          rz: own.rz + (by.rz ?? 0),
        })
      })
    },
    { loop: true },
  )

export const CAMERA_SHAKES = {
  handheld: trembling(
    8,
    { seed: 11, rate: 3, metres: 0.03, degrees: 0.6, roll: 0.4 },
    { loop: true },
  ),
  shakeSmall: trembling(1, { seed: 21, rate: 18, metres: 0.012, degrees: 0.5, envelope: fading }),
  shakeMedium: trembling(1.6, {
    seed: 22,
    rate: 18,
    metres: 0.035,
    degrees: 1.4,
    envelope: fading,
  }),
  shakeLarge: trembling(2.4, { seed: 23, rate: 16, metres: 0.09, degrees: 3.5, envelope: fading }),
  shakeExplosion: trembling(3, {
    seed: 24,
    rate: 22,
    metres: 0.22,
    degrees: 6,
    envelope: share => fading(share) ** 2,
  }),
  earthquake: trembling(12, {
    seed: 31,
    rate: 11,
    metres: 0.08,
    degrees: 1.6,
    roll: 2.2,
    envelope: comesAndGoes,
  }),
  vehicleRumble: trembling(6, { seed: 41, rate: 20, metres: 0.008, degrees: 0.18 }, { loop: true }),
  turbulence: trembling(
    8,
    { seed: 51, rate: 4, metres: 0.14, degrees: 1.8, roll: 3 },
    { loop: true },
  ),
  breathingIdle: rocking(4, 16, share => ({
    py: 0.012 * wave(share),
    rx: 0.25 * wave(share),
    rz: 0.12 * wave(share + 0.25),
  })),
  walkBob: rocking(1.2, 16, share => ({
    px: 0.015 * wave(share),
    // Two steps a round: a little down at each footfall.
    py: -0.03 * Math.cos(4 * Math.PI * share) + 0.03,
    rz: 0.5 * wave(share),
  })),
  drunkSway: rocking(8, 24, share => ({
    px: 0.1 * wave(share),
    ry: 2 * wave(share, 2),
    rz: 7 * wave(share),
  })),
} satisfies Recipes
