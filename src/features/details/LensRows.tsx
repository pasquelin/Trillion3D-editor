import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberRow } from '@/components/rows'
import { QuietNote } from '@/components/QuietNote'
import { useModuleOn } from '@/engine/openProjectModules'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { moduleOfField } from '@/model/kindModules'
import { FOCUS_DEFAULTS, lensFields, lensWaits } from './lensFields'
import { PassForm } from './PassForm'

/** The scene's depth of field, `settings.post.depthOfField`, and its writer. */
type LensRowsProps = {
  /** The engine's settings as they stand over the scene (`useSettingInForce`). */
  inForce: SettingInForce | null
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
}

/**
 * The lens of the scene's depth of field: its focus and its aperture, then its diaphragm, its film,
 * the blur that grows with distance, the swirl and the barrel, each drawn from the engine's schema
 * (`lensFields`) and handed back with the others the scene holds. A film camera
 * on air writes its own lens over some of them (`HANDED`, `runtime/post.ts`), which a note says while
 * the project keeps the module of that lens: they act again as it leaves.
 */
export function LensRows({ inForce, values, onChange }: LensRowsProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const lensed = useModuleOn(moduleOfField('cine'))
  const fields = useMemo(() => (schema ? lensFields(schema) : {}), [schema])
  const waits = useMemo<Record<string, string>>(
    () => (schema && inForce ? lensWaits(schema, values, inForce) : {}),
    [schema, inForce, values],
  )
  const num = (name: keyof typeof FOCUS_DEFAULTS) => {
    const held = values[name]
    const need = waits[name]
    return {
      value: typeof held === 'number' ? held : FOCUS_DEFAULTS[name],
      fallback: FOCUS_DEFAULTS[name],
      blocked: need && t(need),
      onChange: (value: number) => onChange({ ...values, [name]: value }),
    }
  }
  return (
    <>
      {lensed && <QuietNote>{t('details.post.filmCameraNote')}</QuietNote>}
      <NumberRow
        label={t('details.post.focusDistance')}
        {...num('focusDistance')}
        min={0.01}
        step={0.5}
        hint={t('details.post.focusDistanceHint')}
        scId="world.post.dofFocus"
      />
      <NumberRow
        label={t('details.post.aperture')}
        {...num('aperture')}
        min={1}
        max={32}
        step={0.1}
        hint={t('details.post.apertureHint')}
        scId="world.post.dofAperture"
      />
      <PassForm
        fields={fields}
        values={values}
        waits={waits}
        scId="world.post.dof"
        scope="objects.depthOfField"
        onChange={onChange}
      />
    </>
  )
}
