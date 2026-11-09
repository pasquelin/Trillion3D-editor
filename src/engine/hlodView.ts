import type { World } from 'trillion3d'
import type { HlodView } from '@/stores/editor'

/**
 * One HLOD stage shown in the edit view: a level everywhere (`hlodForcedLevel`, through
 * `editStreaming`), or one actor's stand-in alone (`world.diagnostic.hlodCell`) on the cell the
 * chain the world draws names for it (`hlodCellsOf`) — the scene's built world's, its actors under
 * their own ids. The engine shows one cell: an actor spread over several shows its first.
 */
export type HlodViewer = {
  /** Shows `view`: its level everywhere, or its actor's stand-in alone. */
  show(view: HlodView): void
  /** The levels the actor `id` has a stand-in at in the chain the world draws now. */
  levelsOf(id: string): Promise<number[]>
}

export function createHlodViewer(
  world: World,
  streaming: { setLevel(level: number): void },
): HlodViewer {
  /** An actor's stand-in asked, until the chain names it: the built world may still be loading. */
  let wanted: HlodView | null = null
  /** The chain is asked once at a time: frames come faster than its answers. */
  let asking = false
  const place = async () => {
    const view = wanted
    if (!view?.actor || asking) return
    asking = true
    // A world closing answers no more: the stand-in is simply not shown.
    const [cell] = await world.diagnostic
      .hlodCellsOf(view.actor, view.level)
      .catch(() => [])
      .finally(() => {
        asking = false
      })
    // Another view was asked meanwhile: the next frame asks for it.
    if (!cell || wanted !== view) return
    world.diagnostic.hlodCell = cell
    world.invalidate()
    wanted = null
  }
  world.onFrame(() => {
    if (wanted) void place()
  })
  return {
    show(view) {
      const alone = view.actor !== null
      streaming.setLevel(alone ? -1 : view.level)
      wanted = alone ? view : null
      if (world.diagnostic.hlodCell !== null) world.diagnostic.hlodCell = null
      void place()
      world.invalidate()
    },
    levelsOf: async id => [
      ...new Set((await world.diagnostic.hlodCellsOf(id)).map(cell => cell.level)),
    ],
  }
}
