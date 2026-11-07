/**
 * AI Desktop Studio's `shared/hash.ts` `digest`, word for word: what a skeleton's signature is a
 * digest of (`skeletonProfile.ts`), so a rig the desktop studio recognised is recognised here too.
 * Its `stableKey` has no caller here yet.
 *
 * 64 bits rather than 32 because a cache is keyed by this, and a collision hands one entry another
 * entry's result.
 */

const OFFSET_BASIS = 14695981039346656037n
const PRIME = 1099511628211n
const SIXTY_FOUR_BITS = 0xffffffffffffffffn

const BYTES = new TextEncoder()

export function digest(value: string): string {
  let hash = OFFSET_BASIS

  for (const byte of BYTES.encode(value)) {
    hash = ((hash ^ BigInt(byte)) * PRIME) & SIXTY_FOUR_BITS
  }

  return hash.toString(16).padStart(16, '0')
}
