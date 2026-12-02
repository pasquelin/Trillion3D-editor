import { mdiMagnify } from '@mdi/js'
import { useDeferredValue, useEffect, useMemo, useRef } from 'react'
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
}: LibraryGridProps) {
  const { t } = useTranslation()
  // Typing stays quick: the first letters of a word match hundreds of tiles.
  const searched = useDeferredValue(search)
  const groups = useMemo(
    () => libraryGroups({ kinds, kind, family, search: searched }, t),
    [family, kind, kinds, searched, t],
  )
  const { folded, toggle } = useCategoryFolds(foldSlot, groups, searched.trim() !== '')
  const acts = useLatest({ onChoose, onTake, toggle })
  // Kept as they are while a key typed waits for its deferred pass: 1,400 tiles would be drawn
  // again with the search before it, on the very key that is meant to stay quick.
  const sections = useMemo(
    () =>
      groups.map(group => {
        const open = !folded.has(group.id)
        return (
          <section
            key={group.id}
            // A section out of sight costs no layout: a kind may hold hundreds of tiles.
            className={cn(
              SECTION_RULE,
              '[contain-intrinsic-size:auto_240px] [content-visibility:auto]',
            )}
          >
            <PropertySectionHead
              title={group.title}
              open={open}
              toggle={() => acts.current.toggle(group.id)}
              scId={`library.${group.id}`}
            />
            {open && (
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 ps-3 pe-1 pb-2">
                {group.entries.map(entry => (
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
                ))}
              </ul>
            )}
          </section>
        )
      }),
    [acts, canDrag, chosen, folded, groups, t],
  )
  // Opened on a starting point already chosen: it may stand far down, and is what one came back for.
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' })
    // Once, as it opens: scrolling on every pick would move the tile under the pointer.
  }, [])

  if (groups.length === 0) return <EmptyState icon={mdiMagnify} message={t('collection.noMatch')} />

  return (
    <div ref={scroller} className={PANEL_SCROLL}>
      {sections}
    </div>
  )
}
