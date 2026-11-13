import { clamp } from '@shared/numeric'

/**
 * AI Desktop Studio's `engines/timeline/waveform.ts`, its tile half: the editor has no
 * video-montage clip to read a take through (ADS's `waveformColumns`), only browser tiles.
 */

/** One pixel column of a waveform, as the two extremes the ear would have heard there. */
export type WaveColumn = { x: number; min: number; max: number }

/**
 * The whole take spread over a width, for a surface with no timeline clip behind it — a browser
 * tile, where the picture IS the waveform and there is no in point, speed or scroll to read it
 * through.
 *
 * One column per pixel, each holding the loudest pair it spans — which is what keeps a transient
 * from disappearing between two columns however wide a pixel is in time.
 */
export function tileColumns(peaks: Float32Array, width: number): WaveColumn[] {
  const pairs = Math.floor(peaks.length / 2)
  if (pairs === 0) return []

  const indexAt = (x: number) => Math.floor((x / width) * pairs)
  const columns: WaveColumn[] = []
  for (let x = 0; x < width; x++) {
    const start = Math.max(0, indexAt(x))
    const end = clamp(indexAt(x + 1), start + 1, pairs)
    if (start >= pairs) break

    let min = 0
    let max = 0
    for (let pair = start; pair < end; pair++) {
      min = Math.min(min, peaks[pair * 2] ?? 0)
      max = Math.max(max, peaks[pair * 2 + 1] ?? 0)
    }

    columns.push({ x, min, max })
  }

  return columns
}
