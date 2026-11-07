import { describe, expect, it } from 'vitest'
import { tileColumns } from './waveform'

/** ADS's `PEAKS_PER_SECOND`: the cadence its strips are written at. */
const PEAKS_PER_SECOND = 50

/** `seconds` worth of pairs, each one a flat ±`level`. */
const flat = (seconds: number, level: number): Float32Array => {
  const pairs = seconds * PEAKS_PER_SECOND
  const peaks = new Float32Array(pairs * 2)
  for (let pair = 0; pair < pairs; pair++) {
    peaks[pair * 2] = -level
    peaks[pair * 2 + 1] = level
  }
  return peaks
}

describe('a whole take spread over a tile', () => {
  it('fills the width, whatever the take lasts', () => {
    const columns = tileColumns(flat(180, 0.5), 60)

    expect(columns).toHaveLength(60)
    expect(columns[0]).toMatchObject({ x: 0, min: -0.5, max: 0.5 })
    expect(columns.at(-1)?.x).toBe(59)
  })

  // A tile is sixty pixels for what may be thousands of pairs: an average would flatten a take
  // into a band, and two takes of the same length would look alike — the very thing it is for.
  it('keeps the loudest pair of everything a column swallows', () => {
    const peaks = flat(60, 0.1)
    peaks[1_000 * 2 + 1] = 1

    expect(Math.max(...tileColumns(peaks, 60).map(column => column.max))).toBe(1)
  })

  it('draws nothing at all for a take with no peaks', () => {
    expect(tileColumns(new Float32Array(), 60)).toEqual([])
  })
})
