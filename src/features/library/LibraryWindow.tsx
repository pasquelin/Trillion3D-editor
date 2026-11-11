import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import type { CreatableKind } from '@/features/document/creatable'
import { LIST_ONLY } from '@/helpers/collectionState'
import { HINT_TOP } from '@/helpers/tooltip'
import { entryOf, type LibraryEntry } from './libraryCatalog'
import { LibraryGrid } from './LibraryGrid'
import { LibraryPreview } from './LibraryPreview'
import { LibraryRail } from './LibraryRail'

/** Room for the column, five tiles abreast and the preview, over the window it opens from. */
const LIBRARY_SIZE: WindowSize = { width: 1080, height: 720, minWidth: 860, minHeight: 520 }

type LibraryWindowProps = {
  kind: CreatableKind
  /** The starting point the « Nouveau document » window stands on. */
  value: string
  /** The one chosen, or `null` when the window was left. */
  onClose: (entry: LibraryEntry | null) => void
}

/**
 * Every starting point of one kind, by family, with room to compare them: what « Voir plus » opens
 * over the « Nouveau document » window, whose name and folder tree wait underneath.
 */
export function LibraryWindow({ kind, value, onClose }: LibraryWindowProps) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<LibraryEntry | null>(() => entryOf(kind, value))
  // Back on the family of what was chosen, the tile in sight. From the essentials, every family:
  // their row is the one this window was opened to see beyond.
  const [family, setFamily] = useState(
    chosen && chosen.family !== 'essentials' ? chosen.family : null,
  )
  const [search, setSearch] = useState('')
  const kinds = useMemo(() => [kind], [kind])

  return (
    <ModalWindow
      title={t('library.titleOf', { kind: t(`documents.kinds.${kind}`) })}
      size={LIBRARY_SIZE}
      onClose={() => onClose(null)}
      navLabel={t('library.familiesLabel')}
      nav={
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pt-2">
          <LibraryRail
            kinds={kinds}
            kind={kind}
            family={family}
            onPick={(_, picked) => {
              setFamily(picked)
              // A search spans every family: left typed, the pick would change nothing in the grid.
              setSearch('')
            }}
          />
        </div>
      }
    >
      <div className="flex h-full min-h-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <CollectionBar
            scId="library"
            state={{ ...LIST_ONLY, search }}
            onChange={next => setSearch(next.search)}
            hints={{ search: t('library.searchHint') }}
            layout="inline"
            growSearch
            display={false}
          />
          <LibraryGrid
            foldSlot="libraryWindow"
            kinds={kinds}
            kind={kind}
            family={family}
            search={search}
            chosen={chosen}
            onChoose={setChosen}
            onTake={onClose}
          />
        </div>
        <LibraryPreview
          entry={chosen}
          actions={
            <>
              <Button className="shrink-0" onClick={() => onClose(null)}>
                {t('documents.cancel')}
              </Button>
              <Button
                variant="primary"
                className="shrink-0"
                disabled={chosen === null}
                {...(chosen === null ? HINT_TOP(t('library.chooseFirst')) : undefined)}
                onClick={() => onClose(chosen)}
              >
                {t('library.choose')}
              </Button>
            </>
          }
        />
      </div>
    </ModalWindow>
  )
}
