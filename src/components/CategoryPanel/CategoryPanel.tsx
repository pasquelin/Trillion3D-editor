import { mdiMagnify } from '@mdi/js'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { EmptyState } from '@/components/EmptyState'
import { IconTile } from '@/components/IconTile'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { Row } from '@/components/Row'
import { rowSkin } from '@/components/styles'
import { cn } from '@/helpers/cn'
import {
  LIST_ONLY,
  selectedValues,
  type CollectionState,
  type FacetDescriptor,
} from '@/helpers/collectionState'
import { useFoldOrder } from '@/hooks/useFoldOrder'
import { useLatest } from '@/hooks/useLatest'
import { useLitRow } from '@/hooks/useLitRow'
import { sameValues } from '@/helpers/objects'
import type { TreeFoldPanel } from '@/stores/treeFolds'
import { foldForSearch } from '@shared/text'
import { CategoryRows } from './CategoryRows'
import { foundSections } from './foundSections'

/** What the row of one thing to add draws. */
export type CategoryLook = {
  icon: string
  /** The glyph's hue and its tile's ground (`IconTile`). */
  ink: string
  tile: string
  title: string
  subtitle: string
  /** The tooltip's attributes, for a row with more to say than it draws. */
  tip?: Record<string, string>
}

/** One category, in the order the panel lists them; a thing may stand in several. */
export type CategorySection<T> = { id: string; title: string; items: readonly T[] }

type CategoryPanelProps<T> = {
  /** Whose « fold everything » this panel obeys (`PanelFoldButton`). */
  panel: TreeFoldPanel
  /** The handle the MCP reaches the bar and the sections by. Never a translated word. */
  scId: string
  /** Every category but the recents: an empty one is left out. Stable while they do not change. */
  sections: readonly CategorySection<T>[]
  /**
   * What was last added, read again when it may have changed, and the name of that category.
   * Stable while what it may hold does not change: made again, it is read anew at once.
   */
  recents?: { title: string; read: () => readonly T[] }
  /** One thing's key and row. Stable: the search folds what they return only once. */
  keyOf: (item: T) => string
  describe: (item: T) => CategoryLook
  /** The name the bar's category list wears. */
  categoryLabel: string
  /** What choosing one narrows the list to: the list's tooltip. */
  categoryHint: string
  /** A double-click (one click with `takeOnClick`), or Enter on the lit row. */
  onActivate: (item: T) => void
  /** One click takes a row too: for a list whose rows are tried in place, not added somewhere. */
  takeOnClick?: boolean
  /** The key of a row to keep lit: what a list of things tried is showing, whoever chose it. */
  shownKey?: string
  /** Rows drag only where something can land them. */
  onDragStart?: (item: T, event: DragEvent) => void
}

type CategoryEntry<T> = { id: string; item: T; look: CategoryLook }
type CategoryGroup<T> = { id: string; title: string; entries: readonly CategoryEntry<T>[] }

/** The bar's one facet. */
const CATEGORY = 'category'

/** The recents' category. A choice in the list, not a section: a section would grow at each add,
 *  and push down the row about to be double-clicked again. */
const RECENT = 'recent'

/**
 * A panel of things to add, by category — the actors to place, the nodes of a graph: the side
 * columns' bar (search and category, recents among them), each category a section that folds as
 * Details' do, each row a tile, a name and what it does. One component, so every such panel reads
 * and behaves alike: a panel hands it its categories and draws nothing of its own.
 *
 * A click lights a row, a double-click or Enter takes it, a drag drops it where it lands. A search
 * opens every section, as it does in Details: what it found is never folded away, and found once
 * even when it stands in several categories.
 */
export function CategoryPanel<T>({
  panel,
  scId,
  sections,
  recents,
  keyOf,
  describe,
  categoryLabel,
  categoryHint,
  onActivate,
  takeOnClick = false,
  shownKey,
  onDragStart,
}: CategoryPanelProps<T>) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [recent, setRecent] = useState(() => recents?.read() ?? [])
  /**
   * The recents read again, the same array when they are the same: a new one describes and folds
   * every row again.
   */
  const reread = (from: typeof recents): void => {
    const next = from?.read() ?? []
    setRecent(held => (sameValues(held.map(keyOf), next.map(keyOf)) ? held : next))
  }
  // Made again, what the host may add changed — a Level Sequence's stage come in front of Place
  // Actors —: read anew, listed or not, or they would offer what it now refuses.
  const [readFrom, setReadFrom] = useState(recents)
  if (readFrom !== recents) {
    setReadFrom(recents)
    reread(recents)
  }
  const recentTitle = recents?.title ?? ''
  const listed = useMemo(
    (): readonly CategorySection<T>[] =>
      [{ id: RECENT, title: recentTitle, items: recent }, ...sections].filter(
        section => section.items.length > 0,
      ),
    [recent, recentTitle, sections],
  )
  // A category that left the list — the recents, or one whose every item the host now refuses (a
  // Level Sequence's stage come in front) —: every category again, never « No match » under a list
  // naming nothing.
  if (category !== null && !listed.some(section => section.id === category)) setCategory(null)
  // Folded once per list and language, not once per key typed.
  const readable = useMemo(
    () =>
      listed.map(section => ({
        id: section.id,
        title: section.title,
        rows: section.items.map(item => {
          const look = describe(item)
          return {
            item,
            key: keyOf(item),
            look,
            text: foldForSearch(`${look.title} ${look.subtitle} ${section.title}`),
          }
        }),
      })),
    [describe, keyOf, listed],
  )
  const groups = useMemo(
    (): readonly CategoryGroup<T>[] =>
      foundSections(readable, search, id => (category ? id === category : id !== RECENT)).map(
        ({ section, rows }) => ({
          id: section.id,
          title: section.title,
          entries: rows.map(row => ({
            id: `${section.id}/${row.key}`,
            item: row.item,
            look: row.look,
          })),
        }),
      ),
    [category, readable, search],
  )
  const folds = useCategoryFolds(panel, groups, search.trim() !== '')
  const entries = useMemo(
    () => groups.flatMap(group => (folds.folded.has(group.id) ? [] : group.entries)),
    [groups, folds.folded],
  )
  const rows = useMemo(() => entries.map(entry => entry.id), [entries])
  const lit = useLitRow(rows, false)
  const { light } = lit
  const shownRow = useMemo(
    () => shownKey && entries.find(entry => keyOf(entry.item) === shownKey)?.id,
    [entries, keyOf, shownKey],
  )
  useEffect(() => {
    if (shownRow) light(shownRow)
  }, [light, shownRow])
  const facets = useMemo(
    (): FacetDescriptor[] => [
      {
        key: CATEGORY,
        label: categoryLabel,
        hint: categoryHint,
        options: listed.map(section => ({ value: section.id, label: section.title })),
      },
    ],
    [categoryLabel, categoryHint, listed],
  )
  const collection: CollectionState = {
    ...LIST_ONLY,
    search,
    selections: category ? { [CATEGORY]: [category] } : {},
  }
  const box = useRef<HTMLDivElement>(null)
  // The lit row kept in sight as the arrows move it.
  useEffect(() => {
    box.current?.querySelector('[data-lit="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [lit.chosen])

  // Never while the recents are what is listed: their rows would move under the pointer.
  const readRecents = () => {
    if (recents && category !== RECENT) reread(recents)
  }
  // Stable, and reading the render's lists when called: every row holds it, and the arrows redraw
  // the panel at each press.
  const now = useLatest({ entries, onActivate, onDragStart, readRecents })
  const take = useCallback(
    (id: string) => {
      const entry = now.current.entries.find(one => one.id === id)
      if (!entry) return
      now.current.onActivate(entry.item)
      now.current.readRecents()
    },
    [now],
  )
  const drag = useCallback(
    (item: T, event: DragEvent) => now.current.onDragStart?.(item, event),
    [now],
  )

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      // Something may have been added elsewhere since: the graph's menu, the view's tools.
      onPointerEnter={readRecents}
      // The arrows walk the rows from the search; on the category list they are the list's own.
      onKeyDown={event => {
        if (!(event.target instanceof HTMLSelectElement)) lit.onKeys(event, take)
      }}
    >
      <CollectionBar
        scId={scId}
        state={collection}
        onChange={next => {
          if (next.search !== search) {
            setSearch(next.search)
            lit.litFirst()
          }
          setCategory(selectedValues(next, CATEGORY)[0] ?? null)
        }}
        facets={facets}
        hints={{ search: t('collection.categorySearchHint') }}
        layout="inline"
        growSearch
        display={false}
      />
      {groups.length === 0 ? (
        <EmptyState icon={mdiMagnify} message={t('collection.noMatch')} />
      ) : (
        <div ref={box} className={PANEL_SCROLL}>
          {groups.map(group => {
            const open = !folds.folded.has(group.id)
            return (
              <CategoryRows
                key={group.id}
                title={group.title}
                open={open}
                toggle={() => folds.toggle(group.id)}
                scId={`${scId}.${group.id}`}
                role="listbox"
              >
                {group.entries.map(entry => (
                  <CategoryRow
                    key={entry.id}
                    entry={entry}
                    lit={entry.id === lit.chosen}
                    onLight={lit.light}
                    onTake={take}
                    takeOnClick={takeOnClick}
                    onDragStart={onDragStart && drag}
                  />
                ))}
              </CategoryRows>
            )
          })}
        </div>
      )}
    </div>
  )
}

const NOTHING_FOLDED: ReadonlySet<string> = new Set()

type CategoryRowProps<T> = {
  entry: CategoryEntry<T>
  lit: boolean
  onLight: (id: string) => void
  onTake: (id: string) => void
  takeOnClick: boolean
  onDragStart: ((item: T, event: DragEvent) => void) | undefined
}

// Memoised: an arrow key moves the lit row, and only the two that change are drawn again.
// `as`: `memo` drops the row's type parameter, which is the panel's own and unchanged by it.
const CategoryRow = memo(CategoryRowView) as typeof CategoryRowView

function CategoryRowView<T>({
  entry,
  lit,
  onLight,
  onTake,
  takeOnClick,
  onDragStart,
}: CategoryRowProps<T>) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={lit}
      data-lit={lit}
      data-selected={lit || undefined}
      draggable={Boolean(onDragStart)}
      className={cn(rowSkin(lit), 'block w-full text-start')}
      onClick={() => {
        onLight(entry.id)
        if (takeOnClick) onTake(entry.id)
      }}
      onDoubleClick={() => {
        if (!takeOnClick) onTake(entry.id)
      }}
      onDragStart={event => onDragStart?.(entry.item, event)}
      {...entry.look.tip}
    >
      <Row
        media={<IconTile icon={entry.look.icon} ink={entry.look.ink} tile={entry.look.tile} />}
        title={entry.look.title}
        subtitle={entry.look.subtitle}
      />
    </button>
  )
}

/**
 * Which sections are folded, and the title row's order obeyed as the Outliner obeys it
 * (`useTreeFolds`): every section folds, or every section opens.
 */
export function useCategoryFolds(
  panel: TreeFoldPanel,
  groups: readonly { id: string }[],
  searching: boolean,
) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const open = groups.some(group => !folded.has(group.id))
  useFoldOrder(panel, { branches: groups.length > 0, open }, wanted =>
    setFolded(wanted ? new Set() : new Set(groups.map(group => group.id))),
  )
  const toggle = (id: string) =>
    setFolded(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  // A search opens every section: what it found is never folded away.
  return { folded: searching ? NOTHING_FOLDED : folded, toggle }
}
