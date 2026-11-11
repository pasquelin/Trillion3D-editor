import { describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { exifSegment, withSegment } from './exif-fixtures'
import { asStored, pictureSizeOf, storedSizeOf } from './pictureSize'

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

    expect(pictureSizeOf(withSegment(jpeg, exif))).toEqual({ width: 300, height: 17 })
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
      const turned = withSegment(
        bytesOf(HEADERS.baselineJpeg ?? ''),
        exifSegment(orientation, little),
      )

      expect(pictureSizeOf(turned)).toEqual(size)
      expect(storedSizeOf(turned)).toEqual({ width: 300, height: 17 })
      expect(pictureSizeOf(asStored(turned))).toEqual({ width: 300, height: 17 })
    },
  )

  // A glTF's texture is mapped as stored, and the browser turns a JPEG as its EXIF says even when
  // asked not to: only bytes that say no turn decode as the model wears them.
  it.each([
    { orientation: 6, little: true },
    { orientation: 3, little: false },
  ])(
    'gives a JPEG under orientation $orientation as stored, its tag alone set back to 1 in a copy',
    ({ orientation, little }) => {
      const jpeg = bytesOf(HEADERS.baselineJpeg ?? '')
      const turned = withSegment(jpeg, exifSegment(orientation, little))

      const stored = asStored(turned)

      expect(stored).toEqual(withSegment(jpeg, exifSegment(1, little)))
      // The bytes given may be a model's own, or a file's as read: never written.
      expect(turned).toEqual(withSegment(jpeg, exifSegment(orientation, little)))
    },
  )

  it('gives a picture nothing turns as it is', () => {
    const plain = withSegment(bytesOf(HEADERS.baselineJpeg ?? ''), exifSegment(1))
    const png = new Uint8Array(encodePng({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) }))

    expect(asStored(plain)).toBe(plain)
    expect(asStored(png)).toBe(png)
  })

  it('answers nothing for what it cannot read, which is then decoded', () => {
    expect(pictureSizeOf(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBeNull()
    expect(pictureSizeOf(bytesOf(HEADERS.baselineJpeg ?? '').subarray(0, 164))).toBeNull()
    expect(pictureSizeOf(new Uint8Array())).toBeNull()
  })
})
