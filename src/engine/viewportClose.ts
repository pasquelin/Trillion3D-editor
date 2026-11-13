import type { World } from 'trillion3d'
import { runEach } from '@shared/collections'
import { disposeWorld } from '@/runtime/worldGone'

/** What a viewport put in its world, each with its own way out. */
type ViewportParts = {
  /** Its level's post-process material files. */
  post: { undo(): void }
  /** The spawnables of a sequence it previews. */
  standIns: { close(): void }
  /** Its level's objects, each with what it wears and read for itself. */
  levelSync: { close(): void }
  levelSky: { dispose(): void }
}

/**
 * A viewport closed: what it put in its world goes with it. Its post, previews and sky first,
 * through a world that still takes them; then the world, which lets go of its models, its lights'
 * files and what the GPU holds; then its level's objects, the material files they wear and their
 * own materials freed at once — the world draws no more, and `disposeWorld` destroys no node: a
 * wearer left on would be built again on every later edit of its file —, and their models and
 * lights' files too if the world refused to go. Each goes on its own: one that refuses lets every
 * later one go, then its refusal is thrown.
 */
export function closeViewport(parts: ViewportParts, world: World): void {
  runEach(
    [
      () => parts.post.undo(),
      () => parts.standIns.close(),
      () => parts.levelSky.dispose(),
      () => disposeWorld(world),
      () => parts.levelSync.close(),
    ],
    step => step(),
  )
}
