import { create } from 'zustand'
import type { PictureFilterId } from '@/engines/canvas/pictureFilter'
import type { FilterSettings } from './filterSettings'

/** A filter as it was last applied: which one, and every setting it read. */
export type AppliedFilter = { filter: PictureFilterId; settings: FilterSettings }

/**
 * What the Filter menu remembers for the session, whoever applied the filter — a person or an
 * agent, on any picture, as Photoshop does: the last filter, which Last filter (⌃⌥F) applies again,
 * and each filter's last settings, which setting it again starts from.
 */
type FilterMemory = {
  last: AppliedFilter | null
  settings: Partial<Record<PictureFilterId, FilterSettings>>
}

export const useFilterMemory = create<FilterMemory>(() => ({ last: null, settings: {} }))

export function rememberFilter(applied: AppliedFilter): void {
  useFilterMemory.setState(state => ({
    last: applied,
    settings: { ...state.settings, [applied.filter]: applied.settings },
  }))
}
