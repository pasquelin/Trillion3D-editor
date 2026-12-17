import { linearToSrgb8 } from '#engine/packages/math/src/color/color.ts'
import { saturate } from '#engine/packages/math/src/scalar/reals.ts'
import {
  decodeFloatPicture,
  encodeFloatPicture,
  type FloatFile,
  type FloatFormat,
  type FloatImage,
  type FloatPicture,
} from '@shared/domain/floatPicture'
import type { RgbaImage } from '@shared/domain/png'

/**
 * What the float worker is asked (`floatWorker.ts`): a float picture's file written from its light,
 * or a file read — into floats, as a surface of floats holds them, or into bytes, for a page that
 * holds the picture in bytes (`heldIn`). The pixels and bytes travel whole, handed over.
 */
export type FloatJob =
  | { kind: 'encode'; format: FloatFormat; picture: FloatPicture }
  | { kind: 'decode'; bytes: Uint8Array<ArrayBuffer>; into: 'floats' | 'bytes' }

/** What a job answers. */
export type FloatDone = { file: FloatFile } | { light: FloatImage } | { image: RgbaImage }

/**
 * A float picture's light, premultiplied as its file holds it, as a page of bytes shows it: each
 * colour out of its alpha, cut at 1, encoded in sRGB, straight — as any picture of bytes is read,
 * and as the eyedropper then reads it, in sRGB.
 */
export function bytesOfLight({ width, height, pixels }: FloatImage): RgbaImage {
  const bytes = new Uint8ClampedArray(width * height * 4)
  for (let at = 0; at < bytes.length; at += 4) {
    const alpha = saturate(pixels[at + 3])
    for (let channel = 0; channel < 3; channel += 1) {
      const colour = alpha > 0 ? pixels[at + channel] / alpha : 0
      bytes[at + channel] = linearToSrgb8(saturate(colour))
    }
    bytes[at + 3] = Math.round(alpha * 255)
  }
  return { width, height, pixels: bytes }
}

/** A job done, and the buffers its answer hands over rather than copies. */
export function doneOf(job: FloatJob): { done: FloatDone; transfer: ArrayBuffer[] } {
  if (job.kind === 'encode') {
    const file = encodeFloatPicture(job.format, job.picture)
    return { done: { file }, transfer: [file.bytes.buffer] }
  }
  const light = decodeFloatPicture(job.bytes)
  if (job.into === 'floats') return { done: { light }, transfer: [light.pixels.buffer] }
  const image = bytesOfLight(light)
  // `as`: a Uint8ClampedArray made here stands over a plain ArrayBuffer of its own.
  return { done: { image }, transfer: [image.pixels.buffer as ArrayBuffer] }
}
