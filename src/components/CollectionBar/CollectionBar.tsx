import { mdiFormatListBulleted, mdiMinus, mdiPlus, mdiViewGridOutline } from '@mdi/js'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import {
  MAX_THUMBNAIL,
  MIN_THUMBNAIL,
  resizeThumbnails,
  selectedValues,
  setFacetValue,
  THUMBNAIL_STEP,
  type CollectionState,
  type FacetDescriptor,
  type FacetOption,
} from '@/helpers/collectionState'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { FoldRule } from '../FoldRule'
import { HEADER_SEARCH } from '../headerSearch'
import { PANEL_BAR, PANEL_HEAD } from '../styles'
import { SearchField } from '../SearchField'
import { SelectField } from '../SelectField'
import { toolButton, type BarItem, type BarTool } from './barTools'
import { CollectionBarHeader } from './CollectionBarHeader'
const FACETS_BEFORE_FOLD = 2
type CollectionLayout = 'stacked' | 'inline' | 'header'
/**
 * What the bar's own controls do, for their bubbles: a caller's words for its collection, else the
 * bar's own, which explain the control rather than repeat its name.
 */
export type CollectionBarHints = {
  search?: string
  sort?: string
  grid?: string
  list?: string
  smaller?: string
  larger?: string
}
export type CollectionBarProps = {
  scId: string
  state: CollectionState
  onChange: (next: CollectionState) => void
  facets?: readonly FacetDescriptor[]
  sorts?: readonly FacetOption[]
  layout?: CollectionLayout
  display?: boolean
  leading?: ReactNode
  /** The header layout's own controls before the search, folding into « ⋯ » by their `folds`. */
  start?: readonly BarItem[]
  /** The same at its end, before the sort. */
  end?: readonly BarItem[]
  hints?: CollectionBarHints
  /** An inline bar's search takes the room left; the header's keeps `HEADER_SEARCH`. */
  growSearch?: boolean
  className?: string
}
type BarContext = Pick<CollectionBarProps, 'scId' | 'state' | 'onChange' | 'hints'> & {
  t: ReturnType<typeof useTranslation>['t']
}
function collectionSearch({
  scId,
  state,
  onChange,
  hints,
  t,
  growSearch,
  layout = 'stacked',
}: BarContext & Pick<CollectionBarProps, 'growSearch' | 'layout'>) {
  // A title row's search keeps one width in every panel of the band, shrinking when it must.
  const className =
    layout === 'header'
      ? HEADER_SEARCH
      : growSearch
        ? 'min-w-16 flex-1'
        : layout === 'inline'
          ? 'w-56 shrink-0'
          : 'w-full'
  return (
    <SearchField
      label={t('collection.search')}
      value={state.search}
      onChange={value => onChange({ ...state, search: value })}
      scId={`${scId}.search`}
      className={className}
      hint={TIP_BOTTOM(
        t('collection.search'),
        undefined,
        hints?.search ?? t('collection.searchHint'),
      )}
    />
  )
}
function collectionMenus({
  shown,
  scId,
  state,
  onChange,
}: BarContext & { shown: readonly FacetDescriptor[] }) {
  return shown.map((facet, index) => (
    <SelectField
      key={facet.key}
      layout="bar"
      label={facet.label}
      scId={`${scId}.facet.${facet.key}`}
      hint={TIP_BOTTOM(facet.label, undefined, facet.hint)}
      options={[{ value: '', label: facet.label }, ...facet.options]}
      value={selectedValues(state, facet.key)[0] ?? ''}
      onChange={value => onChange(setFacetValue(state, facet.key, value || null))}
      className={index === shown.length - 1 && shown.length % 2 === 1 ? 'col-span-2' : undefined}
    />
  ))
}
/** The sort's tooltip and the order in force, read once for its field and its « ⋯ » rows. */
function sortFacts({
  sorts,
  state,
  hints,
  t,
}: Pick<BarContext, 'state' | 'hints' | 't'> & Pick<CollectionBarProps, 'sorts'>) {
  return { hint: hints?.sort ?? t('collection.sortHint'), chosen: state.sort ?? sorts?.[0]?.value }
}
function collectionSort({
  sorts,
  scId,
  state,
  onChange,
  hints,
  t,
}: BarContext & Pick<CollectionBarProps, 'sorts'>) {
  if (!sorts?.length) return null
  const { hint, chosen } = sortFacts({ sorts, state, hints, t })
  return (
    <SelectField
      layout="bar"
      label={t('collection.sort')}
      scId={`${scId}.sort`}
      hint={TIP_BOTTOM(t('collection.sort'), undefined, hint)}
      options={sorts}
      value={chosen ?? ''}
      onChange={sort => onChange({ ...state, sort })}
    />
  )
}
/** The orders as rows of a header bar's « ⋯ », once its field has folded away. */
function sortRows({
  sorts,
  state,
  onChange,
  hints,
  t,
}: BarContext & Pick<CollectionBarProps, 'sorts'>) {
  const { hint, chosen } = sortFacts({ sorts, state, hints, t })
  return (sorts ?? []).map((option): BarTool => ({
    key: `sort:${option.value}`,
    label: option.label,
    hint,
    tick: 'one-of',
    checked: option.value === chosen,
    run: () => onChange({ ...state, sort: option.value }),
  }))
}
/** The grid and list pair, declared once for every layout and for « ⋯ ». */
function viewTools({ state, onChange, hints, t }: BarContext): BarTool[] {
  return [
    {
      key: 'grid',
      icon: mdiViewGridOutline,
      label: t('collection.gridView'),
      hint: hints?.grid ?? t('collection.gridViewHint'),
      tick: 'one-of',
      checked: state.view === 'grid',
      run: () => onChange({ ...state, view: 'grid' }),
    },
    {
      key: 'list',
      icon: mdiFormatListBulleted,
      label: t('collection.listView'),
      hint: hints?.list ?? t('collection.listViewHint'),
      tick: 'one-of',
      checked: state.view === 'list',
      run: () => onChange({ ...state, view: 'list' }),
    },
  ]
}
/**
 * The thumbnails' size — none in a list, which has no thumbnails to size: hidden rather than
 * greyed, as an option that means nothing here is (rule 9).
 */
function zoomTools({ state, onChange, hints, t }: BarContext): BarTool[] {
  if (state.view === 'list') return []
  return [
    {
      key: 'smaller',
      icon: mdiMinus,
      label: t('collection.smaller'),
      hint: hints?.smaller ?? t('collection.smallerHint'),
      disabled: state.thumbnailSize <= MIN_THUMBNAIL,
      folds: 1,
      run: () => onChange(resizeThumbnails(state, -THUMBNAIL_STEP)),
    },
    {
      key: 'larger',
      icon: mdiPlus,
      label: t('collection.larger'),
      hint: hints?.larger ?? t('collection.largerHint'),
      disabled: state.thumbnailSize >= MAX_THUMBNAIL,
      folds: 1,
      run: () => onChange(resizeThumbnails(state, THUMBNAIL_STEP)),
    },
  ]
}
const toolGroup = (tools: readonly BarTool[]) =>
  tools.length ? <div className="flex items-center gap-2">{tools.map(toolButton)}</div> : null
type BarLayoutProps = Pick<CollectionBarProps, 'leading' | 'display' | 'className'> & {
  search: ReactNode
  menus: ReactNode
  sortMenu: ReactNode
  views: ReactNode
  zoom: ReactNode
}
function inlineCollectionBar({
  leading,
  display,
  className,
  search,
  menus,
  sortMenu,
  views,
  zoom,
}: BarLayoutProps) {
  return (
    <div className={cn(PANEL_BAR, 'px-2 py-1.5', className)}>
      {leading}
      {search}
      {menus}
      {/* Only with something in it: an empty box still takes a gap, and the bar's end then stood
          a gap further from the panel's edge than its start. */}
      {(sortMenu || display) && (
        <div className="ms-auto flex items-center gap-2">
          {sortMenu}
          {display && views}
          {display && zoom}
        </div>
      )}
    </div>
  )
}
function stackedCollectionBar({
  leading,
  display,
  className,
  search,
  sortMenu,
  views,
  zoom,
  children,
}: BarLayoutProps & { children: ReactNode }) {
  return (
    <div className={cn(PANEL_HEAD, className)}>
      {leading ? (
        <div className="flex items-center gap-2">
          {leading}
          {search}
        </div>
      ) : (
        search
      )}
      {children}
      <div className="flex items-center justify-between">
        {display && views}
        <div className="flex items-center gap-2">
          {sortMenu}
          {display && zoom}
        </div>
      </div>
    </div>
  )
}
export function CollectionBar({
  scId,
  state,
  onChange,
  facets,
  sorts,
  layout = 'stacked',
  display = true,
  leading,
  start = [],
  end = [],
  hints,
  growSearch = false,
  className,
}: CollectionBarProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const inline = layout !== 'stacked'
  const context = { scId, state, onChange, hints, t }
  const search = collectionSearch({ ...context, growSearch, layout })
  const menus = collectionMenus({ ...context, shown: facets ?? [] })
  const sortMenu = collectionSort({ ...context, sorts })
  if (layout === 'header')
    return (
      <CollectionBarHeader
        leading={leading}
        start={start}
        search={search}
        menus={menus}
        end={end}
        sort={sortMenu && { field: sortMenu, rows: sortRows({ ...context, sorts }) }}
        views={display ? viewTools(context) : []}
        zoom={display ? zoomTools(context) : []}
        className={className}
      />
    )
  const views = toolGroup(viewTools(context))
  const zoom = toolGroup(zoomTools(context))
  if (inline) {
    return inlineCollectionBar({
      leading,
      display,
      className,
      search,
      menus,
      sortMenu,
      views,
      zoom,
    })
  }
  const all = facets ?? []
  const folded = all.length > FACETS_BEFORE_FOLD
  const visible = expanded || !folded ? all : all.slice(0, FACETS_BEFORE_FOLD)
  return stackedCollectionBar({
    leading,
    display,
    className,
    search,
    menus,
    sortMenu,
    views,
    zoom,
    children: (
      <>
        {visible.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {collectionMenus({ ...context, shown: visible })}
          </div>
        )}

        {folded && (
          <FoldRule
            open={expanded}
            onToggle={() => setExpanded(current => !current)}
            moreLabel={t('collection.more')}
            fewerLabel={t('collection.fewer')}
            moreHint={t('collection.moreHint')}
            fewerHint={t('collection.fewerHint')}
            scId="collection.facets"
          />
        )}
      </>
    ),
  })
}
