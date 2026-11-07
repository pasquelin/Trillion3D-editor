import { mdiOpenInNew } from '@mdi/js'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { TIP_LEFT } from '@/helpers/tooltip'
import { projectScriptPaths } from '@/features/code/projectScripts'
import { fileChoice } from '@/features/content/FilePicture'
import { openDocument } from '@/features/shell/documents'
import { basename } from '@/vfs/types'
import { tipOf } from '@/components/fieldDisabled'

export type ScriptFieldProps = {
  label: string
  value: string
  onChange: (script: string) => void
  scId?: string
  /** What to do first, where the choice waits on something: greyed, taking no change. */
  blocked?: string
}

/** What « no script » is called, since a select needs a value for it. */
const NONE = ''

/**
 * The script a component runs, chosen from the project's own — the studio's `ScriptField`, on the
 * select its `LinkField` is built over, with the open button beside it.
 *
 * A script the project no longer holds stays OFFERED, marked missing: dropping it would rewrite
 * the component on the first edit, which is what a missing link must never do.
 */
export function ScriptField({ label, value, onChange, scId, blocked }: ScriptFieldProps) {
  const { t } = useTranslation()
  const [scripts, setScripts] = useState<string[]>([])

  // Read from the project on opening, as the studio reads the disk: a script written since the
  // panel last drew is offered at once.
  useEffect(() => {
    let live = true
    projectScriptPaths()
      .then(paths => live && setScripts(paths))
      .catch(() => live && setScripts([]))
    return () => {
      live = false
    }
  }, [value])

  const options = useMemo(() => {
    const files = scripts.map(path => basename(path))
    const named = scripts.map((path, index) =>
      fileChoice(
        path,
        // By file name, the row being narrow — and by path where two would read alike.
        files.filter(file => file === files[index]).length > 1 ? path : (files[index] ?? path),
      ),
    )
    const known = value === NONE || scripts.includes(value)
    return [
      { value: NONE, label: t('inspector.scriptNone') },
      ...named,
      ...(known ? [] : [{ value, label: t('inspector.scriptMissing', { name: basename(value) }) }]),
    ]
  }, [scripts, value, t])

  return (
    <SelectField<string>
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      hint={tipOf(t('game.fieldHints.script.source'), blocked)}
      disabled={blocked !== undefined}
      scId={scId}
      actions={
        <ToolButton
          icon={mdiOpenInNew}
          label={t('inspector.openScript')}
          description={t('inspector.openScriptHint')}
          tooltip={TIP_LEFT}
          variant="header"
          disabled={value === NONE}
          onClick={() => openDocument('code', value)}
        />
      }
    />
  )
}
