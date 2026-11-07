import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { revealPanel } from '@/features/shell/panels'
import { searchDetails, setFavourite, useDetailsSearch } from './detailsSearch'

/** What the Details panel shows of the selection — its search box, an agent's to type into. */
export const DETAILS_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'details.search',
    title: 'actions.details.search',
    description:
      'Filters the Details panel to the properties whose name holds every word of `text` (any order, accents and case ignored), every section opened and the sections with no match hidden. "" shows everything again. `favourites: true` draws only the favourite properties (details.setFavorite), the words still applying. The filter stays while the selection changes. Changes no document; returns what is in force.',
    input: z.object({
      text: z.string().optional().describe('Words to look for; "" clears the search'),
      favourites: z.boolean().optional().describe('Only the favourite properties'),
    }),
    risk: 'read',
    run: ({ text, favourites }, source) => {
      searchDetails({ text, favourites })
      if (source !== 'ui') revealPanel('details')
      return useDetailsSearch.getState()
    },
  }),
  defineAction({
    name: 'details.setFavorite',
    title: 'actions.details.setFavorite',
    description:
      "Marks a property of the Details panel as a favourite, or no longer, by `section.field` as its handle reads (material.roughness, physics.mass, light.intensity: the data-sc of the field without its field: prefix). Favourites are the reader's own, kept in the browser across projects; details.search { favourites: true } shows only them. Changes no document; returns every favourite.",
    input: z.object({
      property: z.string().min(1).describe('section.field, e.g. material.roughness'),
      favorite: z.boolean(),
    }),
    risk: 'read',
    run: ({ property, favorite }) => ({ favourites: setFavourite(property, favorite) }),
  }),
]
