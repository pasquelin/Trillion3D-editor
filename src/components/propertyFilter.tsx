import { createContext, useContext, type ReactNode } from 'react'
import { matchesWords } from '@shared/text'

/**
 * The Details search, as the property lines see it: the words typed, and whether a line ABOVE
 * already answered them — a vector named « Position » keeps its X, Y and Z, which the words would
 * not find on their own.
 */
type PropertyFilterState = {
  words: readonly string[]
  matched: boolean
  /**
   * The favourites, as a view: only the lines a favourite row lets through are drawn. A favourite
   * hands its lines the same filter with this off, the words still to answer.
   */
  favourites?: boolean
}

/** No filter outside the panel that sets one: the Settings and every other form draw whole. */
export const PropertyFilter = createContext<PropertyFilterState | null>(null)

const MATCHED: PropertyFilterState = { words: [], matched: true }

/** Whether a line named `label` stays drawn under the filter in force. */
export function usePropertyShown(label: string): boolean {
  const filter = useContext(PropertyFilter)
  if (!filter || filter.matched) return true
  if (filter.favourites) return false
  return filter.words.length === 0 || matchesWords(label, filter.words)
}

/**
 * What a line named `label` hands the lines inside it: once it answers the words, everything it
 * holds answers them too.
 */
export function PropertyMatch({ label, children }: { label: string; children: ReactNode }) {
  const filter = useContext(PropertyFilter)
  if (!filter || filter.matched || filter.favourites || filter.words.length === 0) return children
  if (!matchesWords(label, filter.words)) return children
  return <PropertyFilter value={MATCHED}>{children}</PropertyFilter>
}

/** Read by the panel to keep a section only while one of its lines is drawn (`:has`). */
export const PROPERTY_SHOWN = 'data-property-shown'

/** Whether a filter is in force: a section that starts folded opens under one. */
export function usePropertyFiltering(): boolean {
  return useContext(PropertyFilter) !== null
}
