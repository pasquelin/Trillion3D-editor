import { mdiMagnify } from '@mdi/js'
import { useDeferredValue, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useCategoryFolds } from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL, SECTION_RULE } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'
import { useLatest } from '@/hooks/useLatest'
import { PropertySectionHead } from '@/components/PropertySectionHead'
import type { CreatableKind } from '@/features/document/creatable'
import { NewDocumentTemplateTile } from '@/features/document/NewDocument/NewDocumentTemplateTile'
import { KIND_INK } from '@/features/content/kindStyle'
import type { TreeFoldPanel } from '@/stores/treeFolds'
import { libraryGroups, type LibraryEntry } from './libraryCatalog'
import { startDraggingTile } from './libraryMaking'
import { searchShelf, type LibraryShelf, type ShelfItem } from './libraryShelf'

/** A family handed over (`LibraryShelf`), and which of its items is picked. */
export type GridShelf = {
  of: LibraryShelf
  /** Its row picked in the column: its tiles alone, as a family of the catalogue's would be. */
  inFront: boolean
  picked: string | null
  onChoose: (item: ShelfItem) => void
}

type LibraryGridProps = {
  /** The kinds a search looks through. */
  kinds: readonly CreatableKind[]
  kind: CreatableKind
  family: string | null
  search: string
  chosen: LibraryEntry | null
  onChoose: (entry: LibraryEntry) => void
  /** A double-click: the choice confirmed, or the document made; absent, no project to make it in. */
  onTake?: (entry: LibraryEntry) => void
  /** Where its sections' folds are said: the window over the panel must not speak for it. */
  foldSlot: TreeFoldPanel
  /** Which tiles can be dragged out, onto the scene; absent, none. */
  canDrag?: (entry: LibraryEntry) => boolean
  /** Its section first, the one a search looks through before the catalogue. */
  shelf?: GridShelf
}

/**
 * The tiles of the library, a section per family: the row of the « Nouveau document » window with
 * room to wrap, under the same section head as every other panel. A search opens every section:
 * what it found is never folded away.
 */
export function LibraryGrid({
  kinds,
  kind,
  family,
  search,
  chosen,
  onChoose,
  onTake,
  foldSlot,
  canDrag,
  shelf,
}: LibraryGridProps) {
  const { t } = useTranslation()
  // Typing stays quick: the first letters of a word match hundreds of tiles.
  const searched = useDeferredValue(search)
  const searching = searched.trim() !== ''
  const onShelf = !searching && shelf?.inFront === true
  const groups = useMemo(
    () => (onShelf ? [] : libraryGroups({ kinds, kind, family, search: searched }, t)),
    [family, kind, kinds, onShelf, searched, t],
  )
  const shelfOf = shelf?.of
  const shelved = useMemo(() => {
    if (!shelfOf) return []
    if (searching) return searchShelf(shelfOf, searched)
    return onShelf ? shelfOf.items : []
  }, [onShelf, searched, searching, shelfOf])
  const folds = useMemo(
    () => (shelfOf && shelved.length > 0 ? [{ id: shelfOf.id }, ...groups] : groups),
    [groups, shelfOf, shelved.length],
  )
  const { folded, toggle } = useCategoryFolds(foldSlot, folds, searching)
  const acts = useLatest({ onChoose, onTake, toggle, shelf })
  const picked = shelf?.picked ?? null

  /** A family's tiles under its head, which folds it like every other; drawn only while open. */
  const section = (id: string, title: string, tiles: () => ReactNode) => {
    const open = !folded.has(id)
    return (
      <section
        key={id}
        // A section out of sight costs no layout: a kind may hold hundreds of tiles.
        className={cn(
          SECTION_RULE,
          '[contain-intrinsic-size:auto_240px] [content-visibility:auto]',
        )}
      >
        <PropertySectionHead
          title={title}
          open={open}
          toggle={() => acts.current.toggle(id)}
          scId={`library.${id}`}
        />
        {open && (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 ps-3 pe-1 pb-2">{tiles()}</ul>
        )}
      </section>
    )
  }

  // Kept as they are while a key typed waits for its deferred pass: 1,400 tiles would be drawn
  // again with the search before it, on the very key that is meant to stay quick.
  const sections = useMemo(
    () =>
      groups.map(group =>
        section(group.id, group.title, () =>
          group.entries.map(entry => (
            <li key={entry.id}>
              <NewDocumentTemplateTile
                id={`${entry.kind}.${entry.id}`}
                caption={t(entry.caption)}
                hint={t(entry.hint)}
                icon={entry.icon}
                ink={KIND_INK[entry.kind]}
                selected={chosen === entry}
                onPick={() => acts.current.onChoose(entry)}
                onTake={() => acts.current.onTake?.(entry)}
                onDragStart={
                  canDrag?.(entry) ? event => startDraggingTile(entry, event) : undefined
                }
              />
            </li>
          )),
        ),
      ),
    // `section` reads `folded` and `acts` alone, both listed.
    [acts, canDrag, chosen, folded, groups, t],
  )
  const shelfSection =
    shelfOf && shelved.length > 0
      ? section(shelfOf.id, shelfOf.label, () =>
          shelved.map(item => (
            <li key={item.id}>
              <NewDocumentTemplateTile
                id={`${shelfOf.id}.${item.id}`}
                caption={item.caption}
                hint={item.hint}
                icon={item.icon}
                ink={item.ink}
                selected={picked === item.id}
                onPick={() => acts.current.shelf?.onChoose(item)}
                onTake={item.onTake}
              />
            </li>
          )),
        )
      : null

  // Opened on a starting point already chosen: it may stand far down, and is what one came back for.
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' })
    // Once, as it opens: scrolling on every pick would move the tile under the pointer.
  }, [])

  if (folds.length === 0) return <EmptyState icon={mdiMagnify} message={t('collection.noMatch')} />

  return (
    <div ref={scroller} className={PANEL_SCROLL}>
      {shelfSection}
      {sections}
    </div>
  )
}
