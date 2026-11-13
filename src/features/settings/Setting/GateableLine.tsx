import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { GreyedGroup, GreyedTitle } from '@/components/GreyedGroup'
import { SettingLine } from '@/components/Setting/SettingLine'
import { SettingRestoreButton } from '@/components/Setting/SettingRestoreButton'
import { WINDOW_HELP } from '@/components/windowStyles'

/**
 * One settings line that may wait on another option: its name and its control greyed together
 * while it does (`GreyedGroup`), its name labelling nothing, no way back to offer. The two lists
 * of settings (a descriptor's, a schema's) wire the same things — the dot's wording, the help's
 * paragraph included — and differ in the rest.
 */
export function GateableLine({
  reason,
  id,
  title,
  control,
  help,
  helpId,
  staged,
  restorable,
  restoreOf,
  onRestore,
}: {
  /** The wording of what the line waits on, `null` for one that acts. */
  reason: string | null
  id: string
  title: string
  control: ReactNode
  /** What the line does, in a sentence beneath it; left out, the line has none. */
  help: string | undefined
  /** The sentence's id, which the control's `aria-describedby` names. */
  helpId: string
  staged: boolean
  restorable: boolean
  /** The name the restore button gives itself, when it is not the title. */
  restoreOf?: string
  onRestore: () => void
}) {
  const { t } = useTranslation()
  const open = reason === null
  return (
    <SettingLine
      title={open ? title : <GreyedTitle reason={reason}>{title}</GreyedTitle>}
      // A greyed line's name labels nothing: a click on it would reach for an inert control.
      labelFor={open ? id : undefined}
      // Marks the row AND, through the section it belongs to, the entry in the column.
      staged={staged}
      stagedLabel={t('settings.modified')}
      help={
        help !== undefined && (
          <p id={helpId} className={WINDOW_HELP}>
            {help}
          </p>
        )
      }
    >
      {open ? control : <GreyedGroup reason={reason}>{control}</GreyedGroup>}
      <SettingRestoreButton restorable={restorable && open} of={restoreOf} onRestore={onRestore} />
    </SettingLine>
  )
}
