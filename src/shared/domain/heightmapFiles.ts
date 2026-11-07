import { clamp } from '../numeric'
import type { HeightmapSamples } from './heightmap'
import { isOpenExr } from './openExr'
import { decodeScanlines, encodeScanlines, fullSample, isPng } from './png'

/**
 * The 16-bit heightmaps every terrain tool trades in, in the two usual import and export formats:
 * a greyscale PNG of 8 or 16 bits, and RAW, little-endian unsigned 16-bit samples with no header.
 * Both hold 0 to 65535, read here as 0 to 1, the sample space a terrain's elevation maps to
 * metres. Row 0 of the file is the terrain's smallest Z, as the studio's OpenEXR heightmaps have
 * it.
 *
 * `decodePng` keeps only the high byte of a 16-bit sample, which is a ground weight's whole
 * precision but 256 steps of a mountain: a heightmap is read from its scanlines, at full depth.
 */

type HeightmapFormat = 'exr' | 'png' | 'raw'

/** What a file is, by its bytes first and its name second: a RAW file has no signature. */
export function heightmapFormatOf(bytes: Uint8Array, path: string): HeightmapFormat | null {
  if (isOpenExr(bytes)) return 'exr'
  if (isPng(bytes)) return 'png'
  return /\.(r16|raw)$/i.test(path) ? 'raw' : null
}

/** The side of a square RAW file, or null when its size is no square of 16-bit samples. */
function rawSide(byteLength: number): number | null {
  if (byteLength % 2 !== 0) return null
  const side = Math.round(Math.sqrt(byteLength / 2))
  return side * side * 2 === byteLength && side >= 2 ? side : null
}

export function heightmapFromRaw16(bytes: Uint8Array, width?: number): HeightmapSamples {
  const count = Math.floor(bytes.byteLength / 2)
  const side = width ?? rawSide(bytes.byteLength)
  if (!side || count % side !== 0 || count / side < 2)
    throw new Error(
      `A RAW heightmap of ${bytes.byteLength} bytes is no square of 16-bit samples: give its width`,
    )
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const values = new Float32Array(count)
  for (let at = 0; at < count; at++) values[at] = view.getUint16(at * 2, true) / 65535
  return { width: side, height: count / side, values }
}

export function raw16FromHeightmap(samples: HeightmapSamples): Uint8Array {
  const out = new Uint8Array(samples.values.length * 2)
  const view = new DataView(out.buffer)
  samples.values.forEach((value, at) => view.setUint16(at * 2, quantize(value), true))
  return out
}

const quantize = (value: number) => Math.round(clamp(value, 0, 1) * 65535)

// --- PNG ---------------------------------------------------------------------------------------

/** Greyscale, the colour type a heightmap is written in. */
const GRAY = 0
/** A palette's index says nothing of a height. */
const PALETTE = 3

/** The first channel of a greyscale (or colour) PNG of 8 or 16 bits, not interlaced. */
export function heightmapFromPng(bytes: Uint8Array): HeightmapSamples {
  const { width, height, depth, colorType, interlaced, channels, raw } = decodeScanlines(bytes)
  if (colorType === PALETTE || (depth !== 8 && depth !== 16))
    throw new Error('A heightmap PNG must be greyscale or colour, of 8 or 16 bits')
  if (interlaced) throw new Error('An interlaced PNG is not read as a heightmap: save it plain')
  const sampleBytes = depth / 8
  const pixelBytes = channels * sampleBytes
  const rowBytes = width * pixelBytes
  const top = depth === 16 ? 65535 : 255
  const values = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    // Past the row's filter byte.
    const row = y * (rowBytes + 1) + 1
    for (let x = 0; x < width; x++)
      values[y * width + x] = fullSample(raw, row + x * pixelBytes, sampleBytes) / top
  }
  return { width, height, values }
}

/** A 16-bit greyscale PNG, each row filtered by its upper neighbour, which suits a relief. */
export function png16FromHeightmap(samples: HeightmapSamples): Uint8Array {
  const { width, height, values } = samples
  const rowBytes = width * 2
  const raw = new Uint8Array(height * (rowBytes + 1))
  const row = new Uint8Array(rowBytes)
  const above = new Uint8Array(rowBytes)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = quantize(values[y * width + x] ?? 0)
      row[x * 2] = value >> 8
      row[x * 2 + 1] = value & 255
    }
    const start = y * (rowBytes + 1)
    // The « Up » filter.
    raw[start] = 2
    for (let at = 0; at < rowBytes; at++)
      raw[start + 1 + at] = ((row[at] ?? 0) - (above[at] ?? 0)) & 255
    above.set(row)
  }
  return encodeScanlines({ width, height, depth: 16, colorType: GRAY }, raw)
}
