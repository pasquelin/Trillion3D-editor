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

/**
 * A panel's fold button and its tree: the last order (`stamp`, `wanted`), whether the tree draws a
 * branch open, and how many trees are drawn to hear an order — none, a click would be lost.
 */
type FoldOrder = { stamp: number; wanted: boolean; anyExpanded: boolean; trees: number }
type TreeFoldsState = Record<TreeFoldPanel, FoldOrder> & {
  note: (panel: TreeFoldPanel, anyExpanded: boolean) => void
  ask: (panel: TreeFoldPanel) => void
  /** A tree drawn for `panel`, until the release it returns: then nothing of it is open. */
  mount: (panel: TreeFoldPanel) => () => void
}

const CLOSED: FoldOrder = { stamp: 0, wanted: true, anyExpanded: false, trees: 0 }

/** Bridges a tree body with its button in the panel title row. */
export const useTreeFolds = create<TreeFoldsState>()((set, get) => ({
  explorer: CLOSED,
  scene: CLOSED,
  palette: CLOSED,
  place: CLOSED,
  motions: CLOSED,
  library: CLOSED,
  libraryWindow: CLOSED,
  libraryStart: CLOSED,
  layers: CLOSED,
  note: (panel, anyExpanded) =>
    set(state =>
      state[panel].anyExpanded === anyExpanded
        ? state
        : { [panel]: { ...state[panel], anyExpanded } },
    ),
  ask: panel =>
    set(state => ({
      [panel]: {
        ...state[panel],
        stamp: state[panel].stamp + 1,
        wanted: !state[panel].anyExpanded,
      },
    })),
  mount: panel => {
    set(state => ({ [panel]: { ...state[panel], trees: state[panel].trees + 1 } }))
    return () => {
      const held = get()[panel]
      set({ [panel]: { ...held, trees: held.trees - 1, anyExpanded: false } })
    }
  },
}))
