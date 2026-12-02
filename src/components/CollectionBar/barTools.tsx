import type { ReactNode } from 'react'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { closingRow } from '../closingRow'
import type { MenuRowBase, MenuRowChoice } from '../MenuRow'
import type { MenuRowSpec } from '../menuRows'
import { ToolButton } from '../ToolButton'

/** One control of a bar, declared once: a button while it fits, a « ⋯ » row once folded. */
export type BarTool = MenuRowChoice &
  Pick<MenuRowBase, 'mirrored'> & {
    key: string
    icon?: string
    label: string
    /** What it does, for its bubble — never its label again. */
    hint: string
    disabled?: boolean
    run: () => void
    /**
     * When it leaves the bar for « ⋯ » as the bar narrows: the sort and the zoom go at 1, the view
     * switch last, a tool's own number between. None: it never leaves the bar.
     */
    folds?: number
  }

/** A control drawn as it is, which never folds: a menu button, a field. */
export type BarNode = { key: string; node: ReactNode }

export type BarItem = BarTool | BarNode

export const isBarNode = (item: BarItem): item is BarNode => 'node' in item

/** A `one-of` pair is accented as well as lit, as ADS's bars draw it; a toggle is only lit. */
export function toolButton({ key, icon, label, hint, disabled, checked, tick, run }: BarTool) {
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

/** The same control as a row of « ⋯ », its tick kept. */
export function toolRow({ hint, run, folds, ...spec }: BarTool): MenuRowSpec {
  return closingRow({ ...spec, tip: HINT_RIGHT(hint) }, run)
}
