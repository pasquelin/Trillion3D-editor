import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldSchema } from '@/engine/engineSchema'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { withRowValue } from '@/features/settings/schemaControl'
import { useLatest } from '@/hooks/useLatest'

type PassFormProps = {
  fields: Record<string, FieldSchema>
  /** The options the scene holds, those of no row here included. */
  values: Record<string, unknown>
  /** Handed `values` with one of them changed. */
  onChange: (values: Record<string, unknown>) => void
  /** What each field that changes nothing waits on, by the key of its sentence. */
  waits: Readonly<Record<string, string>>
  scId: string
  /** Where the fields' words live in the bundle (`fieldWords`). */
  scope: string
}

/**
 * Some options of an effect of the scene's picture, drawn from the engine's schema and handed back
 * with the others the scene holds.
 */
export function PassForm({ fields, values, onChange, waits, scId, scope }: PassFormProps) {
  const { t } = useTranslation()
  const blocked = useMemo(
    () => Object.fromEntries(Object.entries(waits).map(([name, need]) => [name, t(need)])),
    [waits, t],
  )
  // The writer keeps its identity for the memoised form, the values read when called.
  const latest = useLatest({ values, onChange })
  const write = useCallback(
    (name: string, value: unknown) =>
      latest.current.onChange(withRowValue(latest.current.values, name, value)),
    [latest],
  )
  return (
    <SchemaForm
      fields={fields}
      values={values}
      scId={scId}
      words={fieldWords(scope)}
      blocked={blocked}
      onChange={write}
    />
  )
}
