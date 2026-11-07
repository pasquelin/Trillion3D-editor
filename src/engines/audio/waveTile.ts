import { THUMBNAIL_SIZE } from '@shared/domain/project'
import { decodeSoundBytes } from '@/helpers/audioDecode'
import { tileColumns, type WaveColumn } from '@/engines/timeline/waveform'
import { frameCount, peaksFromSamples, type AudioData } from './audioData'

/**
 * A sound's Content Browser thumbnail — the take's waveform — over the ground the rendered
 * thumbnails stand on, in the audio section's ink.
 */

/** ADS's `PEAKS_PER_SECOND`: the cadence its strips are written at, the floor of this one. */
const PEAKS_PER_SECOND = 50
/** Clear of the tile's edges, which the file silhouette cuts. */
const MARGIN = 16
/** The band the take swings in, as a share of the tile's height. */
const BAND = 0.6
/** A file this large is a long take, whose decoded samples would weigh hundreds of megabytes. */
const MAX_BYTES = 64 * 1024 * 1024

export type WaveBar = { x: number; y: number; height: number }

/**
 * The bars of a take spread over a tile, fitted to its own loudest peak: a quiet ambience drawn at
 * its true level is a flat line, and a thumbnail is there to tell two sounds apart.
 */
export function waveBars(columns: readonly WaveColumn[], size = THUMBNAIL_SIZE): WaveBar[] {
  const loudest = columns.reduce(
    (most, column) => Math.max(most, Math.abs(column.min), Math.abs(column.max)),
    0,
  )
  const half = (size * BAND) / 2
  const middle = size / 2
  const scale = loudest > 0 ? half / loudest : 0
  return columns.map(({ x, min, max }) => {
    const height = (max - min) * scale
    // At least a pixel: silence still reads as a line, never as a hole in the picture.
    if (height < 1) return { x: x + MARGIN, y: middle - 0.5, height: 1 }
    return { x: x + MARGIN, y: middle - max * scale, height }
  })
}

/** The columns of decoded samples across the tile's inner width, enough peaks for every pixel. */
export function tileWave(data: AudioData, size = THUMBNAIL_SIZE): WaveColumn[] {
  const seconds = frameCount(data) / data.sampleRate
  if (!(seconds > 0)) return []
  const width = size - MARGIN * 2
  return tileColumns(peaksFromSamples(data, Math.max(PEAKS_PER_SECOND, width / seconds)), width)
}

/** The PNG of a sound file's waveform, or null for a file the page cannot decode. */
export async function soundThumbnail(
  bytes: Uint8Array,
  ink: string,
  ground: string,
): Promise<Uint8Array | null> {
  if (bytes.byteLength > MAX_BYTES) return null
  const bars = waveBars(tileWave(await decodeSoundBytes(bytes)))
  if (bars.length === 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = THUMBNAIL_SIZE
  canvas.height = THUMBNAIL_SIZE
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = ground
  context.fillRect(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  context.fillStyle = ink
  for (const bar of bars) context.fillRect(bar.x, bar.y, 1, bar.height)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}
