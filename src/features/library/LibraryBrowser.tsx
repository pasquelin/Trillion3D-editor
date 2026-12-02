import { useEffect, useMemo, type ComponentProps } from 'react'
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
import type { LibraryShelf } from './libraryShelf'

/** What one place showing the library is looking at. Each keeps its own, so none moves another. */
export type LibraryView = {
  kind: CreatableKind
  family: string | null
  search: string
  chosen: LibraryEntry | null
  /** The shelf handed over in front of the kinds (`LibraryShelf`), and the id of its item picked. */
  onShelf?: boolean
  picked?: string | null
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
  'kinds' | 'kind' | 'family' | 'chosen' | 'onTake' | 'canDrag' | 'foldSlot' | 'shelf'
> & { view: StoreApi<LibraryView> }

/** The one part a key typed in the search changes. */
function Tiles({ view, ...props }: TilesProps) {
  const search = useStore(view, state => state.search)
  return (
    <LibraryGrid
      {...props}
      search={search}
      onChoose={entry => view.setState({ chosen: entry, picked: null })}
    />
  )
}

type LibraryBrowserProps = {
  view: StoreApi<LibraryView>
  /** Where its sections' folds are said: two places showing it must not fold each other. */
  foldSlot: TreeFoldPanel
  /** A low stage, in a band too short to hold a square one and the description. */
  compact?: boolean
  /** A family of things already made, handed over by the place showing the library: at the head
   * of its column, its tiles opening what they stand for (`LibraryShelf`). */
  shelf?: LibraryShelf
}

/**
 * Every starting point of every kind, laid out like the Content Browser: the column on the left,
 * the tiles in the middle, what is picked on the right. A double-click or « Créer » makes the
 * document and opens it; beside a scene, a drag onto it makes it and places it where it falls. A
 * shelf handed over heads the column, its tiles picked and taken the same way.
 */
export function LibraryBrowser({ view, foldSlot, compact, shelf }: LibraryBrowserProps) {
  const { t } = useTranslation()
  const modules = useProjectModules()
  const kinds = useMemo(() => libraryKindsIn(modules), [modules])
  const asked = useStore(view, state => state.kind)
  const stored = useStore(view, state => state.family)
  const held = useStore(view, state => state.chosen)
  // A shelf gone — its last item with it — leaves the kind it was opened over in front, and lets
  // go of it in the view too: back later (another tab of the project), it is not in front again.
  // An item picked that leaves the shelf alone is let go of the same way: back, it is not picked.
  const shelved = shelf !== undefined
  const onShelf = useStore(view, state => state.onShelf === true) && shelved
  const pickedId = useStore(view, state => state.picked ?? null)
  const picked = shelf?.items.find(item => item.id === pickedId) ?? null
  const pickedGone = pickedId !== null && picked === null
  useEffect(() => {
    const { onShelf: was } = view.getState()
    if (!shelved && was) view.setState({ onShelf: false, picked: null })
    else if (pickedGone) view.setState({ picked: null })
  }, [shelved, pickedGone, view])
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
  // What the column's button does with what is picked: a shelf's item taken, or a document made.
  const action =
    shelf && picked
      ? { ...shelf.take, run: picked.onTake }
      : open && chosen
        ? { label: t('documents.create'), hint: t('library.createHint'), run: () => make(chosen) }
        : null

  return (
    <div className="flex h-full min-h-0">
      <div className="border-border flex w-[clamp(9rem,22%,14rem)] shrink-0 flex-col overflow-y-auto border-e p-2">
        <LibraryRail
          kinds={kinds}
          kind={kind}
          family={family}
          onPick={(pickedKind, pickedFamily) =>
            view.setState({ kind: pickedKind, family: pickedFamily, search: '', onShelf: false })
          }
          shelf={
            shelf && {
              of: shelf,
              inFront: onShelf,
              onPick: () => view.setState({ onShelf: true, search: '' }),
            }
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
          shelf={
            shelf && {
              of: shelf,
              inFront: onShelf,
              picked: pickedId,
              // Picking a shelf's item lets go of the entry chosen: never both at once.
              onChoose: item => view.setState({ picked: item.id, chosen: null }),
            }
          }
        />
      </div>
      <LibraryPreview
        compact={compact}
        entry={chosen}
        item={picked}
        note={picked ? shelf?.note : chosen ? t(noteOf(chosen, sceneBeside)) : undefined}
        actions={
          action && (
            <Button
              variant="primary"
              className="shrink-0"
              {...HINT_TOP(action.hint)}
              onClick={action.run}
            >
              {action.label}
            </Button>
          )
        }
      />
    </div>
  )
}

/**
 * The bar over a library, in the title row: the search, alone on what a key typed changes — the
 * column and the preview stay as they are —, and the button that folds its sections. Given the
 * shelf the library is handed, its search says it looks through it too.
 */
export function LibraryBrowserActions({
  view,
  foldSlot,
  shelf,
}: Pick<LibraryBrowserProps, 'view' | 'foldSlot' | 'shelf'>) {
  const { t } = useTranslation()
  const search = useStore(view, state => state.search)
  return (
    <>
      <CollectionBar
        scId={foldSlot}
        state={{ ...LIST_ONLY, search }}
        onChange={next => view.setState({ search: next.search })}
        hints={{ search: shelf?.searchHint ?? t('library.searchHint') }}
        layout="header"
        display={false}
      />
      <PanelFoldButton panel={foldSlot} />
    </>
  )
}
