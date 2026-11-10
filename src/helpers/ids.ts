/**
 * Identifiers for anything the user creates: one place to swap the generator.
 *
 * With a prefix, a short id (`c_lq3k9x2ab`: time then randomness, sortable, enough for one
 * project); without, a UUID. `crypto.randomUUID` is missing from a page served without TLS, so
 * that case falls back to time plus randomness rather than throwing.
 */
export function newId(prefix?: string): string {
  if (prefix !== undefined) return `${prefix}_${Date.now().toString(36)}${randomPart()}`
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `${Date.now().toString(36)}-${randomPart()}${randomPart()}`
}

const randomPart = (): string => Math.random().toString(36).slice(2, 8)
