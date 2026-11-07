import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * What the Details panel's search box holds — a search over the properties — and whether only
 * the favourites are drawn. A store rather than the box's own state, so `details.search` (an
 * agent's) types into the same box. Kept across selections: one looks for « Mass » on one actor
 * after another.
 */
export const useDetailsSearch = create<{ text: string; favourites: boolean }>(() => ({
  text: '',
  favourites: false,
}))

export function searchDetails({ text, favourites }: { text?: string; favourites?: boolean }): void {
  useDetailsSearch.setState(held => ({
    text: text ?? held.text,
    favourites: favourites ?? held.favourites,
  }))
}

/**
 * The favourite properties, by `section.field` (`material.roughness`): the reader's own, kept in
 * the browser across projects, as user settings rather than project data.
 */
type Favourites = { properties: readonly string[] }

export const useDetailsFavourites = create<Favourites>()(
  persist((): Favourites => ({ properties: [] }), { name: 't3d-editor:details-favourites' }),
)

export function setFavourite(property: string, favourite: boolean): readonly string[] {
  const held = useDetailsFavourites.getState().properties.filter(one => one !== property)
  const properties = favourite ? [...held, property] : held
  useDetailsFavourites.setState({ properties })
  return properties
}
