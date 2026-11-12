import { ownBytes } from '@shared/bytes'
import type { RgbaImage } from '@shared/domain/png'

/**
 * The one canvas encoder: every picture the editor writes from a canvas — a layer saved, an export,
 * a mask handed to a model, a thumbnail — is encoded by the browser, never pixel by pixel in
 * script, which froze the page for seconds on a large picture.
 */

/** How a picture is encoded: PNG, or JPEG and WebP at a quality from 0 to 1. */
export type PictureEncoding = { type: 'image/png' | 'image/jpeg' | 'image/webp'; quality?: number }

export const PNG: PictureEncoding = { type: 'image/png' }

/**
 * A canvas a picture file is read off. Two spellings and no way round it: a window's canvas
 * answers through a callback, a worker's through a promise, and Pixi publishes both as optional.
 */
type EncodedCanvas = {
  convertToBlob?(options?: { type?: string; quality?: number }): Promise<Blob>
  toBlob?(callback: (blob: Blob | null) => void, type?: string, quality?: number): void
}

async function blobOf(
  canvas: EncodedCanvas,
  { type, quality }: PictureEncoding,
): Promise<Blob | null> {
  if (canvas.convertToBlob) return await canvas.convertToBlob({ type, quality })
  const { toBlob } = canvas
  if (!toBlob) return null
  return await new Promise(resolve => {
    toBlob.call(canvas, resolve, type, quality)
  })
}

/**
 * A canvas as the bytes of a picture file, PNG unless asked otherwise.
 *
 * THROWS rather than answering nothing, and the difference is a document: answering nothing, a ⌘S
 * wrote its container WITHOUT the surface that would not encode — the container is replaced whole
 * — and then marked the document clean. A layer gone, silently, on a save that looked like it
 * worked.
 */
export async function encodePicture(
  canvas: EncodedCanvas,
  encoding: PictureEncoding = PNG,
): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await blobOf(canvas, encoding)
  if (!blob) throw new Error(`The picture could not be encoded as ${encoding.type}`)
  return new Uint8Array(await blob.arrayBuffer())
}

/** A canvas as the bytes of a PNG. */
export const pngOf = (canvas: EncodedCanvas): Promise<Uint8Array<ArrayBuffer>> =>
  encodePicture(canvas)

/**
 * `image`'s pixels as a canvas takes them (`putImageData`), on the same bytes when they fill a
 * buffer of their own (`ownBytes`), as a decoded picture's do — a copy only off a shared buffer,
 * which a canvas refuses, or a view into a larger one.
 */
export function imageDataOf({ width, height, pixels }: RgbaImage): ImageData {
  const own = ownBytes(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength))
  return new ImageData(new Uint8ClampedArray(own.buffer), width, height)
}

/** An off-screen canvas of `width` × `height` and its 2D context, transparent. */
export function drawingOf(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The picture could not be drawn')
  return { canvas, context }
}

/** A new picture's PNG, one colour edge to edge — or nothing at all. */
export async function filledPng(
  width: number,
  height: number,
  color: string | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const { canvas, context } = drawingOf(width, height)
  if (color !== null) {
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
  }
  return pngOf(canvas)
}

/** The quality a JPEG or a WebP is encoded at when none is asked: an export's, a model image's. */
export const LOSSY_QUALITY = 0.9

/** How a picture of `type` is written: a PNG as it is, a JPEG or a WebP at `LOSSY_QUALITY`. */
export const encodingOf = (type: PictureEncoding['type']): PictureEncoding =>
  type === PNG.type ? PNG : { type, quality: LOSSY_QUALITY }
