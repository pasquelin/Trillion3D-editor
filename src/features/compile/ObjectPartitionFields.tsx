import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { ResetButton } from '@/components/ResetButton'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  defaultLayerOf,
  layerName,
  layersOf,
  sceneFlag,
  streamingOff,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from './hlodModel'
import { ALWAYS, loadingChoices, loadingOf } from './loadingDistances'

/** The value of a list's « default » entry: names are never a lone space. */
export const DEFAULT_CHOICE = ' '

type FlagField = 'includeInHlod' | 'keepAsInstance' | 'farField'
type DrawEnd = 'min' | 'max'

const endOf = (settings: ObjectSettings, end: DrawEnd) =>
  settings.drawDistance ? settings.drawDistance[end] : undefined

/** What the HLOD rows wait on: nothing, or the sentence saying what to do first. */
type HlodGate = { open: true } | { open: false; reason: string }

type ObjectPartitionFieldsProps = {
  /** The options the next build gets: what lists the distances (grids) to choose from. */
  effective: Options
  /** What this element sets for itself. */
  own: ObjectSettings
  /** The handle the MCP reaches the fields by. */
  id: string
  /** The field that picks its HLOD layer: a model's own layers, or a scene's layer files. */
  layer: ReactNode
  /** Whether its HLOD rows take a change: some layer must stand for it. */
  hlod: HlodGate
  /** Why the build would leave this element out whole, greying every row; null when it enters. */
  refusal?: string | null
  /** Whether the elements edited together disagree on this reading: « Multiple Values ». */
  differ?: (read: (settings: ObjectSettings) => unknown) => boolean
  set: (patch: ObjectPatch) => void
}

const agreed = () => false

/**
 * One element's loading and HLOD settings, an object of a model's or a scene actor's, as a person
 * reads them: how far it loads (a distance, or always), its HLOD layer, whether it enters the
 * stand-ins or stays as itself in them, and the distances it is drawn between.
 */
export function ObjectPartitionFields({
  effective,
  own,
  id,
  layer,
  hlod,
  refusal = null,
  differ = agreed,
  set,
}: ObjectPartitionFieldsProps) {
  const { t, i18n } = useTranslation()
  const streams = !streamingOff(effective)
  const loading = (one: ObjectSettings) => loadingOf(one, effective)
  const choices = loadingChoices(t, effective, i18n.language)
  // A switch or a choice has no drag to hold: each is an undo step of its own.
  const choose = ownGesture(set)
  const hint = (sentence: string, waits: string | null = null) =>
    HINT_LEFT(refusal ?? waits ?? sentence)

  // Offered as soon as one of the elements edited together sets it, refused or not: what was set
  // before it came to be refused can always be taken back.
  const resetOf = (read: (settings: ObjectSettings) => unknown, patch: ObjectPatch) =>
    (read(own) ?? null) === null && !differ(read) ? undefined : () => choose(patch)
  const flag = (field: FlagField, standing: boolean) => ({
    value: own[field] ?? standing,
    mixed: differ(one => one[field] ?? standing),
    onReset: resetOf(one => one[field], { [field]: null }),
    onChange: (value: boolean) => choose({ [field]: value }),
  })
  const included = own.includeInHlod ?? sceneFlag(effective, 'hlodInclude') ?? true
  const hlodWaits = hlod.open ? null : hlod.reason
  const drawEnd = (end: DrawEnd) => ({
    value: endOf(own, end) ?? 0,
    min: 0,
    disabled: refusal !== null,
    mixed: differ(one => endOf(one, end) ?? 0),
    onReset: resetOf(one => endOf(one, end), { drawDistance: { [end]: null } }),
    onChange: (value: number) => set({ drawDistance: { [end]: value } }),
    ...EDIT_GESTURE,
  })

  return (
    <>
      <SelectField<string>
        label={t('compile.loading.label')}
        value={differ(loading) ? null : loading(own) || DEFAULT_CHOICE}
        unnamedLabel={t('details.multipleValues')}
        options={choices.map(({ value, label }) => ({ value: value || DEFAULT_CHOICE, label }))}
        hint={hint(
          t('compile.loading.hint'),
          streams ? null : t('compile.inspector.restoreStreamingFirst'),
        )}
        scId={`${id}.loading`}
        disabled={refusal !== null || !streams}
        actions={
          <ResetButton
            onReset={
              streams
                ? resetOf(one => (loading(one) === '' ? null : loading(one)), {
                    spatiallyLoaded: null,
                    runtimeGrid: null,
                  })
                : undefined
            }
          />
        }
        onChange={value =>
          choose(
            value === ALWAYS
              ? { spatiallyLoaded: false, runtimeGrid: null }
              : { spatiallyLoaded: null, runtimeGrid: value === DEFAULT_CHOICE ? null : value },
          )
        }
      />
      {layer}
      <ToggleField
        label={t('compile.inspector.include')}
        hint={hint(t('compile.inspector.includeHint'), hlodWaits)}
        scId={`${id}.includeInHlod`}
        disabled={refusal !== null || !hlod.open}
        {...flag('includeInHlod', sceneFlag(effective, 'hlodInclude') ?? true)}
      />
      <ToggleField
        label={t('compile.inspector.keep')}
        hint={hint(
          t('compile.inspector.keepHint'),
          hlodWaits ?? (included ? null : t('compile.inspector.includeFirst')),
        )}
        scId={`${id}.keepAsInstance`}
        disabled={refusal !== null || !hlod.open || !included}
        {...flag('keepAsInstance', sceneFlag(effective, 'hlodInstance') ?? false)}
      />
      <NumberField
        label={t('compile.inspector.drawMin')}
        hint={hint(t('compile.inspector.drawMinHint'))}
        scId={`${id}.drawDistance.min`}
        {...drawEnd('min')}
      />
      <NumberField
        label={t('compile.inspector.drawMax')}
        hint={hint(t('compile.inspector.drawMaxHint'))}
        scId={`${id}.drawDistance.max`}
        {...drawEnd('max')}
      />
      <ToggleField
        label={t('compile.inspector.farField')}
        hint={hint(t('compile.inspector.farFieldHint'))}
        scId={`${id}.farField`}
        disabled={refusal !== null}
        {...flag('farField', false)}
      />
    </>
  )
}

type ModelLayerFieldProps = {
  effective: Options
  own: ObjectSettings
  id: string
  differ?: (read: (settings: ObjectSettings) => unknown) => boolean
  set: (patch: ObjectPatch) => void
}

/** A compiled model's object choosing among the model's own layers, or its default one. */
export function ModelLayerField({
  effective,
  own,
  id,
  differ = agreed,
  set,
}: ModelLayerFieldProps) {
  const { t } = useTranslation()
  const fallback = defaultLayerOf(effective)
  const layers = layersOf(effective)
  const choose = ownGesture(set)
  const reset =
    own.hlodLayer === null && !differ(one => one.hlodLayer)
      ? undefined
      : () => choose({ hlodLayer: null })
  return (
    <SelectField<string>
      label={t('compile.inspector.objectLayer')}
      value={differ(one => one.hlodLayer) ? null : (own.hlodLayer ?? DEFAULT_CHOICE)}
      unnamedLabel={t('details.multipleValues')}
      options={[
        {
          value: DEFAULT_CHOICE,
          label: fallback
            ? t('compile.inspector.objectDefaultLayer', { layer: fallback })
            : t('compile.inspector.objectNoDefaultLayer'),
        },
        ...layers.map(one => ({ value: layerName(one), label: layerName(one) })),
      ]}
      hint={HINT_LEFT(
        t(
          layers.length ? 'compile.inspector.objectLayerHint' : 'compile.inspector.noHlodForObject',
        ),
      )}
      disabled={layers.length === 0}
      scId={`${id}.hlodLayer`}
      actions={<ResetButton onReset={reset} />}
      onChange={value => choose({ hlodLayer: value === DEFAULT_CHOICE ? null : value })}
    />
  )
}
