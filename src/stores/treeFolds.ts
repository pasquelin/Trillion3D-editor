import { create } from 'zustand'

export type TreeFoldPanel =
  | 'explorer'
  | 'scene'
  | 'palette'
  | 'place'
  | 'motions'
  | 'library'
  | 'libraryWindow'
  | 'libraryStart'
  | 'layers'

/** The last order a panel's button gave: bumped per order, and what it asked for. */
type FoldOrder = { stamp: number; wanted: boolean }

/** What one tree drawn for a panel shows: whether it has a branch to fold, and one open. */
export type TreeShown = { branches: boolean; open: boolean }

type TreeFoldsState = Record<TreeFoldPanel, FoldOrder> & {
  /** Every tree drawn now, by an id of its own: several may be drawn for one panel. */
  trees: ReadonlyMap<string, TreeShown & { panel: TreeFoldPanel }>
  /** Publishes what one tree of `panel` shows, and hands back the way to take it off again. */
  noteTree: (id: string, panel: TreeFoldPanel, shown: TreeShown) => () => void
  ask: (panel: TreeFoldPanel) => void
}

/**
 * What a panel's trees show, as its fold button reads it: none drawn to hear it (`absent`), none
 * with a branch (`bare`), every branch folded, or one open.
 */
export type TreesShow = 'absent' | 'bare' | 'folded' | 'open'

export function treesShow(state: Pick<TreeFoldsState, 'trees'>, panel: TreeFoldPanel): TreesShow {
  let show: TreesShow = 'absent'
  for (const tree of state.trees.values()) {
    if (tree.panel !== panel) continue
    if (tree.open) return 'open'
    if (tree.branches) show = 'folded'
    else if (show === 'absent') show = 'bare'
  }
  return show
}

const NO_ORDER: FoldOrder = { stamp: 0, wanted: true }

/** Bridges the trees a panel draws with its button in the panel title row. */
export const useTreeFolds = create<TreeFoldsState>()((set, get) => ({
  explorer: NO_ORDER,
  scene: NO_ORDER,
  palette: NO_ORDER,
  place: NO_ORDER,
  motions: NO_ORDER,
  library: NO_ORDER,
  libraryWindow: NO_ORDER,
  libraryStart: NO_ORDER,
  layers: NO_ORDER,
  trees: new Map(),
  noteTree: (id, panel, shown) => {
    set(held => ({ trees: new Map(held.trees).set(id, { panel, ...shown }) }))
    return () =>
      set(held => {
        const left = new Map(held.trees)
        left.delete(id)
        return { trees: left }
      })
  },
  ask: panel =>
    set(held => ({
      [panel]: { stamp: held[panel].stamp + 1, wanted: treesShow(get(), panel) !== 'open' },
    })),
}))
