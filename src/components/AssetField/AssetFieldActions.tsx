import { mdiArrowLeft, mdiMagnify, mdiOpenInNew } from '@mdi/js'
import { TIP_LEFT } from '@/helpers/tooltip'
import { ToolButton } from '../ToolButton'
import type { AssetPress } from './assetPress'

/** A button of the field: what it does, or why it cannot. */
export type AssetAction = AssetPress & { refusal?: string }

type AssetFieldActionsProps = {
  /** ← The file picked in the Content Browser put in the field; absent on a field that shows only. */
  take?: AssetAction
  /** 🔍 The file held shown in the Content Browser. */
  reveal: AssetAction
  /** ↗ The file held opened in its tab. */
  open: AssetAction
}

function actionButton(action: AssetAction, icon: string, className?: string) {
  return (
    <ToolButton
      icon={icon}
      label={action.label}
      // Greyed, it says first what to do, then what it would do (rule 9).
      description={action.refusal ? `${action.refusal} ${action.hint}` : action.hint}
      tooltip={TIP_LEFT}
      variant="header"
      disabled={action.refusal !== undefined}
      className={className}
      onClick={action.run}
    />
  )
}

/**
 * The field's own buttons, beside the list it opens: ← takes what the Content Browser has picked,
 * 🔍 shows what it holds there, ↗ opens it in its tab. Always drawn, greyed with their reason, so
 * the list keeps its width whatever the field holds.
 */
export function AssetFieldActions({ take, reveal, open }: AssetFieldActionsProps) {
  return (
    <>
      {/* The arrow points at the field: to the start, whichever way the language reads. */}
      {take && actionButton(take, mdiArrowLeft, 'rtl:-scale-x-100')}
      {actionButton(reveal, mdiMagnify)}
      {actionButton(open, mdiOpenInNew)}
    </>
  )
}
