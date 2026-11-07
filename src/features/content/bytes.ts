import { bytesFromBase64 } from '@shared/base64'

/** Bytes in and out of the page: base64 for agents, a download for people. */

/** Base64 from an agent as bytes, with a refusal it can act on. */
export function base64ToBytes(base64: string): Uint8Array {
  // Agents send a data URL whole, or base64 broken over lines: both are read.
  try {
    return bytesFromBase64(base64.replace(/\s+/g, ''))
  } catch {
    throw new Error('The base64 payload is not valid base64')
  }
}

/** Hands bytes to the browser as a download named `name`. */
export function downloadBytes(bytes: Uint8Array, name: string, type: string): void {
  // A copy into a plain ArrayBuffer: a Blob refuses a view over a SharedArrayBuffer.
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Revoked later, not now: Chromium reads the blob after `click` has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
