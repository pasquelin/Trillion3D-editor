import { cn } from '@/helpers/cn'
import { UiIcon } from '../UiIcon'
import { WindowNavItem, type WindowNavItemProps } from './WindowNavItem'

export type RailRowProps = Pick<
  WindowNavItemProps,
  'active' | 'hint' | 'onSelect' | 'depth' | 'nested' | 'scId' | 'hintSide'
> & {
  label: string
  /** How many it holds, in the end column; none for a row that holds nothing, a document. */
  count?: number
  /** Its glyph, in its kind's hue; a kind of no hue keeps the text's. */
  icon?: { path: string; ink?: string }
}

/**
 * A row of the library's columns: what it shows and how many it holds. The families on the left,
 * and the documents opened last on the right of the empty centre, so both read as one list.
 */
export function RailRow({ label, count, icon, ...entry }: RailRowProps) {
  return (
    <WindowNavItem {...entry} className="gap-2 px-2">
      {icon && <UiIcon path={icon.path} size={14} className={cn('shrink-0', icon.ink)} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className="text-muted text-tiny shrink-0 tabular-nums">{count}</span>
      )}
    </WindowNavItem>
  )
}
