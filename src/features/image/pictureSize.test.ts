import { describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { pictureSizeOf } from './pictureSize'

/**
 * The first bytes of real files, 300 × 17, written by ImageMagick and cwebp: a JPEG up to the end
 * of its frame header, a WebP's first 30 bytes.
 */
const HEADERS: Record<string, string> = {
  baselineJpeg:
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAARASwDASIAAhEBAxEB',
  progressiveJpeg:
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAARASwDASIAAhEBAxEB',
  lossyWebp: 'UklGRqQAAABXRUJQVlA4IJgAAAAQCACdASosAREA',
  losslessWebp: 'UklGRjoAAABXRUJQVlA4TC4AAAAvKwEEALmM6H/s',
  extendedWebp: 'UklGRswAAABXRUJQVlA4WAoAAAAQAAAAKwEAEAAA',
}

const bytesOf = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), character => character.charCodeAt(0))

/**
 * An EXIF segment as a camera writes one: APP1, `Exif` and two zeros, a TIFF header in either byte
 * order, and its first directory holding one entry, the orientation, a SHORT.
 */
function exifSegment(orientation: number, little: boolean): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(26))
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d)
  tiff.setUint16(2, 42, little)
  tiff.setUint32(4, 8, little)
  tiff.setUint16(8, 1, little)
  tiff.setUint16(10, 0x0112, little)
  tiff.setUint16(12, 3, little)
  tiff.setUint32(14, 1, little)
  tiff.setUint16(18, orientation, little)
  tiff.setUint32(22, 0, little)
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...new Uint8Array(tiff.buffer)]
  const length = body.length + 2
  return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...body])
}

describe('a picture’s size read off its header', () => {
  it.each(Object.keys(HEADERS))('reads a %s’s without decoding it', name => {
    expect(pictureSizeOf(bytesOf(HEADERS[name] ?? ''))).toEqual({ width: 300, height: 17 })
  })

  it('reads a PNG’s off its IHDR', () => {
    const png = encodePng({ width: 5, height: 3, pixels: new Uint8ClampedArray(5 * 3 * 4) })

    expect(pictureSizeOf(new Uint8Array(png))).toEqual({ width: 5, height: 3 })
  })

  it('reads a JPEG’s past a segment of any length before its frame header', () => {
    const jpeg = bytesOf(HEADERS.baselineJpeg ?? '')
    // An EXIF segment of 600 bytes, as a camera writes one, just after the start of the image.
    const exif = new Uint8Array(604)
    exif.set([0xff, 0xe1, 0x02, 0x5a])

    const shifted = new Uint8Array([...jpeg.subarray(0, 2), ...exif, ...jpeg.subarray(2)])

    expect(pictureSizeOf(shifted)).toEqual({ width: 300, height: 17 })
  })

  // The browser decodes a JPEG turned as its EXIF says: a phone's portrait, stored 4032 × 3024
  // under orientation 6, was squashed into 2048 × 1536 once reduced, or opened with its sides swapped.
  it.each([
    { orientation: 6, little: true, size: { width: 17, height: 300 } },
    { orientation: 8, little: false, size: { width: 17, height: 300 } },
    { orientation: 5, little: false, size: { width: 17, height: 300 } },
    { orientation: 3, little: true, size: { width: 300, height: 17 } },
  ])(
    'reads a JPEG’s as its EXIF orientation $orientation shows it',
    ({ orientation, little, size }) => {
      const jpeg = bytesOf(HEADERS.baselineJpeg ?? '')
      const exif = exifSegment(orientation, little)

      const turned = new Uint8Array([...jpeg.subarray(0, 2), ...exif, ...jpeg.subarray(2)])

      expect(pictureSizeOf(turned)).toEqual(size)
    },
  )

  it('answers nothing for what it cannot read, which is then decoded', () => {
    expect(pictureSizeOf(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBeNull()
    expect(pictureSizeOf(bytesOf(HEADERS.baselineJpeg ?? '').subarray(0, 164))).toBeNull()
    expect(pictureSizeOf(new Uint8Array())).toBeNull()
  })
})
