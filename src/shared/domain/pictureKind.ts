import { isPng } from './png'

/** The kinds of picture their first bytes tell (`pictureKindOf`), as their mime types spell them. */
export const PICTURE_MIMES: {
  png: 'image/png'
  jpeg: 'image/jpeg'
  webp: 'image/webp'
  ktx2: 'image/ktx2'
  dds: 'image/vnd-ms.dds'
} = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ktx2: 'image/ktx2',
  dds: 'image/vnd-ms.dds',
}

/** KTX2's identifier, its first twelve bytes: «KTX 20», then a line ending. */
const KTX2 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * A picture's kind told by its first bytes — PNG, JPEG, WebP, and the two kinds a glTF compresses
 * for the graphics card (KTX2, DDS) —, for one its file does not name, or whose encoder may have
 * answered another kind than the one asked; null for any other.
 */
export function pictureKindOf(bytes: Uint8Array): string | null {
  const at = (offset: number, ...signature: number[]) =>
    signature.every((byte, step) => bytes[offset + step] === byte)
  if (isPng(bytes)) return PICTURE_MIMES.png
  if (at(0, 0xff, 0xd8, 0xff)) return PICTURE_MIMES.jpeg
  // `RIFF`, its length, then `WEBP`.
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return PICTURE_MIMES.webp
  if (at(0, ...KTX2)) return PICTURE_MIMES.ktx2
  if (at(0, 0x44, 0x44, 0x53, 0x20)) return PICTURE_MIMES.dds
  return null
}
