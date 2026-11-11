/** A JPEG's head as far as its frame (SOF0), 3 × 2: enough to be measured, not to be decoded. */
export const JPEG_HEAD = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 3, 3, 1, 2, 3, 4,
])

/**
 * An EXIF segment as a camera writes one: APP1, `Exif` and two zeros, a TIFF header in either byte
 * order, and its first directory holding one entry, the orientation, a SHORT.
 */
export function exifSegment(orientation: number, little = true): Uint8Array {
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

/** `jpeg` with `segment` laid just after its start of image, as a camera lays its EXIF. */
export const withSegment = (jpeg: Uint8Array, segment: Uint8Array): Uint8Array<ArrayBuffer> =>
  new Uint8Array([...jpeg.subarray(0, 2), ...segment, ...jpeg.subarray(2)])
