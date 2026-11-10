import { parsedJson } from '@shared/text'

/**
 * This browser's storage, which may refuse: a private window, blocked site data, a test without a
 * DOM. A read then finds nothing, and a write lasts this visit only, in the caller's memory.
 */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** What the key holds as JSON; `undefined` for nothing, or for a value that is not JSON. */
export function readStoredJson(key: string): unknown {
  const raw = readStored(key)
  return raw === null ? undefined : parsedJson(raw)
}

/** Writes `value`, or removes the key for `null`; false when the browser refused (full, blocked). */
export function writeStored(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch {
    // Refused: kept for this visit only.
    return false
  }
}
