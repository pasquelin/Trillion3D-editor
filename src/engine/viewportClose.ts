import type { World } from 'trillion3d'
import { disposeWorld } from '@/runtime/worldGone'

/** What a viewport put in its world, each with its own way out. */
type ViewportParts = {
  /** Its level's post-process material files. */
  post: { undo(): void }
  /** The spawnables of a sequence it previews. */
  standIns: { clear(): void }
  /** Its level's objects, each with what it wears and read for itself. */
  levelSync: { clear(): void }
  levelSky: { dispose(): void }
}

/**
 * A viewport closed: what it put in its world goes before the world. `disposeWorld` destroys no
 * node, so a material file's wearer left on would outlive the world, and be built again against it
 * on every later edit of its file; what an object read for itself would stay held. Each goes on
 * its own: one that refuses lets every later one go, the world last, then its refusal is thrown.
 */
export function closeViewport(parts: ViewportParts, world: World): void {
  const steps = [
    () => parts.post.undo(),
    () => parts.standIns.clear(),
    () => parts.levelSync.clear(),
    () => parts.levelSky.dispose(),
    () => disposeWorld(world),
  ]
  let failed: { error: unknown } | null = null
  for (const step of steps)
    try {
      step()
    } catch (error) {
      failed ??= { error }
    }
  if (failed) throw failed.error
}
