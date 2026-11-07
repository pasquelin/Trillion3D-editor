import {
  mdiArrowUp,
  mdiChevronLeft,
  mdiChevronRight,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiPlus,
  mdiTrashCanOutline,
} from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { BarItem } from '@/components/CollectionBar/barTools'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { TreeFoldButton } from '@/components/TreeFoldButton'
import { LibraryBar } from '@/features/cloud/LibraryBar'
import { FOLDER_SORTS, folderSortOf } from '@/helpers/folderSort'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useProjectStore } from '@/stores/project'
import { useTreeFolds } from '@/stores/treeFolds'
import { deleteEntries, viewContent } from './contentCommands'
import { browsedFolder, useContentStore } from './contentStore'
import { ContentFilterMenu } from './ContentFilterMenu'
import { creationRows } from './ContentMenuRows'
import { isInTrash, isMovable } from './fileOps'
import { canWalkBy } from './folderWalk'

/**
 * The Content Browser's one bar, in its title row: `CollectionBar`'s header layout, the one every
 * panel of the band draws (the path sits at the foot, `ContentFooter`). Narrow, it gives way in
 * order — the search down to its minimum, then into « ⋯ »: the sort and the zoom, the trash
 * toggle, the history, delete, then the view switch. Add, up, the filters and the search never
 * leave it: in a 250 px dock, a second line is a row of files nobody sees.
 */
export function ContentBrowserActions() {
  const open = useProjectStore(state => state.fs !== null)
  const remote = useContentStore(state => state.browsedSource !== null)
  if (!open) return null
  return remote ? <LibraryBar /> : <ContentBar />
}

function ContentBar() {
  const { t } = useTranslation()
  const folder = useContentStore(browsedFolder)
  const walk = useContentStore(state => state.walk)
  const selection = useContentStore(state => state.selection)
  const collection = useContentStore(state => state.collection)
  const showTrash = useContentStore(state => state.showTrash)
  const expanded = useTreeFolds(state => state.explorer.anyExpanded)
  const ask = useTreeFolds(state => state.ask)
  const trashable = selection.length > 0 && selection.every(isMovable)
  const sorts = useMemo(
    () => FOLDER_SORTS.map(value => ({ value, label: t(`explorer.sort.${value}`) })),
    [t],
  )
  const adds = creationRows(folder, t)
  const foldTree = () => ask('explorer')

  const start: BarItem[] = [
    {
      key: 'add',
      node: (
        <MenuButton
          icon={mdiPlus}
          label={t('content.add')}
          description={t('content.addHint')}
          tooltip={TIP_BOTTOM}
          variant="header"
          rowCount={adds.length}
          opensOnClick
          rows={close => renderMenuRows(adds, close)}
        />
      ),
    },
    {
      key: 'trash',
      icon: mdiTrashCanOutline,
      label: t('explorer.trash'),
      hint: t(
        selection.length === 0
          ? 'content.needs.aFile'
          : trashable
            ? 'content.menu.trashHint'
            : selection.some(isInTrash)
              ? 'content.needs.restoreFirst'
              : 'content.needs.fixed',
      ),
      disabled: !trashable,
      folds: 4,
      run: () => void deleteEntries(selection),
    },
    {
      key: 'back',
      icon: mdiChevronLeft,
      label: t('explorer.back'),
      hint: t('explorer.backHint'),
      disabled: !canWalkBy(walk, -1),
      folds: 3,
      run: () => viewContent({ step: 'back' }),
    },
    {
      key: 'forward',
      icon: mdiChevronRight,
      label: t('explorer.forward'),
      hint: t('explorer.forwardHint'),
      disabled: !canWalkBy(walk, 1),
      folds: 3,
      run: () => viewContent({ step: 'forward' }),
    },
    // The way up stays when the history has folded away.
    {
      key: 'up',
      icon: mdiArrowUp,
      label: t('explorer.up'),
      hint: t('explorer.upHint'),
      disabled: folder === '',
      run: () => viewContent({ step: 'up' }),
    },
    // « Filtres », before the search it narrows with.
    { key: 'filters', node: <ContentFilterMenu /> },
  ]
  const end: BarItem[] = [
    {
      key: 'showTrash',
      icon: showTrash ? mdiEyeOutline : mdiEyeOffOutline,
      label: t('content.showTrash'),
      hint: t('content.showTrashHint'),
      tick: 'on-off',
      checked: showTrash,
      folds: 2,
      run: () => viewContent({ trash: !showTrash }),
    },
  ]

  return (
    <>
      <CollectionBar
        scId="explorer"
        layout="header"
        // The list's column titles set the same order: the sort field always shows the one chosen.
        state={{ ...collection, sort: folderSortOf(collection.sort) }}
        onChange={next =>
          viewContent({
            view: next.view,
            sort: folderSortOf(next.sort),
            search: next.search,
            thumbnailSize: next.thumbnailSize,
          })
        }
        sorts={sorts}
        start={start}
        end={end}
        hints={{
          sort: t('content.sortHint'),
          grid: t('content.gridViewHint'),
          list: t('content.listViewHint'),
          smaller: t('content.smallerHint'),
          larger: t('content.largerHint'),
        }}
      />
      {/* Last, as in ADS: the chassis follows the actions with its close button. */}
      <TreeFoldButton expanded={expanded} onFold={foldTree} onUnfold={foldTree} />
    </>
  )
}
