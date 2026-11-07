import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { Button } from '@/components/Button'
import { CategoryFoldButton } from '@/components/CategoryPanel/CategoryPanel'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import type { CreatableKind } from '@/features/document/creatable'
import { LIST_ONLY } from '@/helpers/collectionState'
import { useProjectStore } from '@/stores/project'
import { LIBRARY_KINDS, type LibraryEntry } from './libraryCatalog'
import { LibraryGrid } from './LibraryGrid'
import { makeFromLibrary, sceneDropOf } from './libraryMaking'
import { LibraryPreview } from './LibraryPreview'
import { LibraryRail } from './LibraryRail'

type LibraryView = {
  kind: CreatableKind
  family: string | null
  search: string
  chosen: LibraryEntry | null
}

/** What the panel's title row and its body share: effects first, what people browse for. */
const useLibraryView = create<LibraryView>(() => ({
  kind: 'particleSystem',
  family: null,
  search: '',
  chosen: null,
}))

const goesOnTheScene = (entry: LibraryEntry): boolean => sceneDropOf(entry) !== null

type PanelTilesProps = Pick<
  ComponentProps<typeof LibraryGrid>,
  'kind' | 'family' | 'chosen' | 'onTake' | 'canDrag'
>

/** The one part of the panel a key typed in its search changes. */
function PanelTiles(props: PanelTilesProps) {
  const search = useLibraryView(state => state.search)
  return (
    <LibraryGrid
      {...props}
      kinds={LIBRARY_KINDS}
      search={search}
      onChoose={entry => useLibraryView.setState({ chosen: entry })}
      foldSlot="library"
    />
  )
}

/** What the column says a tile does beyond being picked. */
function noteOf(entry: LibraryEntry): string {
  // A foliage type has no tab of its own: it is shown where it is used.
  if (entry.kind === 'foliageType') return 'library.notes.palette'
  return `library.notes.${sceneDropOf(entry) ?? 'open'}`
}

/** The bar in the title row, as in every panel of the band. */
export function LibraryPanelActions() {
  const search = useLibraryView(state => state.search)
  return (
    <>
      <CollectionBar
        scId="library"
        state={{ ...LIST_ONLY, search }}
        onChange={next => useLibraryView.setState({ search: next.search })}
        layout="header"
        growSearch
        display={false}
      />
      <CategoryFoldButton panel="library" />
    </>
  )
}

/**
 * Every starting point of every kind, beside the Content Browser and laid out like it: the column
 * on the left, the tiles in the middle, what is picked on the right. A double-click makes the
 * document and opens it, a drag onto the scene makes it and places it where it falls.
 */
export function LibraryPanel() {
  const { t } = useTranslation()
  const kind = useLibraryView(state => state.kind)
  const family = useLibraryView(state => state.family)
  const chosen = useLibraryView(state => state.chosen)
  const open = useProjectStore(state => state.fs !== null)

  const make = (entry: LibraryEntry) => {
    void makeFromLibrary(entry, true)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="border-border flex w-[clamp(9rem,22%,14rem)] shrink-0 flex-col overflow-y-auto border-e p-2">
        <LibraryRail
          kinds={LIBRARY_KINDS}
          kind={kind}
          family={family}
          onPick={(picked, pickedFamily) =>
            useLibraryView.setState({ kind: picked, family: pickedFamily, search: '' })
          }
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PanelTiles
          kind={kind}
          family={family}
          chosen={chosen}
          onTake={open ? make : undefined}
          canDrag={open ? goesOnTheScene : undefined}
        />
      </div>
      <LibraryPreview
        compact
        entry={chosen}
        note={chosen ? t(noteOf(chosen)) : undefined}
        actions={
          open && chosen ? (
            <Button variant="primary" className="shrink-0" onClick={() => make(chosen)}>
              {t('documents.create')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}
