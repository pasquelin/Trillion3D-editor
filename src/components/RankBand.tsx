// SPDX-License-Identifier: MIT
import type { ReactNode } from 'react'
import { mdiTrashCanOutline } from '@mdi/js'
import { TIP_LEFT } from '@/helpers/tooltip'
import { FieldActions } from './FieldActions'
import { FIELD_BLOCK } from './panelStyles'
import { PANEL_GROUP_LABEL_WIDE } from './styles'
import { ToolButton } from './ToolButton'

export type RemoveButtonProps = {
  label: string
  onClick: () => void
}

/** The trash button every removable band and section header ends on. */
export function RemoveButton({ label, onClick }: RemoveButtonProps) {
  return (
    <ToolButton
      icon={mdiTrashCanOutline}
      label={label}
      tooltip={TIP_LEFT}
      variant="header"
      onClick={onClick}
    />
  )
}

export type RankBandProps = {
  /** « Binding 2 », « Transition 1 »: the rank the band's title reads. */
  title: string
  removeLabel: string
  onRemove: () => void
  children: ReactNode
}

/** One ranked item of a section, as a full-bleed band: its title and trash, then its fields. */
export function RankBand({ title, removeLabel, onRemove, children }: RankBandProps) {
  return (
    <div className={FIELD_BLOCK}>
      <div className="flex items-center gap-2">
        <span className={PANEL_GROUP_LABEL_WIDE}>{title}</span>
        <FieldActions>
          <RemoveButton label={removeLabel} onClick={onRemove} />
        </FieldActions>
      </div>
      {children}
    </div>
  )
}
