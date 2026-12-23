import { useMemo } from 'react'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { motionBlurFields, motionBlurWaits } from './motionBlurFields'
import { PassForm } from './PassForm'

/** The scene's motion blur, `settings.post.motionBlur`, and its writer. */
type MotionBlurRowsProps = {
  /** The engine's settings as they stand over the scene (`useSettingInForce`). */
  inForce: SettingInForce | null
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
}

/**
 * The scene's motion blur: its strength, its longest streak, the frame rate it is relative to and
 * whether the camera's own motion blurs, each greyed while the engine's settings impose or cut it
 * (`motionBlurWaits`).
 */
export function MotionBlurRows({ inForce, values, onChange }: MotionBlurRowsProps) {
  const schema = useEngineSchema()
  const fields = useMemo(() => (schema ? motionBlurFields(schema) : {}), [schema])
  const waits = useMemo(
    () => (schema && inForce ? motionBlurWaits(schema, values, inForce) : {}),
    [schema, inForce, values],
  )
  return (
    <PassForm
      fields={fields}
      values={values}
      waits={waits}
      scId="world.post.motionBlur"
      scope="objects.motionBlur"
      onChange={onChange}
    />
  )
}
