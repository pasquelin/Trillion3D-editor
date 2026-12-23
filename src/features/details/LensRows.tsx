import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { withRowValue } from '@/features/settings/schemaControl'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { lensFields, lensWaits } from './lensFields'

const LENS_WORDS = fieldWords('objects.depthOfField')

/** The scene's depth of field, `settings.post.depthOfField`, and its writer. */
type LensRowsProps = {
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
}

/**
 * The lens of the scene's depth of field past its focus and its aperture: its diaphragm, its film,
 * the blur that grows with distance, the swirl and the barrel, each drawn from the engine's schema
 * (`lensFields`) and handed back with the others the scene holds.
 */
export function LensRows({ values, onChange }: LensRowsProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const fields = useMemo(() => (schema ? lensFields(schema) : {}), [schema])
  const blocked = useMemo(
    () =>
      schema
        ? Object.fromEntries(
            Object.entries(lensWaits(schema, values)).map(([name, need]) => [name, t(need)]),
          )
        : undefined,
    [schema, values, t],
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
      scId="world.post.dof"
      words={LENS_WORDS}
      blocked={blocked}
      onChange={write}
    />
  )
}
