import type { ReactNode } from 'react'
import { GreyedGroup, GreyedTitle } from '@/components/GreyedGroup'
import { SettingLine } from '@/components/Setting/SettingLine'
import { SettingRestoreButton } from '@/components/Setting/SettingRestoreButton'

/**
 * One settings line that may wait on another option: its name and its control greyed together
 * while it does (`GreyedGroup`), its name labelling nothing, no way back to offer. The two lists
 * of settings (a descriptor's, a schema's) wire the same four things and differ in the rest.
 */
export function GateableLine({
  reason,
  id,
  title,
  control,
  help,
  staged,
  stagedLabel,
  restorable,
  restoreOf,
  onRestore,
}: {
  /** The wording of what the line waits on, `null` for one that acts. */
  reason: string | null
  id: string
  title: string
  control: ReactNode
  help: ReactNode
  staged: boolean
  stagedLabel: string
  restorable: boolean
  /** The name the restore button gives itself, when it is not the title. */
  restoreOf?: string
  onRestore: () => void
}) {
  const open = reason === null
  return (
    <SettingLine
      title={open ? title : <GreyedTitle reason={reason}>{title}</GreyedTitle>}
      // A greyed line's name labels nothing: a click on it would reach for an inert control.
      labelFor={open ? id : undefined}
      // Marks the row AND, through the section it belongs to, the entry in the column.
      staged={staged}
      stagedLabel={stagedLabel}
      help={help}
    >
      {open ? control : <GreyedGroup reason={reason}>{control}</GreyedGroup>}
      <SettingRestoreButton restorable={restorable && open} of={restoreOf} onRestore={onRestore} />
    </SettingLine>
  )
}
