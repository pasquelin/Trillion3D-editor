import { mdiDotsHorizontal } from '@mdi/js'
import { Fragment, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useBarFolding } from '@/hooks/useBarFolding'
import { MenuButton } from '../MenuButton'
import { renderMenuRows } from '../menuRows'
import { isBarNode, toolButton, toolRow, type BarItem, type BarTool } from './barTools'

export type CollectionBarHeaderProps = {
  leading?: ReactNode
  /** Before the search, after `leading`. */
  start: readonly BarItem[]
  search: ReactNode
  /** The facets' fields, after the search. They never fold. */
  menus: ReactNode
  /** At the end, before the sort. */
  end: readonly BarItem[]
  /** The sort's field, and its orders as rows for « ⋯ ». */
  sort: { field: ReactNode; rows: readonly BarTool[] } | null
  /** The grid and list pair, none when the bar shows no view switch. */
  views: readonly BarTool[]
  /** The thumbnails' size, only while there are thumbnails to size. */
  zoom: readonly BarTool[]
  className?: string
}

const tools = (items: readonly BarItem[]): BarTool[] =>
  items.filter((item): item is BarTool => !isBarNode(item))

/**
 * A collection's bar in a title row — the bottom band's panels, where every other row is a row of
 * files nobody sees. One line, whatever the width: the search gives way down to its minimum, then
 * the controls fold into « ⋯ » in their order — the sort and the zoom first, each caller's tools by
 * their `folds`, the view switch last. What has no `folds` (the add menu, the way up) never leaves.
 */
export function CollectionBarHeader({
  leading,
  start,
  search,
  menus,
  end,
  sort,
  views,
  zoom,
  className,
}: CollectionBarHeaderProps) {
  const { t } = useTranslation()
  const bar = useRef<HTMLDivElement>(null)
  const callers = [...tools(start), ...tools(end)]
  const before = Math.max(
    0,
    ...callers.flatMap(tool => tool.folds ?? []),
    sort || zoom.length ? 1 : 0,
  )
  const viewsRank = before + 1
  const folded = useBarFolding(bar, views.length ? viewsRank : before)
  const gone = (rank: number | undefined) => rank !== undefined && rank <= folded
  const drawn = (items: readonly BarItem[]) =>
    items.map(item =>
      isBarNode(item) ? (
        <Fragment key={item.key}>{item.node}</Fragment>
      ) : gone(item.folds) ? null : (
        toolButton(item)
      ),
    )
  // Left to right, as they stood on the bar.
  const folds = [
    ...callers.filter(tool => gone(tool.folds)),
    ...(gone(viewsRank) ? views : []),
    ...(gone(1) ? [...(sort?.rows ?? []), ...zoom] : []),
  ]
  const ends = end.length > 0 || sort !== null || views.length > 0 || zoom.length > 0

  return (
    <div
      ref={bar}
      className={cn('flex min-w-0 flex-1 items-center gap-2 overflow-hidden', className)}
    >
      {leading}
      {drawn(start)}
      {search}
      {menus}
      {/* Only with something in it: an empty box still takes a gap, and the bar's end then stood
          a gap further from the panel's edge than its start. */}
      {ends && (
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {drawn(end)}
          {!gone(1) && sort?.field}
          {/* The pair is drawn as a pair: which one is on is what says the other exists. */}
          {!gone(viewsRank) && views.map(toolButton)}
          {/* After the view switch: what leaves from the end of the bar moves nothing before it. */}
          {!gone(1) && zoom.map(toolButton)}
          {folds.length > 0 && (
            <MenuButton
              icon={mdiDotsHorizontal}
              label={t('collection.overflow')}
              description={t('collection.overflowHint')}
              tooltip={TIP_BOTTOM}
              variant="header"
              rowCount={folds.length}
              opensOnClick
              rows={close => renderMenuRows(folds.map(toolRow), close)}
              // A lone row opens no menu: the button does what it would have offered.
              onAct={() => folds[0]?.run()}
            />
          )}
        </div>
      )}
    </div>
  )
}
