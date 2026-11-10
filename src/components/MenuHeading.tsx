import { cn } from '@/helpers/cn'
import { PANEL_GROUP_LABEL } from './panelStyles'

/**
 * The word over a group of a menu's rows — the menu bar's « Formes », the mode menu's « Paysage ».
 * Not a row: nothing to choose, no stop for the keys, which walk the rows under it.
 */
export function MenuHeading({ label }: { label: string }) {
  return <div className={cn(PANEL_GROUP_LABEL, 'px-2 pt-2 pb-1')}>{label}</div>
}
