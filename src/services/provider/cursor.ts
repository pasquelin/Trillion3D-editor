/** The next page of a token-paged listing, or `null` once a page came back empty or last. */
export function tokenAfter(token: string | undefined, received: number): string | null {
  return token && received > 0 ? token : null
}

/** The next offset of a search, or `null` once the estimated total is reached. */
export function offsetAfter(
  offset: number,
  received: number,
  estimatedTotal: number,
): string | null {
  const next = offset + received
  return received > 0 && next < estimatedTotal ? String(next) : null
}
