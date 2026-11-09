import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { choiceOf, chosen, namedChoices } from '@/components/selectChoice'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { sameValues } from '@/helpers/objects'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  defaultLayerOf,
  everyObjectBesides,
  holdsGrid,
  layerName,
  layersOf,
  NO_SETTINGS,
  resolvedWith,
  type Besides,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from './hlodModel'
import { missingLayer } from './HlodLayers'
import { loadingChoices, loadingOf, loadingPatch, streamingWaits } from './loadingDistances'

type FlagField = 'includeInHlod' | 'keepAsInstance' | 'farField'
type DrawEnd = 'min' | 'max'

const endOf = (settings: ObjectSettings, end: DrawEnd) =>
  settings.drawDistance ? settings.drawDistance[end] : undefined

/** A draw distance's ends written whole: one it has none of taken away, not left as it was. */
const wholeEnds = (distance: { min?: number; max?: number }) => ({
  min: distance.min ?? null,
  max: distance.max ?? null,
})

type ObjectPartitionFieldsProps = {
  /** The options the next build gets: what lists the distances (grids) to choose from. */
  effective: Options
  /** What this element sets for itself. */
  own: ObjectSettings
  /**
   * What it takes besides its own rule: the other rules naming it, then the setting for every
   * object (`everyObjectBesides`, the default); rules before its own win over it.
   */
  besides?: Besides
  /** The handle the MCP reaches the fields by. */
  id: string
  /** The field that picks its HLOD layer: a model's own layers, or a scene's layer files. */
  layer: ReactNode
  /** What its HLOD rows wait on, said first: the HLOD refused, loading by zones off, no layer. */
  hlodWaits?: string | null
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
  besides = everyObjectBesides(effective),
  id,
  layer,
  hlodWaits = null,
  refusal = null,
  differ = agreed,
  set,
}: ObjectPartitionFieldsProps) {
  const { t, i18n } = useTranslation()
  const streamWaits = streamingWaits(t, effective)
  const { over } = besides
  // Each reading as the build resolves it: what the element sets, else what it takes otherwise.
  const shown = (one: ObjectSettings) => resolvedWith(one, besides)
  const loading = (one: ObjectSettings) => loadingOf(shown(one), effective)
  const mine = shown(own)
  const choices = loadingChoices(t, effective, i18n.language)
  // Edited, the element's own rule moves first (`withRule`): what a rule before it shows instead
  // of its own is written into it then, so no field the edit leaves changes.
  const shadowed = (field: keyof ObjectSettings) =>
    over[field] !== null && own[field] !== null && !sameValues(over[field], own[field])
  const drawShadowed = shadowed('drawDistance')
  const kept: ObjectPatch = {
    ...(shadowed('includeInHlod') ? { includeInHlod: over.includeInHlod } : {}),
    ...(shadowed('keepAsInstance') ? { keepAsInstance: over.keepAsInstance } : {}),
    ...(shadowed('spatiallyLoaded') ? { spatiallyLoaded: over.spatiallyLoaded } : {}),
    // A grid the options no longer hold cannot be written: taken away, the rule naming it decides.
    ...(shadowed('runtimeGrid')
      ? {
          runtimeGrid:
            over.runtimeGrid && holdsGrid(effective, over.runtimeGrid) ? over.runtimeGrid : null,
        }
      : {}),
    ...(shadowed('farField') ? { farField: over.farField } : {}),
    ...(drawShadowed ? { drawDistance: over.drawDistance && wholeEnds(over.drawDistance) } : {}),
  }
  const write = (patch: ObjectPatch) => set({ ...kept, ...patch })
  // A switch or a choice has no drag to hold: each is an undo step of its own.
  const choose = ownGesture(write)
  const hint = (sentence: string, waits: string | null = null) =>
    HINT_LEFT(refusal ?? waits ?? sentence)

  // Offered as soon as one of the elements edited together sets it, refused or not; a greyed row
  // keeps it inert, as every greyed field does, and the element's action still takes it back.
  const resetOf = (read: (settings: ObjectSettings) => unknown, patch: ObjectPatch) =>
    (read(own) ?? null) === null && !differ(read) ? undefined : () => choose(patch)
  const flag = (field: FlagField, standing: boolean) => ({
    value: mine[field] ?? standing,
    mixed: differ(one => shown(one)[field] ?? standing),
    onReset: resetOf(one => one[field], { [field]: null }),
    onChange: (value: boolean) => choose({ [field]: value }),
  })
  const included = mine.includeInHlod ?? true
  // The compiler reads a draw distance whole: one end typed keeps the other end shown, wherever it
  // came from — where the elements edited together read it alike. Read apart, each keeps its own
  // other end, and only the end typed is sent.
  const ends = differ(one => shown(one).drawDistance) ? {} : wholeEnds(mine.drawDistance || {})
  const drawEnd = (end: DrawEnd) => ({
    value: endOf(mine, end) ?? 0,
    min: 0,
    disabled: refusal !== null,
    mixed: differ(one => endOf(shown(one), end) ?? 0),
    // Its own distance shadowed, none of it is drawn: taken away whole, what is drawn stays.
    onReset: resetOf(one => endOf(one, end), {
      drawDistance: drawShadowed ? null : { ...ends, [end]: null },
    }),
    onChange: (value: number) => write({ drawDistance: { ...ends, [end]: value } }),
    ...EDIT_GESTURE,
  })

  return (
    <>
      <SelectField<string>
        label={t('compile.loading.label')}
        value={differ(loading) ? null : loading(own)}
        unnamedLabel={t('details.multipleValues')}
        options={choices}
        hint={hint(t('compile.loading.hint'), streamWaits)}
        scId={`${id}.loading`}
        disabled={refusal !== null || streamWaits !== null}
        resettable
        onReset={resetOf(one => one.spatiallyLoaded ?? one.runtimeGrid, {
          spatiallyLoaded: null,
          runtimeGrid: null,
        })}
        // Once edited, its own rule stands first (`withRule`): what stood before it comes under it.
        onChange={value => choose(loadingPatch(value, shown(NO_SETTINGS), effective))}
      />
      {layer}
      <ToggleField
        label={t('compile.inspector.include')}
        hint={hint(t('compile.inspector.includeHint'), hlodWaits)}
        scId={`${id}.includeInHlod`}
        disabled={refusal !== null || hlodWaits !== null}
        {...flag('includeInHlod', true)}
      />
      <ToggleField
        label={t('compile.inspector.keep')}
        hint={hint(
          t('compile.inspector.keepHint'),
          hlodWaits ?? (included ? null : t('compile.inspector.includeFirst')),
        )}
        scId={`${id}.keepAsInstance`}
        disabled={refusal !== null || hlodWaits !== null || !included}
        {...flag('keepAsInstance', false)}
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
  /** The layer the build puts it in, whichever rule says so (`assignOf`); none: the default. */
  shown: string | null
  /** The layer the rules besides its own would put it in; none: the default. */
  besides: string | null
  /** What picking a layer waits on, said first: HLOD refused, loading by zones off, no layer. */
  waits: string | null
  id: string
  set: (patch: ObjectPatch) => void
}

/** A compiled model's object choosing among the model's own layers, or its default one. */
export function ModelLayerField({
  effective,
  own,
  shown,
  besides,
  waits,
  id,
  set,
}: ModelLayerFieldProps) {
  const { t } = useTranslation()
  const fallback = defaultLayerOf(effective)
  const layers = layersOf(effective).map(layerName)
  const choose = ownGesture(set)
  const reset = own.hlodLayer === null ? undefined : () => choose({ hlodLayer: null })
  // The default, picked where another rule puts the object elsewhere, is said outright; with no
  // default layer to say, it cannot take the object out of that rule's, and is greyed, said so.
  const held = besides !== null && fallback === null
  const pick = (value: string) => chosen(value) ?? (besides === null ? null : fallback)
  return (
    <SelectField<string>
      label={t('compile.inspector.objectLayer')}
      value={choiceOf(shown)}
      options={namedChoices(
        {
          label: fallback
            ? t('compile.inspector.objectDefaultLayer', { layer: fallback })
            : t('compile.inspector.objectNoDefaultLayer'),
          disabled: held,
        },
        layers,
        // The layer its rule names, gone, still reads: Reset drops it — once the HLOD reads again,
        // a greyed field's Reset being inert as every one's.
        shown,
        missingLayer(t),
      )}
      hint={HINT_LEFT(
        waits ??
          (held
            ? t('compile.inspector.objectLayerHeld', { layer: besides })
            : t('compile.inspector.objectLayerHint')),
      )}
      disabled={waits !== null}
      scId={`${id}.hlodLayer`}
      resettable
      onReset={reset}
      onChange={value => choose({ hlodLayer: pick(value) })}
    />
  )
}
