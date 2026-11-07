import { create } from 'zustand'
import { drawsNode, type Isolation } from '@/engines/scene/isolation'
import type { Actor, ActorKind } from '@/model/level'

/**
 * How the Outliner is narrowed and what it shows beside each name — its filter menu (« Only
 * selected », the kind filters) and its optional columns (Kind, Identifier). A way of looking, for
 * the visit: in no file, no undo.
 */
export type OutlinerView = {
  /** The kinds shown; none named shows them all. */
  kinds: readonly ActorKind[]
  /** « Only selected »: the selected actors alone. */
  selectedOnly: boolean
  /** Only what is out of sight: hidden by the level, or by the viewport (`viewport.hide`). */
  hiddenOnly: boolean
  /** The columns drawn after the name, before the eye. */
  columns: { type: boolean; id: boolean }
}

export const DEFAULT_OUTLINER_VIEW: OutlinerView = {
  kinds: [],
  selectedOnly: false,
  hiddenOnly: false,
  columns: { type: false, id: false },
}

export const useOutlinerView = create<OutlinerView>(() => DEFAULT_OUTLINER_VIEW)

/** Whether any filter narrows the tree: a drop between two rows then means nothing. */
export function narrows(view: OutlinerView): boolean {
  return view.kinds.length > 0 || view.selectedOnly || view.hiddenOnly
}

/** Whether the filters keep an actor; an actor they drop may still show as a kept one's parent. */
export function keeps(
  view: OutlinerView,
  actor: Actor,
  selected: ReadonlySet<string>,
  isolation: Isolation,
): boolean {
  if (view.kinds.length > 0 && !view.kinds.includes(actor.kind)) return false
  if (view.selectedOnly && !selected.has(actor.id)) return false
  if (view.hiddenOnly && drawsNode(isolation, actor.id, actor.visible)) return false
  return true
}

/** A kind put in the filter, or taken out of it. */
export function toggledKind(view: OutlinerView, kind: ActorKind): Partial<OutlinerView> {
  return {
    kinds: view.kinds.includes(kind)
      ? view.kinds.filter(one => one !== kind)
      : [...view.kinds, kind],
  }
}
