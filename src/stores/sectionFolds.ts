import { create } from 'zustand'

/**
 * The order « fold everything » / « unfold everything » leaves behind, and what each mounted
 * section answers — in a store for the reason `videoTool` gives, the button living in the panel's
 * title row and the sections in its body.
 *
 * The sections are held because the offer cannot be a flag that merely flips: the inspector swaps
 * its whole face on every selection, so the sections that come back are new ones on their own
 * defaults, and a flag would then offer to unfold what is already open.
 */
type FoldOrder = {
  /** Bumped per order. A section compares it to know an order arrived after the last it obeyed. */
  stamp: number
  /** What the last order asked for. Read only when `stamp` has moved. */
  wanted: boolean
}

export type SectionFoldsState = {
  /** The last order each panel's button gave. */
  orders: Readonly<Record<string, FoldOrder>>
  sectionsOpen: ReadonlyMap<string, { panel: string; open: boolean }>
  /** Publishes what one section of a panel holds, and hands back the way to take it off again. */
  noteSection: (panel: string, id: string, open: boolean) => () => void
  askAllSections: (panel: string) => void
}

/** The same object for a panel that gave no order: a selector must not build one per call. */
export const NO_FOLD_ORDER: FoldOrder = { stamp: 0, wanted: true }

/** Whether the panel has anything left to fold — what the title button offers to do next. */
export function anySectionOpen(state: SectionFoldsState, panel: string): boolean {
  return [...state.sectionsOpen.values()].some(section => section.panel === panel && section.open)
}

export const useSectionFolds = create<SectionFoldsState>()((set, get) => ({
  orders: {},
  sectionsOpen: new Map(),

  noteSection: (panel, id, open) => {
    set(held => ({ sectionsOpen: new Map(held.sectionsOpen).set(id, { panel, open }) }))

    return () =>
      set(held => {
        const left = new Map(held.sectionsOpen)
        left.delete(id)
        return { sectionsOpen: left }
      })
  },

  askAllSections: panel =>
    set(held => ({
      orders: {
        ...held.orders,
        [panel]: {
          stamp: (held.orders[panel] ?? NO_FOLD_ORDER).stamp + 1,
          wanted: !anySectionOpen(get(), panel),
        },
      },
    })),
}))
