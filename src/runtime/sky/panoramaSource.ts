import { uploadMimeTypeOf } from '@shared/domain/assetMime'
import { isOpenExr, pictureFromExr } from '@shared/domain/openExr'
import type { FloatImage } from '@shared/domain/floatPicture'
import { meanGrid, meanPicture } from '@shared/domain/meanGrid'
import { decodeRgbe, isRgbe } from '@shared/domain/rgbe'
import { loadedVideo } from '@/engines/video/videoFile'
import { isSkyVideo } from '@/model/skybox'
import { addRowsLinear, encodeBytes, reduceLinear } from './grading'
import type { PanoramaImage } from './panorama'

/**
 * A project file's bytes turned into something a sky can hang: a still picture in memory, or a
 * playing video. Whoever opens one releases it.
 */
type PanoramaPicture = { kind: 'picture'; image: PanoramaImage; release(): void }

export type PanoramaVideo = {
  kind: 'video'
  video: HTMLVideoElement
  width: number
  height: number
  release(): void
}

export type PanoramaSource = PanoramaPicture | PanoramaVideo

/** A 2D canvas of that size, for pixels that are read back. */
export function readableContext(width: number, height: number): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No canvas to read the sky on')
  return context
}

/** Rows of a decoded picture read back at a time while it is reduced: never the whole of it. */
const BAND_ROWS = 64

/**
 * The whole file as a picture's pixels, at most `maxWidth` wide when it says so. Reduced in linear
 * light, a band of rows at a time, as a file of range is: a canvas drawing it smaller averages the
 * sRGB bytes, and a small bright sun comes out dimmer than it lights. The means come back as sRGB
 * bytes: an 8-bit source never passes white, so a byte holds them as finely as it held its own,
 * at a quarter of the memory of floats, and the display grades them through its byte tables.
 */
async function decodedPicture(bytes: Uint8Array, maxWidth?: number): Promise<PanoramaImage> {
  // `as`: the project's readers answer plain ArrayBuffers, never shared memory, so no copy is due.
  const whole = bytes as Uint8Array<ArrayBuffer>
  // No colour conversion and no alpha multiplied in, or the numbers graded are not the file's.
  const bitmap = await createImageBitmap(new Blob([whole]), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  try {
    const { width, height } = bitmap
    if (!maxWidth || width <= maxWidth) {
      const context = readableContext(width, height)
      context.drawImage(bitmap, 0, 0)
      return { width, height, pixels: context.getImageData(0, 0, width, height).data }
    }
    const grid = meanGrid(width, height, maxWidth)
    const band = readableContext(width, Math.min(BAND_ROWS, height))
    // Each band replaces the last, where a transparent pixel would let the one before show.
    band.globalCompositeOperation = 'copy'
    for (let top = 0; top < height; top += BAND_ROWS) {
      const rows = Math.min(BAND_ROWS, height - top)
      band.drawImage(bitmap, 0, top, width, rows, 0, 0, width, rows)
      addRowsLinear(
        grid,
        { width, height: rows, pixels: band.getImageData(0, 0, width, rows).data },
        top,
      )
    }
    const means = meanPicture(grid)
    return { width: means.width, height: means.height, pixels: encodeBytes(means.pixels) }
  } finally {
    bitmap.close()
  }
}

/**
 * The film the file holds, loaded on its first frame. A `.webm` may hold sound alone: nothing to
 * hang, and a sky must say so rather than stay black.
 */
async function filmOf(path: string, bytes: Uint8Array) {
  const film = await loadedVideo(bytes, uploadMimeTypeOf(path))
  if (film.video.videoWidth > 0) return film
  film.release()
  throw new Error('This file holds no picture')
}

/** A video the file holds, playing: muted, as a page may start it, looping, never fullscreen. */
async function openedVideo(path: string, bytes: Uint8Array): Promise<PanoramaVideo> {
  const { video, release } = await filmOf(path, bytes)
  video.loop = true
  try {
    await video.play()
  } catch (error) {
    release()
    throw error
  }
  return { kind: 'video', video, width: video.videoWidth, height: video.videoHeight, release }
}

/** A film's first frame at its own size: what a still of it is. */
async function filmStill(path: string, bytes: Uint8Array): Promise<PanoramaImage> {
  const { video, release } = await filmOf(path, bytes)
  try {
    const { videoWidth: width, videoHeight: height } = video
    return videoFramePixels(video, readableContext(width, height), width, height)
  } finally {
    release()
  }
}

/**
 * The still picture a sky's file holds: a film's first frame, a Radiance or OpenEXR file by what it
 * opens on, anything else as the browser decodes it. `maxWidth` is for a viewer, which has no use
 * for an 8K picture on a 2048-wide dome; an export asks for all of it. Each picture's reader
 * reduces as it decodes, so an 8K picture of range is never held whole for a viewer. A film's
 * still is only asked by the export, at its full size: a viewer plays the film (`openPanorama`).
 */
export async function openPicture(
  path: string,
  bytes: Uint8Array,
  maxWidth?: number,
): Promise<PanoramaImage> {
  if (isSkyVideo(path)) return filmStill(path, bytes)
  if (isRgbe(bytes)) return decodeRgbe(bytes, maxWidth)
  if (isOpenExr(bytes)) return pictureFromExr(bytes, { maxWidth })
  return decodedPicture(bytes, maxWidth)
}

/**
 * A float picture being painted, hung as it stands: its light straight from the image editor, no
 * file written and read between — read back already as wide as the widest dome hanging it, reduced
 * further only for a narrower one (`reduceLinear`), and opaque, as a sky reads a file. Its pixels
 * are the sky's from then on.
 */
export function paintedPanorama(light: FloatImage, maxWidth: number): PanoramaPicture {
  if (light.width > maxWidth)
    return { kind: 'picture', image: reduceLinear(light, maxWidth), release: () => undefined }
  for (let at = 3; at < light.pixels.length; at += 4) light.pixels[at] = 1
  return { kind: 'picture', image: light, release: () => undefined }
}

/** Opens a sky's file: a film as a playing video, anything else as a picture (`openPicture`). */
export async function openPanorama(
  path: string,
  bytes: Uint8Array,
  maxWidth: number,
): Promise<PanoramaSource> {
  if (isSkyVideo(path)) return openedVideo(path, bytes)
  const image = await openPicture(path, bytes, maxWidth)
  return { kind: 'picture', image, release: () => undefined }
}

/** A frame of a video as bytes, drawn at `width × height` onto `context`. */
export function videoFramePixels(
  video: HTMLVideoElement,
  context: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): PanoramaImage {
  context.drawImage(video, 0, 0, width, height)
  return { width, height, pixels: context.getImageData(0, 0, width, height).data }
}
