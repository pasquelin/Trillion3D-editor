import { useMemo } from 'react'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { lensFields, lensWaits } from './lensFields'
import { PassForm } from './PassForm'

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
  const schema = useEngineSchema()
  const fields = useMemo(() => (schema ? lensFields(schema) : {}), [schema])
  const waits = useMemo(() => (schema ? lensWaits(schema, values) : {}), [schema, values])
  return (
    <PassForm
      fields={fields}
      values={values}
      waits={waits}
      scId="world.post.dof"
      scope="objects.depthOfField"
      onChange={onChange}
    />
  )
}
