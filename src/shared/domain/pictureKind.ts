import { isPng } from './png'

/**
 * A picture's kind told by its first bytes — PNG, JPEG, WebP, and the two kinds a glTF compresses
 * for the graphics card (KTX2, DDS) —, for one its file does not name, or whose encoder may have
 * answered another kind than the one asked; null for any other.
 */
export function pictureKindOf(bytes: Uint8Array): string | null {
  const at = (offset: number, ...signature: number[]) =>
    signature.every((byte, step) => bytes[offset + step] === byte)
  if (isPng(bytes)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  // `RIFF`, its length, then `WEBP`.
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  if (at(0, 0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30)) return 'image/ktx2'
  if (at(0, 0x44, 0x44, 0x53, 0x20)) return 'image/vnd-ms.dds'
  return null
}
