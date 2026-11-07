import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { runAction } from '@/core/actions/registry'
import { WindowButton } from '@/components/WindowButton'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import type { ModelRef } from './modelTarget'

type RebuildButtonProps = {
  model: ModelRef | null
  /** The page cannot compile, and no bridge does in its place. */
  blocked: boolean
}

type Refusal = 'blocked' | 'noSource' | 'notCompiled'

/** What the tooltip says in place of the button's own sentence, for each reason. */
const REFUSED: Record<Refusal, string> = {
  blocked: 'compile.inspector.rebuildBlocked',
  noSource: 'compile.inspector.rebuildNoSource',
  notCompiled: 'compile.inspector.rebuildNotCompiled',
}

function refusal(model: ModelRef | null, blocked: boolean): Refusal | null {
  if (blocked) return 'blocked'
  if (!model?.source) return 'noSource'
  return model.compiled ? null : 'notCompiled'
}

/**
 * Rebuilds one model's HLODs: `compile.rebuild`, its own settings into its own folder.
 * Refused rather than disabled, as the window's « Ajouter à la scène » is: the tooltip says why.
 */
export function RebuildButton({ model, blocked }: RebuildButtonProps) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const why = refusal(model, blocked)

  const rebuild = async () => {
    if (why || !model || busy) return
    setBusy(true)
    await runAction('compile.rebuild', { model: model.folder })
    setBusy(false)
  }

  return (
    <WindowButton
      size="row"
      aria-disabled={why !== null || busy || undefined}
      {...HINT_BOTTOM(t(why ? REFUSED[why] : 'compile.inspector.rebuildHint'))}
      onClick={() => void rebuild()}
    >
      {t('compile.inspector.rebuild')}
    </WindowButton>
  )
}
