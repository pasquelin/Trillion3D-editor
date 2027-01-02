import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { childScope } from '@/features/settings/fieldWords'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { NumberRow } from '@/components/rows'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useKernelReading } from '@/stores/bloomKernels'
import { isRecord } from '@shared/guards'
import { bloomForms, bloomWaits, type BloomWaits } from './bloomFields'
import { passBounds, passNumber } from './passFields'
import { PassForm } from './PassForm'
import { PictureField } from './PictureField'

const SCOPE = 'objects.bloom'
const CONVOLUTION_SCOPE = childScope(SCOPE, 'convolution')

/** Nothing greyed or set: one object, their rows being memoised. */
const NO_WAITS: BloomWaits = { pass: {}, convolution: {} }
const NO_VALUES: Record<string, unknown> = {}

type BloomRowsProps = {
  /** The engine's settings as they stand over the scene (`useSettingInForce`). */
  inForce: SettingInForce | null
  /** The scene's bloom, `settings.post.bloom`. */
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
  /** The picture its convolution draws with, `settings.post.bloomKernel`. */
  kernel: string | undefined
  onKernel: (path: string | null) => void
}

/**
 * The scene's bloom: the method that makes the glow, its strength, then what each method alone
 * reads — the Gaussian blurs their threshold and size, the convolution its kernel and its
 * settings —, the fields and their bounds from the engine's schema (`bloomForms`), those of the
 * method not chosen greyed (`bloomWaits`).
 */
export function BloomRows({ inForce, values, onChange, kernel, onKernel }: BloomRowsProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const forms = useMemo(() => (schema ? bloomForms(schema) : null), [schema])
  const reading = useKernelReading(kernel)
  const waits = useMemo(
    () => (schema && inForce ? bloomWaits(schema, values, reading, inForce) : NO_WAITS),
    [schema, inForce, values, reading],
  )
  const needOf = (name: string) => {
    const need = waits.pass[name]
    return need && t(need)
  }
  const num = (name: 'intensity' | 'threshold' | 'sizeScale') => ({
    ...passNumber(values, name, Number(forms?.own[name]?.default), onChange),
    ...passBounds(forms?.own[name]),
    blocked: needOf(name),
  })
  if (!forms) return null
  return (
    <>
      <PassForm
        fields={forms.method}
        values={values}
        scId="world.post.bloom"
        waits={waits.pass}
        scope={SCOPE}
        onChange={onChange}
      />
      <NumberRow
        label={t('details.post.intensity')}
        {...num('intensity')}
        step={0.05}
        hint={t('details.post.intensityHint')}
        scId="world.post.bloomIntensity"
      />
      <PassForm
        fields={forms.gaussian}
        values={values}
        scId="world.post.bloom"
        waits={waits.pass}
        scope={SCOPE}
        onChange={onChange}
      />
      <NumberRow
        label={t('details.post.threshold')}
        {...num('threshold')}
        step={0.05}
        hint={t('details.post.thresholdHint')}
        scId="world.post.bloomThreshold"
      />
      <NumberRow
        label={t('details.post.radius')}
        {...num('sizeScale')}
        step={0.1}
        hint={t('details.post.radiusHint')}
        scId="world.post.bloomSize"
      />
      <PictureField
        label={t('details.post.bloomKernel')}
        hint={t('details.post.bloomKernelHint')}
        value={kernel ?? null}
        blocked={needOf('kernel')}
        scId="world.post.bloomKernel"
        onChange={onKernel}
      />
      <PassForm
        fields={forms.convolution}
        values={isRecord(values.convolution) ? values.convolution : NO_VALUES}
        scId="world.post.bloom.convolution"
        waits={waits.convolution}
        scope={CONVOLUTION_SCOPE}
        onChange={next => onChange({ ...values, convolution: next })}
      />
    </>
  )
}
