import { mdiStar, mdiStarOutline } from '@mdi/js'
import { memo, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { FIELD_HELP } from '@/components/panelStyles'
import { PropertyFilter } from '@/components/propertyFilter'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { LIST_ONLY } from '@/helpers/collectionState'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { searchWords } from '@shared/text'
import { useDetailsSearch } from './detailsSearch'

type DetailsSearchFrameProps = {
  /** Whether this face marks favourite properties: only then does the bar offer the star. */
  favourites?: boolean
  children: ReactNode
}

/**
 * The side columns' one bar, as the Outliner's: the filter first, then the search taking the room.
 * Its props are three primitives: the panel draws at every gizmo step, and the bar has no reason
 * to, its own props being new each time.
 */
const DetailsBar = memo(function DetailsBar({
  search,
  favourites,
  favouritesOnly,
}: {
  search: string
  favourites: boolean
  favouritesOnly: boolean
}) {
  const { t } = useTranslation()
  return (
    <CollectionBar
      scId="details"
      state={{ ...LIST_ONLY, search }}
      onChange={next => act('details.search', { text: next.search }, 'ui')}
      hints={{ search: t('details.searchHint') }}
      layout="inline"
      growSearch
      display={false}
      leading={
        favourites ? (
          <ToolButton
            icon={favouritesOnly ? mdiStar : mdiStarOutline}
            label={t('details.favouritesOnly')}
            description={t('details.favouritesOnlyHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            active={favouritesOnly}
            onClick={() => act('details.search', { favourites: !favouritesOnly }, 'ui')}
          />
        ) : undefined
      }
    />
  )
})

/**
 * The Details panel's bar and the search it runs, around whichever face the panel shows — an
 * actor, the scene, a material, an interface element, a character, a terrain layer, a foliage type — so the
 * panel reads the same over every file: title, bar, rule, sections. Typed through
 * `details.search`, so an agent's search lands in the same box whatever is in front.
 */
export function DetailsSearchFrame({ favourites = false, children }: DetailsSearchFrameProps) {
  const { t } = useTranslation()
  const search = useDetailsSearch(state => state.text)
  // Left on from an actor, the star filters nothing on a face that marks no favourites.
  const favouritesOnly = useDetailsSearch(state => state.favourites) && favourites
  const filter = useMemo(() => {
    const words = searchWords(search)
    return words.length || favouritesOnly
      ? { words, matched: false, favourites: favouritesOnly }
      : null
  }, [search, favouritesOnly])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailsBar search={search} favourites={favourites} favouritesOnly={favouritesOnly} />
      <PropertyFilter value={filter}>
        {/* A search opens every section: mounted afresh, each takes the default a search gives
            it, and the folds come back on their own defaults once it is cleared. */}
        <div
          key={filter ? 'search' : 'browse'}
          className={cn('flex min-h-0 flex-1 flex-col', filter && SEARCHING)}
        >
          {filter && (
            <p data-nothing className={cn(FIELD_HELP, 'm-0 p-2')}>
              {t(
                favouritesOnly && !search.trim()
                  ? 'details.favouritesNone'
                  : 'details.searchNothing',
              )}
            </p>
          )}
          {children}
        </div>
      </PropertyFilter>
    </div>
  )
}

/**
 * While searching, a section keeps its place only while one of its lines is drawn, and the « no
 * property matches » line shows only when none is. Read off the lines themselves (`:has`): a
 * section cannot know what the rows it is given will make of the words.
 */
const SEARCHING = cn(
  '[&_section:not(:has([data-property-shown]))]:hidden',
  '[&:has([data-property-shown])_[data-nothing]]:hidden',
)
