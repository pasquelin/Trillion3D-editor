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
  levelsOf(id: string): number[]
}

export function createHlodViewer(
  world: World,
  streaming: { setLevel(level: number): void },
): HlodViewer {
  /** An actor's stand-in asked, until the chain names it: the built world may still be loading. */
  let wanted: HlodView | null = null
  const place = () => {
    const actor = wanted?.actor
    if (!wanted || !actor) return
    const [cell] = world.diagnostic.hlodCellsOf(actor, wanted.level)
    if (!cell) return
    world.diagnostic.hlodCell = cell
    world.invalidate()
    wanted = null
  }
  world.onFrame(() => {
    if (wanted) place()
  })
  return {
    show(view) {
      const alone = view.actor !== null
      streaming.setLevel(alone ? -1 : view.level)
      wanted = alone ? view : null
      if (world.diagnostic.hlodCell !== null) world.diagnostic.hlodCell = null
      place()
      world.invalidate()
    },
    levelsOf: id => [...new Set(world.diagnostic.hlodCellsOf(id).map(cell => cell.level))],
  }
}
