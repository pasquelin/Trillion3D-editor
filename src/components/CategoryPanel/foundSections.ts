import { searchWords } from '@shared/text'

/** A thing in a category: its key, and the text a search reads of it, folded once (`foldForSearch`). */
export type FoundRow = { key: string; text: string }

/**
 * The categories the words typed leave, in their order, each with the rows holding every word, in
 * any of their texts. The recents are a section among the others, listed first by the caller. A
 * search shows a thing once, in the first section that holds it, however many do; with nothing
 * typed every row of every kept section stays. `keep` leaves a section out whole (the panel's
 * recents unless chosen), and an empty section is dropped. One rule for the side panel and for the
 * node menu: a change to the search reaches both.
 */
export function foundSections<S extends { id: string; rows: readonly FoundRow[] }>(
  sections: readonly S[],
  query: string,
  keep: (id: string) => boolean = () => true,
): { section: S; rows: S['rows'][number][] }[] {
  const words = searchWords(query)
  const seen = new Set<string>()
  return sections
    .filter(section => keep(section.id))
    .map(section => ({
      section,
      rows: section.rows.filter(row => {
        if (words.length === 0) return true
        // `matchesWords` would fold the text again, which is folded once and for all.
        if (!words.every(word => row.text.includes(word))) return false
        if (seen.has(row.key)) return false
        seen.add(row.key)
        return true
      }),
    }))
    .filter(found => found.rows.length > 0)
}
