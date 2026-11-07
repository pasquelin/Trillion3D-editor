import { readStoredJson, writeStored } from './storage'

/** How many a list of recents keeps. */
const KEPT = 12

/** What was last used, the latest first: kept in the browser, one list per storage key. */
export function readRecents(storageKey: string): string[] {
  const keys = readStoredJson(storageKey)
  // Nothing stored, or a value from elsewhere: no recents.
  return Array.isArray(keys) ? keys.filter(key => typeof key === 'string') : []
}

export function rememberRecent(storageKey: string, key: string): void {
  const others = readRecents(storageKey).filter(other => other !== key)
  writeStored(storageKey, JSON.stringify([key, ...others].slice(0, KEPT)))
}
