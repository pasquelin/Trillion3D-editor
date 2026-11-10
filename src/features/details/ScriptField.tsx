import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { tipOf } from '@/components/fieldDisabled'
import type { AssetListing } from '@/hooks/useProjectAssets'
import { isScriptPath } from '@/model/project'

export type ScriptFieldProps = {
  label: string
  value: string
  onChange: (script: string) => void
  scId?: string
  /** What to do first, where the choice waits on something: greyed, taking no change. */
  blocked?: string
}

/** What « no script » is stored as. */
const NONE = ''

const SCRIPTS: readonly AssetType[] = ['script']

/** The scripts the game runs: a declaration file (`.d.ts`) is code to read, never to run. */
const RUNNABLE: AssetListing = { key: 'scripts', keep: isScriptPath }

/**
 * The script a component runs, chosen from the project's own on the editor's one asset field. A
 * script the project no longer holds stays named, said missing: dropping it would rewrite the
 * component on the first edit, which is what a missing link must never do.
 */
export function ScriptField({ label, value, onChange, scId, blocked }: ScriptFieldProps) {
  const { t } = useTranslation()
  return (
    <AssetField
      label={label}
      value={value === NONE ? null : value}
      accepts={SCRIPTS}
      only={RUNNABLE}
      emptyLabel={t('inspector.scriptNone')}
      onChange={script => onChange(script ?? NONE)}
      hint={tipOf(t('game.fieldHints.script.source'), blocked)}
      waiting={blocked}
      scId={scId}
    />
  )
}
