import { useMemo, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore, type StoreApi } from 'zustand'
import { Button } from '@/components/Button'
import { PanelFoldButton } from '@/components/TreeFoldButton'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { useProjectModules } from '@/engine/openProjectModules'
import type { CreatableKind } from '@/features/document/creatable'
import { LIST_ONLY } from '@/helpers/collectionState'
import { HINT_TOP } from '@/helpers/tooltip'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import type { TreeFoldPanel } from '@/stores/treeFolds'
import { libraryKindsIn, type LibraryEntry } from './libraryCatalog'
import { LibraryGrid } from './LibraryGrid'
import { makeFromLibrary, sceneDropOf } from './libraryMaking'
import { LibraryPreview } from './LibraryPreview'
import { LibraryRail } from './LibraryRail'

/** What one place showing the library is looking at. Each keeps its own, so none moves another. */
export type LibraryView = {
  kind: CreatableKind
  family: string | null
  search: string
  chosen: LibraryEntry | null
}

const goesOnTheScene = (entry: LibraryEntry): boolean => sceneDropOf(entry) !== null

/** What the column says a tile does beyond being picked: a drag only where a scene is beside it. */
function noteOf(entry: LibraryEntry, sceneBeside: boolean): string {
  // A foliage type has no tab of its own: it is shown where it is used.
  if (entry.kind === 'foliageType') return 'library.notes.palette'
  const drop = sceneBeside ? sceneDropOf(entry) : null
  return `library.notes.${drop ?? 'open'}`
}

type TilesProps = Pick<
  ComponentProps<typeof LibraryGrid>,
  'kinds' | 'kind' | 'family' | 'chosen' | 'onTake' | 'canDrag' | 'foldSlot'
> & { view: StoreApi<LibraryView> }

/** The one part a key typed in the search changes. */
function Tiles({ view, ...props }: TilesProps) {
  const search = useStore(view, state => state.search)
  return (
    <LibraryGrid {...props} search={search} onChoose={entry => view.setState({ chosen: entry })} />
  )
}

type LibraryBrowserProps = {
  view: StoreApi<LibraryView>
  /** Where its sections' folds are said: two places showing it must not fold each other. */
  foldSlot: TreeFoldPanel
  /** A low stage, in a band too short to hold a square one and the description. */
  compact?: boolean
  /** Over what is picked, in the right column: the empty centre's recent documents. */
  lead?: ReactNode
}

/**
 * Every starting point of every kind, laid out like the Content Browser: the column on the left,
 * the tiles in the middle, what is picked on the right. A double-click or « Créer » makes the
 * document and opens it; beside a scene, a drag onto it makes it and places it where it falls.
 */
export function LibraryBrowser({ view, foldSlot, compact, lead }: LibraryBrowserProps) {
  const { t } = useTranslation()
  const modules = useProjectModules()
  const kinds = useMemo(() => libraryKindsIn(modules), [modules])
  const asked = useStore(view, state => state.kind)
  const stored = useStore(view, state => state.family)
  const held = useStore(view, state => state.chosen)
  // A kind of a module the project switched off is not offered (`libraryKindsIn`): the view stands
  // on the first one offered instead, every family of it, and nothing of the hidden kind stays
  // picked to preview or make.
  const offered = kinds.includes(asked)
  const kind = offered ? asked : (kinds[0] ?? asked)
  const family = offered ? stored : null
  const chosen = held && kinds.includes(held.kind) ? held : null
  const open = useProjectStore(state => state.fs !== null)
  // A scene open, for a tile to be dragged onto — in front or in a group beside it: not in the
  // empty centre, where there is none.
  const sceneBeside = useLevelStore(state => state.path !== null)

  const make = (entry: LibraryEntry) => {
    void makeFromLibrary(entry, true)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="border-border flex w-[clamp(9rem,22%,14rem)] shrink-0 flex-col overflow-y-auto border-e p-2">
        <LibraryRail
          kinds={kinds}
          kind={kind}
          family={family}
          onPick={(picked, pickedFamily) =>
            view.setState({ kind: picked, family: pickedFamily, search: '' })
          }
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Tiles
          view={view}
          kinds={kinds}
          kind={kind}
          family={family}
          chosen={chosen}
          foldSlot={foldSlot}
          onTake={open ? make : undefined}
          canDrag={open && sceneBeside ? goesOnTheScene : undefined}
        />
      </div>
      <LibraryPreview
        compact={compact}
        lead={lead}
        entry={chosen}
        note={chosen ? t(noteOf(chosen, sceneBeside)) : undefined}
        actions={
          open && chosen ? (
            <Button
              variant="primary"
              className="shrink-0"
              {...HINT_TOP(t('library.createHint'))}
              onClick={() => make(chosen)}
            >
              {t('documents.create')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

/**
 * The bar over a library, in the title row: the search, alone on what a key typed changes — the
 * column and the preview stay as they are —, and the button that folds its sections.
 */
export function LibraryBrowserActions({
  view,
  foldSlot,
}: Pick<LibraryBrowserProps, 'view' | 'foldSlot'>) {
  const { t } = useTranslation()
  const search = useStore(view, state => state.search)
  return (
    <>
      <CollectionBar
        scId={foldSlot}
        state={{ ...LIST_ONLY, search }}
        onChange={next => view.setState({ search: next.search })}
        hints={{ search: t('library.searchHint') }}
        layout="header"
        display={false}
      />
      <PanelFoldButton panel={foldSlot} />
    </>
  )
}
