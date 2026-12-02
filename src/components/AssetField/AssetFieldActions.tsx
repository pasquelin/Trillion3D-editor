import { mdiArrowLeft, mdiMagnify, mdiOpenInNew } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useContentStore } from '@/features/content/contentStore'
import { TIP_LEFT } from '@/helpers/tooltip'
import { ToolButton } from '../ToolButton'
import type { AssetPress } from './assetPress'

/** A button of the field: what it does, or why it cannot. */
export type AssetAction = AssetPress & { refusal?: string }

/** What ← reads of the field: what it would hold of a pick, what it holds, how it changes. */
export type AssetTake = {
  /** The file a Content Browser pick is to the field, null when it offers none (`takenOf`). */
  takenOf: (picked: string) => string | null
  value: string | null
  choose: (path: string) => void
}

type AssetFieldActionsProps = {
  /** ← The file picked in the Content Browser put in the field; absent, ← is drawn inert. */
  take?: AssetTake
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
 * ← The Content Browser's pick put in the field: the one part of a field that follows the
 * browser's selection, so a click there redraws the arrows alone, never every field.
 */
function TakeButton({ takenOf, value, choose }: AssetTake) {
  const { t } = useTranslation()
  const picked = useContentStore(state => state.selection.at(-1))
  const taken = picked === undefined ? undefined : takenOf(picked)
  return takeButton(
    t,
    taken === undefined
      ? t('assets.field.takeNothing')
      : taken === null
        ? t('assets.field.takeRefused')
        : taken === value
          ? t('assets.field.takeHeld')
          : undefined,
    () => taken && choose(taken),
  )
}

/** ← On a field that only shows what it holds: drawn all the same, greyed, saying why (rule 9). */
function ReadOnlyTake() {
  const { t } = useTranslation()
  return takeButton(t, t('assets.field.takeReadOnly'), () => {})
}

function takeButton(t: TFunction, refusal: string | undefined, run: () => void) {
  return actionButton(
    { label: t('assets.field.take'), hint: t('assets.field.takeHint'), refusal, run },
    mdiArrowLeft,
    // The arrow points at the field: to the start, whichever way the language reads.
    'rtl:-scale-x-100',
  )
}

/**
 * The field's own buttons, beside the list it opens: ← takes what the Content Browser has picked,
 * 🔍 shows what it holds there, ↗ opens it in its tab. Always drawn — ← too, on a field that only
 * shows —, greyed with their reason, so the list keeps its width whatever the field holds or
 * allows, as many as `--sc-field-tool-count` keeps room for.
 */
export function AssetFieldActions({ take, reveal, open }: AssetFieldActionsProps) {
  return (
    <>
      {take ? <TakeButton {...take} /> : <ReadOnlyTake />}
      {actionButton(reveal, mdiMagnify)}
      {actionButton(open, mdiOpenInNew)}
    </>
  )
}
