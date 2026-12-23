import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldSchema } from '@/engine/engineSchema'
import { childScope, fieldWords } from '@/features/settings/fieldWords'
import { useSettingInForce } from '@/features/settings/gates/useSettingInForce'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { withRowValue } from '@/features/settings/schemaControl'
import { NumberRow } from '@/components/rows'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { isRecord } from '@shared/guards'
import { bloomForms, bloomWaits, type BloomWaits } from './bloomFields'
import { PictureField } from './PictureField'

const SCOPE = 'objects.bloom'
const WORDS = fieldWords(SCOPE)
const CONVOLUTION_WORDS = fieldWords(childScope(SCOPE, 'convolution'))

/** What the engine's bloom starts on where the scene sets nothing (`bloomOptions.ts`). */
const DEFAULTS = { intensity: 0.675, threshold: -1, sizeScale: 4 }

/** Nothing drawn or greyed while the schema is read: one object, the forms being memoised. */
const NO_FIELDS: Record<string, FieldSchema> = {}
const NO_WAITS: BloomWaits = { pass: {}, convolution: {} }
const NO_VALUES: Record<string, unknown> = {}

type BloomRowsProps = {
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
export function BloomRows({ values, onChange, kernel, onKernel }: BloomRowsProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const inForce = useSettingInForce(schema)
  const forms = useMemo(() => (schema ? bloomForms(schema) : null), [schema])
  const waits = useMemo(() => {
    if (!schema || !inForce) return NO_WAITS
    const worded = (needs: Record<string, string>) =>
      Object.fromEntries(Object.entries(needs).map(([name, need]) => [name, t(need)]))
    const { pass, convolution } = bloomWaits(schema, values, kernel !== undefined, inForce)
    return { pass: worded(pass), convolution: worded(convolution) }
  }, [schema, inForce, values, kernel, t])
  const convolution = isRecord(values.convolution) ? values.convolution : NO_VALUES
  // The writers keep their identity for the memoised forms, the values read when called.
  const latest = useLatest({ values, convolution, onChange })
  const write = useCallback(
    (name: string, value: unknown) =>
      latest.current.onChange(withRowValue(latest.current.values, name, value)),
    [latest],
  )
  const writeConvolution = useCallback(
    (name: string, value: unknown) =>
      write('convolution', withRowValue(latest.current.convolution, name, value)),
    [latest, write],
  )
  const num = (name: keyof typeof DEFAULTS) => {
    const held = values[name]
    return {
      value: typeof held === 'number' ? held : DEFAULTS[name],
      fallback: DEFAULTS[name],
      blocked: waits.pass[name],
      onChange: (value: number) => write(name, value),
    }
  }
  return (
    <>
      <SchemaForm
        fields={forms?.method ?? NO_FIELDS}
        values={values}
        scId="world.post.bloom"
        words={WORDS}
        blocked={waits.pass}
        onChange={write}
      />
      <NumberRow
        label={t('details.post.intensity')}
        {...num('intensity')}
        min={0}
        step={0.05}
        hint={t('details.post.intensityHint')}
        scId="world.post.bloomIntensity"
      />
      <SchemaForm
        fields={forms?.gaussian ?? NO_FIELDS}
        values={values}
        scId="world.post.bloom"
        words={WORDS}
        blocked={waits.pass}
        onChange={write}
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
        blocked={waits.pass.kernel}
        scId="world.post.bloomKernel"
        onChange={onKernel}
      />
      <SchemaForm
        fields={forms?.convolution ?? NO_FIELDS}
        values={convolution}
        scId="world.post.bloom.convolution"
        words={CONVOLUTION_WORDS}
        blocked={waits.convolution}
        onChange={writeConvolution}
      />
    </>
  )
}
