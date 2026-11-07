import {
  mdiArrowUp,
  mdiChevronLeft,
  mdiChevronRight,
  mdiDotsHorizontal,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFormatListBulleted,
  mdiMinus,
  mdiPlus,
  mdiTrashCanOutline,
  mdiUnfoldLessHorizontal,
  mdiUnfoldMoreHorizontal,
  mdiViewGridOutline,
} from '@mdi/js'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { HEADER_SEARCH } from '@/components/headerSearch'
import { MenuButton } from '@/components/MenuButton'
import type { MenuRowChoice } from '@/components/MenuRow'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { SearchField } from '@/components/SearchField'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { TreeFoldButton } from '@/components/TreeFoldButton'
import { LibraryBar } from '@/features/cloud/LibraryBar'
import { MAX_THUMBNAIL, MIN_THUMBNAIL, THUMBNAIL_STEP } from '@/helpers/collectionState'
import { FOLDER_SORTS, type FolderSort } from '@/helpers/folderSort'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { useProjectStore } from '@/stores/project'
import { useTreeFolds } from '@/stores/treeFolds'
import { deleteEntries, viewContent } from './contentCommands'
import { browsedFolder, useContentStore } from './contentStore'
import { ContentFilterMenu } from './ContentFilterMenu'
import { closingRow } from '@/components/closingRow'
import { creationRows } from './ContentMenuRows'
import { isInTrash, isMovable } from './fileOps'
import { FolderNav } from './FolderNav'
import { canWalkBy } from './folderWalk'
import { useBarFolding } from './useBarFolding'

/**
 * What folds into « ⋯ », in order, as the panel narrows — what is read least goes first: the sort
 * and the zoom, the trash toggle, the history, delete and fold-all, then the view switch. Add, up
 * and the search never leave the bar.
 */
const FOLDS = 5

/** One control of the bar, declared once: a button while it fits, a « ⋯ » row once folded. */
type Control = MenuRowChoice & {
  key: string
  icon?: string
  label: string
  hint: string
  disabled?: boolean
  run: () => void
}

/** A `one-of` pair is accented as well as lit, as ADS's bars draw it; a toggle is only lit. */
function asButton({ key, icon, label, hint, disabled, checked, tick, run }: Control) {
  return (
    <ToolButton
      key={key}
      icon={icon}
      label={label}
      description={hint}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={disabled}
      active={checked}
      accented={tick === 'one-of' && checked}
      onClick={run}
    />
  )
}

function asRow({ hint, run, ...spec }: Control): MenuRowSpec {
  return closingRow({ ...spec, tip: HINT_RIGHT(hint) }, run)
}

/**
 * The Content Browser's one bar, in its title row — a single toolbar (add, history, search,
 * view; the path sits at the foot, `ContentFooter`), drawn with the pieces of ADS's
 * `CollectionBar` and `ExplorerActions`. Not `CollectionBar` whole: its header layout puts the
 * search before the leading group and greys the zoom in a list, where the author wants it gone.
 *
 * Narrow, it gives way in order — the search down to its minimum, then the folds into « ⋯ » —
 * and never takes a second line: in a 250 px dock, every bar is a row of files nobody sees.
 */
export function ContentBrowserActions() {
  const open = useProjectStore(state => state.fs !== null)
  const remote = useContentStore(state => state.browsedSource !== null)
  if (!open) return null
  return remote ? <LibraryBar /> : <ContentBar />
}

function ContentBar() {
  const { t } = useTranslation()
  const bar = useRef<HTMLDivElement>(null)
  const folded = useBarFolding(bar, FOLDS)
  const folder = useContentStore(browsedFolder)
  const walk = useContentStore(state => state.walk)
  const selection = useContentStore(state => state.selection)
  const collection = useContentStore(state => state.collection)
  const showTrash = useContentStore(state => state.showTrash)
  const expanded = useTreeFolds(state => state.explorer.anyExpanded)
  const ask = useTreeFolds(state => state.ask)
  const grid = collection.view === 'grid'
  const sort: FolderSort = collection.sort === 'nameDesc' ? 'nameDesc' : 'name'
  const trashable = selection.length > 0 && selection.every(isMovable)
  const sorts = useMemo(
    () => FOLDER_SORTS.map(value => ({ value, label: t(`explorer.sort.${value}`) })),
    [t],
  )
  const adds = creationRows(folder, t)
  const zoom = (delta: number) => {
    const size = collection.thumbnailSize + delta
    viewContent({ thumbnailSize: Math.min(MAX_THUMBNAIL, Math.max(MIN_THUMBNAIL, size)) })
  }
  const foldTree = () => ask('explorer')

  const trash: Control = {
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
    run: () => void deleteEntries(selection),
  }
  const trashShown: Control = {
    key: 'showTrash',
    icon: showTrash ? mdiEyeOutline : mdiEyeOffOutline,
    label: t('content.showTrash'),
    hint: t('content.showTrashHint'),
    tick: 'on-off',
    checked: showTrash,
    run: () => viewContent({ trash: !showTrash }),
  }
  const views: Control[] = [
    {
      key: 'grid',
      icon: mdiViewGridOutline,
      label: t('collection.gridView'),
      hint: t('content.gridViewHint'),
      tick: 'one-of',
      checked: grid,
      run: () => viewContent({ view: 'grid' }),
    },
    {
      key: 'list',
      icon: mdiFormatListBulleted,
      label: t('collection.listView'),
      hint: t('content.listViewHint'),
      tick: 'one-of',
      checked: !grid,
      run: () => viewContent({ view: 'list' }),
    },
  ]
  // Only in the grid: a list has no thumbnails to size.
  const zooms: Control[] = grid
    ? [
        {
          key: 'smaller',
          icon: mdiMinus,
          label: t('collection.smaller'),
          hint: t('content.smallerHint'),
          disabled: collection.thumbnailSize <= MIN_THUMBNAIL,
          run: () => zoom(-THUMBNAIL_STEP),
        },
        {
          key: 'larger',
          icon: mdiPlus,
          label: t('collection.larger'),
          hint: t('content.largerHint'),
          disabled: collection.thumbnailSize >= MAX_THUMBNAIL,
          run: () => zoom(THUMBNAIL_STEP),
        },
      ]
    : []
  const sortings = sorts.map((option): Control => ({
    key: option.value,
    label: option.label,
    hint: t('content.sortHint'),
    tick: 'one-of',
    checked: sort === option.value,
    run: () => viewContent({ sort: option.value }),
  }))
  // Rows only: on the bar, FolderNav and TreeFoldButton draw these.
  const walks: Control[] = [
    {
      key: 'back',
      icon: mdiChevronLeft,
      label: t('explorer.back'),
      hint: t('explorer.backHint'),
      disabled: !canWalkBy(walk, -1),
      run: () => viewContent({ step: 'back' }),
    },
    {
      key: 'forward',
      icon: mdiChevronRight,
      label: t('explorer.forward'),
      hint: t('explorer.forwardHint'),
      disabled: !canWalkBy(walk, 1),
      run: () => viewContent({ step: 'forward' }),
    },
  ]
  const fold: Control = {
    key: 'fold',
    icon: expanded ? mdiUnfoldLessHorizontal : mdiUnfoldMoreHorizontal,
    label: t(expanded ? 'inspector.foldAll' : 'inspector.unfoldAll'),
    hint: t(expanded ? 'inspector.foldAllHint' : 'inspector.unfoldAllHint'),
    run: foldTree,
  }
  const more = [
    ...(folded >= 3 ? walks : []),
    ...(folded >= 4 ? [trash] : []),
    ...(folded >= 5 ? views : []),
    ...sortings,
    ...zooms,
    ...(folded >= 2 ? [trashShown] : []),
    ...(folded >= 4 ? [fold] : []),
  ].map(asRow)

  return (
    <div ref={bar} className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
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
      {folded < 4 && asButton(trash)}
      {folded < 3 ? (
        <FolderNav
          canBack={canWalkBy(walk, -1)}
          canForward={canWalkBy(walk, 1)}
          canUp={folder !== ''}
          onBack={() => viewContent({ step: 'back' })}
          onForward={() => viewContent({ step: 'forward' })}
          onUp={() => viewContent({ step: 'up' })}
        />
      ) : (
        // FolderNav's own third button: the way up stays when the history has folded away.
        <ToolButton
          icon={mdiArrowUp}
          label={t('explorer.up')}
          description={t('explorer.upHint')}
          tooltip={TIP_BOTTOM}
          variant="header"
          disabled={folder === ''}
          onClick={() => viewContent({ step: 'up' })}
        />
      )}
      {/* « Filtres », before the search it narrows with: it never folds away. */}
      <ContentFilterMenu />
      <SearchField
        label={t('collection.search')}
        value={collection.search}
        onChange={search => viewContent({ search })}
        scId="explorer.search"
        className={HEADER_SEARCH}
        hint={TIP_BOTTOM(t('collection.search'), undefined, t('collection.searchHint'))}
      />
      <div className="ms-auto flex shrink-0 items-center gap-2">
        {folded < 2 && asButton(trashShown)}
        {folded < 1 && (
          <SelectField
            layout="bar"
            label={t('collection.sort')}
            scId="explorer.sort"
            hint={TIP_BOTTOM(t('collection.sort'), undefined, t('content.sortHint'))}
            options={sorts}
            value={sort}
            onChange={value => viewContent({ sort: value })}
          />
        )}
        {/* The pair is drawn as a pair: which one is on is what says the other exists. */}
        {folded < 5 && views.map(asButton)}
        {/* After the view switch: what leaves from the end of the bar moves nothing before it. */}
        {folded < 1 && zooms.map(asButton)}
        {folded >= 1 && (
          <MenuButton
            icon={mdiDotsHorizontal}
            label={t('content.more')}
            description={t('content.moreHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            rowCount={more.length}
            opensOnClick
            rows={close => renderMenuRows(more, close)}
          />
        )}
      </div>
      {/* Last, as in ADS: the chassis follows the actions with its close button. */}
      {folded < 4 && <TreeFoldButton expanded={expanded} onFold={foldTree} onUnfold={foldTree} />}
    </div>
  )
}
