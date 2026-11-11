/** Byte pieces laid end to end: one piece as it is, more in one new buffer. */
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const [only] = parts
  if (parts.length === 1 && only) return only
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

/**
 * `bytes` on an ArrayBuffer of their own: the same bytes when they fill one, else a copy — a view
 * into a larger buffer would keep all of it in memory for as long as they live, and a shared one is
 * refused where they go (a `Blob`, a canvas, a digest).
 */
export function ownBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const { buffer, byteOffset, byteLength } = bytes
  return buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength
    ? new Uint8Array(buffer)
    : new Uint8Array(bytes)
}

/** The digest of `bytes` in hex: what tells two contents apart, or names one in a cache. */
export async function hexDigest(
  bytes: Uint8Array<ArrayBuffer>,
  algorithm: 'SHA-1' | 'SHA-256' = 'SHA-256',
): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest(algorithm, bytes))
  return Array.from(sum, byte => byte.toString(16).padStart(2, '0')).join('')
}
