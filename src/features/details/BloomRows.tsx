import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldSchema } from '@/engine/engineSchema'
import { childScope } from '@/features/settings/fieldWords'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { NumberRow } from '@/components/rows'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { isRecord } from '@shared/guards'
import { bloomForms, bloomWaits, type BloomWaits } from './bloomFields'
import { PassForm } from './PassForm'
import { PictureField } from './PictureField'

const SCOPE = 'objects.bloom'
const CONVOLUTION_SCOPE = childScope(SCOPE, 'convolution')

/** What the engine's bloom starts on where the scene sets nothing (`bloomOptions.ts`). */
const DEFAULTS = { intensity: 0.675, threshold: -1, sizeScale: 4 }

/** Nothing drawn or greyed while the schema is read: one object, their rows being memoised. */
const NO_FIELDS: Record<string, FieldSchema> = {}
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
  const waits = useMemo(
    () =>
      schema && inForce ? bloomWaits(schema, values, kernel !== undefined, inForce) : NO_WAITS,
    [schema, inForce, values, kernel],
  )
  const needOf = (name: string) => {
    const need = waits.pass[name]
    return need && t(need)
  }
  const num = (name: keyof typeof DEFAULTS) => {
    const held = values[name]
    return {
      value: typeof held === 'number' ? held : DEFAULTS[name],
      fallback: DEFAULTS[name],
      blocked: needOf(name),
      onChange: (value: number) => onChange({ ...values, [name]: value }),
    }
  }
  return (
    <>
      <PassForm
        fields={forms?.method ?? NO_FIELDS}
        values={values}
        scId="world.post.bloom"
        waits={waits.pass}
        scope={SCOPE}
        onChange={onChange}
      />
      <NumberRow
        label={t('details.post.intensity')}
        {...num('intensity')}
        min={0}
        step={0.05}
        hint={t('details.post.intensityHint')}
        scId="world.post.bloomIntensity"
      />
      <PassForm
        fields={forms?.gaussian ?? NO_FIELDS}
        values={values}
        scId="world.post.bloom"
        waits={waits.pass}
        scope={SCOPE}
        onChange={onChange}
      />
      <NumberRow
        label={t('details.post.threshold')}
        {...num('threshold')}
        min={-1}
        step={0.05}
        hint={t('details.post.thresholdHint')}
        scId="world.post.bloomThreshold"
      />
      <NumberRow
        label={t('details.post.radius')}
        {...num('sizeScale')}
        min={0}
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
        fields={forms?.convolution ?? NO_FIELDS}
        values={isRecord(values.convolution) ? values.convolution : NO_VALUES}
        scId="world.post.bloom.convolution"
        waits={waits.convolution}
        scope={CONVOLUTION_SCOPE}
        onChange={next => onChange({ ...values, convolution: next })}
      />
    </>
  )
}
