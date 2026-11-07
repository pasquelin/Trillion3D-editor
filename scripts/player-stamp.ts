import { createHash } from 'node:crypto'

/**
 * What says `public/player` is the build of the sources as they are: beside the bundle, the hash
 * of every file it was built from (esbuild's own list, dependencies and build scripts included).
 * `build-player.ts` writes it; `fresh-player.ts` reads it before the player is served or shipped.
 */

/** The stamp's name in the player's folder; `files.json` leaves it out, so no game carries it. */
export const PLAYER_STAMP = 'inputs.json'

/** Project paths (`/`-separated, from the root) and the SHA-256 of their bytes. */
type PlayerStamp = { inputs: Record<string, string> }

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** The stamp of a build that read `paths`, `read` giving each one's bytes. */
export function stampOf(paths: readonly string[], read: (path: string) => Uint8Array): PlayerStamp {
  const sorted = [...new Set(paths)].sort()
  return { inputs: Object.fromEntries(sorted.map(path => [path, digest(read(path))])) }
}

/**
 * The inputs that changed or went since `stamp` was written, `read` giving null for a file gone.
 * Every edit lands in one of them, a new import included: the file that adds it changes. A stamp
 * that cannot be read (absent, from an older build) names itself, so the player is rebuilt.
 */
export function changedInputs(stamp: unknown, read: (path: string) => Uint8Array | null): string[] {
  const inputs = stamp && typeof stamp === 'object' && 'inputs' in stamp ? stamp.inputs : undefined
  if (!inputs || typeof inputs !== 'object') return [PLAYER_STAMP]
  const entries = Object.entries(inputs)
  if (entries.length === 0) return [PLAYER_STAMP]
  return entries.flatMap(([path, hash]) => {
    const bytes = read(path)
    return bytes && digest(bytes) === hash ? [] : [path]
  })
}
