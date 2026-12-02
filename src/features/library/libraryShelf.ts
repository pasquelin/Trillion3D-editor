import { matchesWords, searchWords } from '@shared/text'

/** One thing a shelf holds, drawn as a starting point's tile: its words already translated. */
export type ShelfItem = {
  /** Unique on its shelf: the handle of its tile. */
  id: string
  caption: string
  /** What its tile says it is, and the right column under its name. */
  hint: string
  /** What a search looks through: its own words, never a sentence said of every item. */
  search: string
  icon: string
  /** Its glyph's hue; none keeps the text's. */
  ink?: string
  /** Takes it — opens what it stands for: a double-click on its tile, or the column's button. */
  onTake: () => void
}

/**
 * A family the library is handed by the place showing it, rather than one of its catalogue: things
 * already made, which a tile takes — opens — instead of making. It heads the column, above the
 * kinds, and only where that place hands one over.
 */
export type LibraryShelf = {
  /** Unique among the library's sections: the handle of its fold. */
  id: string
  label: string
  /** What its row in the column says it shows. */
  hint: string
  /** Under an item's description in the right column: what else its tile does. */
  note: string
  /** The search's tooltip where the shelf is handed over: it looks through the shelf too. */
  searchHint: string
  icon: { path: string; ink?: string }
  items: readonly ShelfItem[]
  /** The button of the right column that takes the item picked, and its tooltip. */
  take: { label: string; hint: string }
}

/** The shelf's items whose own words (`ShelfItem.search`) hold every word searched. */
export function searchShelf(shelf: LibraryShelf, search: string): ShelfItem[] {
  const words = searchWords(search)
  return shelf.items.filter(item => matchesWords(item.search, words))
}
