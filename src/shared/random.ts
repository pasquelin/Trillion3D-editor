// SPDX-License-Identifier: MIT

import { mulberry32 } from '#engine/packages/math/src/sequence/random.ts'

/**
 * A seeded generator, because `Math.random` makes a game unreproducible — and reproducibility is
 * what network prediction, a replay and a gameplay test all rest on. Removed from the sandbox
 * later for the same reason.
 */
export type Random = {
  /** In `[0, 1)`, like `Math.random` and with the same distribution. */
  next: () => number
  /** In `[0, bound)`, whole. Answers 0 for a bound that is not positive. */
  int: (bound: number) => number
}

/**
 * The engine's Mulberry32: 32 bits of state, one multiply and three shifts a draw. Chosen for being
 * exactly reproducible across engines — its state is one integer.
 */
export function createRandom(seed: number): Random {
  const next = mulberry32(seed)
  return {
    next,
    int: bound => (bound > 0 ? Math.floor(next() * bound) : 0),
  }
}
