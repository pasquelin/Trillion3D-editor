import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { runAction } from '@/core/actions/registry'
import { WindowButton } from '@/components/WindowButton'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useCompiling } from './compileStore'
import type { ModelRef } from './modelTarget'

type RebuildButtonProps = {
  model: ModelRef | null
  /** The page cannot compile, and no bridge does in its place. */
  blocked: boolean
}

type Refusal = 'blocked' | 'noSource' | 'notCompiled' | 'running'

/** What the tooltip says in place of the button's own sentence, for each reason. */
const REFUSED: Record<Refusal, string> = {
  blocked: 'compile.inspector.rebuildBlocked',
  noSource: 'compile.inspector.rebuildNoSource',
  notCompiled: 'compile.inspector.rebuildNotCompiled',
  running: 'compile.inspector.rebuildRunning',
}

function refusal(model: ModelRef | null, blocked: boolean, running: boolean): Refusal | null {
  if (running) return 'running'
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
  // Greyed until the compile it started ends, not only while it starts: it returns at once.
  const running = useCompiling(model?.folder ?? null)
  const why = refusal(model, blocked, running)

  const rebuild = async () => {
    if (why || !model || busy) return
    setBusy(true)
    await runAction('compile.rebuild', { model: model.folder })
    setBusy(false)
  }

  const hint = t(why ? REFUSED[why] : 'compile.inspector.rebuildHint')
  return (
    <WindowButton
      size="row"
      aria-disabled={why !== null || busy || undefined}
      {...HINT_BOTTOM(hint)}
      onClick={() => void rebuild()}
    >
      {t('compile.inspector.rebuild')}
    </WindowButton>
  )
}
