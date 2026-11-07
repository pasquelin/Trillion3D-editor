/**
 * The fader curves: how a fade travels from one volume to another.
 * Web Audio ramps linearly or exponentially only, so the others are handed to it as a curve of
 * samples (`setValueCurveAtTime`).
 */
export type FadeCurve = 'linear' | 'logarithmic' | 'sCurve' | 'sin'
const FADE_CURVES: readonly FadeCurve[] = ['linear', 'logarithmic', 'sCurve', 'sin']

export const isFadeCurve = (value: unknown): value is FadeCurve =>
  FADE_CURVES.some(curve => curve === value)

/** The floor of a logarithmic fade, a gain of 1e-4 in decibels: -80 dB. */
const FLOOR_DB = 20 * Math.log10(1e-4)

const toDb = (gain: number) => (gain > 1e-4 ? 20 * Math.log10(gain) : FLOOR_DB)

/** The volume `share` (0 to 1) of the way from `from` to `to`. */
export function fadeAt(curve: FadeCurve, from: number, to: number, share: number): number {
  const n = Math.min(1, Math.max(0, share))
  switch (curve) {
    case 'linear':
      return from + (to - from) * n
    case 'sCurve':
      return from + (to - from) * (0.5 * Math.sin(Math.PI * n - Math.PI / 2) + 0.5)
    case 'sin':
      return from + (to - from) * Math.sin((Math.PI / 2) * n)
    case 'logarithmic': {
      const db = toDb(from) + (toDb(to) - toDb(from)) * n
      return n >= 1 ? to : n <= 0 ? from : 10 ** (db / 20)
    }
  }
}

/** The fade as samples for `setValueCurveAtTime`, first and last exactly `from` and `to`. */
export function fadeSamples(curve: FadeCurve, from: number, to: number, count = 64): Float32Array {
  const samples = new Float32Array(Math.max(2, count))
  for (let index = 0; index < samples.length; index++)
    samples[index] = fadeAt(curve, from, to, index / (samples.length - 1))
  return samples
}
