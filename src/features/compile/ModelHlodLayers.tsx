import { mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowIconButton } from '@/components/WindowIconButton'
import { WindowNote } from '@/components/WindowNote'
import type { FieldSchema } from '@/engine/engineSchema'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_BOTTOM, HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { uniqueName } from '@/model/factory'
import { JsonValue } from '@/model/level'
import {
  CELL_SIZE,
  LOADING_RANGE,
  defaultLayerOf,
  expertHlod,
  hlodForm,
  hlodProblem,
  layerName,
  layersOf,
  type HlodLayer,
  type HlodProblem,
  type Options,
} from './hlodModel'
import { NameField } from './NameField'

/**
 * A model's HLOD layers, kept with the model: each layer's type (its builder), its parent, whether
 * it streams, its grid, and every other setting the engine's schema gives its builder. Each edit
 * is `compile.setHlodLayers` or `compile.renameHlodLayer`.
 */

/** The fields drawn on their own; the rest of a layer's schema is its builder's settings. */
const OWN_FIELDS = ['name', 'builder', 'parent', 'spatiallyLoaded', 'cellSize', 'loadingRange']

/** The window's names for the usual builders; another reads as the engine's word. */
const BUILDER_WORDS: Record<string, string> = {
  instanced: 'compile.inspector.builders.instanced',
  merge: 'compile.inspector.builders.merge',
  simplify: 'compile.inspector.builders.simplify',
  approximate: 'compile.inspector.builders.approximate',
  voxel: 'compile.inspector.builders.voxel',
}

/** What the window says for each form the compiler would refuse, before any job. */
const REFUSED: Record<HlodProblem['reason'], string> = {
  mixed: 'compile.inspector.hlodRefused.mixed',
  field: 'compile.inspector.hlodRefused.field',
  levels: 'compile.inspector.hlodRefused.levels',
  default: 'compile.inspector.hlodRefused.default',
}

/** The value of a list's « none » entry: a layer's name is trimmed, so none starts with a space. */
const NONE = ' '

const asJson = (value: unknown): JsonValue | null => {
  const parsed = JsonValue.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** `layer` with `field` set, or taken out with null (its default). */
function withSetting(layer: HlodLayer, field: string, value: JsonValue | null): HlodLayer {
  const next = { ...layer }
  if (value === null) delete next[field]
  else next[field] = value
  return next
}

type LayerProps = {
  model: string
  layer: HlodLayer
  at: number
  layers: readonly HlodLayer[]
  builders: readonly string[]
  settings: Record<string, FieldSchema> | null
  onChange: (layer: HlodLayer) => void
  onRemove: () => void
}

function LayerSection({
  model,
  layer,
  at,
  layers,
  builders,
  settings,
  onChange,
  onRemove,
}: LayerProps) {
  const { t } = useTranslation()
  const name = layerName(layer)
  const id = `compile.layer.${at}`
  const put = (field: string, value: JsonValue | null) => onChange(withSetting(layer, field, value))
  const number = (field: string) => (typeof layer[field] === 'number' ? layer[field] : null)
  const reset = (field: string) => (field in layer ? () => put(field, null) : undefined)
  const parent = typeof layer.parent === 'string' ? layer.parent : NONE

  return (
    <PropertySection
      title={name}
      scId={id}
      // Folded, the layers read as a list of names.
      defaultOpen={false}
      actions={
        <WindowIconButton
          path={mdiTrashCanOutline}
          label={t('compile.inspector.removeLayer')}
          tooltip={HINT_LEFT(t('compile.inspector.removeLayerHint'))}
          onClick={onRemove}
        />
      }
    >
      <NameField
        label={t('compile.inspector.layerName')}
        value={name}
        hint={HINT_LEFT(t('compile.inspector.layerNameHint'))}
        scId={`${id}.name`}
        onCommit={to => act('compile.renameHlodLayer', { model, from: name, to })}
      />
      <SelectField<string>
        label={t('compile.inspector.builder')}
        value={typeof layer.builder === 'string' ? layer.builder : null}
        options={builders.map(builder => ({
          value: builder,
          label: builder in BUILDER_WORDS ? t(BUILDER_WORDS[builder]) : builder,
        }))}
        hint={HINT_LEFT(t('compile.inspector.builderHint'))}
        scId={`${id}.builder`}
        // A builder refuses another's settings: a new type starts from its own defaults.
        onChange={builder =>
          onChange({
            ...Object.fromEntries(
              Object.entries(layer).filter(([field]) => OWN_FIELDS.includes(field)),
            ),
            builder,
          })
        }
      />
      <SelectField<string>
        label={t('compile.inspector.parent')}
        value={parent}
        options={[
          { value: NONE, label: t('compile.inspector.chainTop') },
          ...layers
            .map(layerName)
            .filter(other => other !== name)
            .map(other => ({ value: other, label: other })),
        ]}
        hint={HINT_LEFT(t('compile.inspector.parentHint'))}
        scId={`${id}.parent`}
        onChange={value => put('parent', value === NONE ? null : value)}
      />
      <ToggleField
        label={t('compile.inspector.layerLoaded')}
        value={layer.spatiallyLoaded !== false}
        hint={HINT_LEFT(t('compile.inspector.layerLoadedHint'))}
        scId={`${id}.spatiallyLoaded`}
        onReset={reset('spatiallyLoaded')}
        onChange={value => put('spatiallyLoaded', value)}
      />
      <NumberField
        label={t('compile.inspector.cellSize')}
        value={number('cellSize') ?? CELL_SIZE}
        min={1}
        step={1}
        hint={HINT_LEFT(t('compile.inspector.cellSizeHint'))}
        scId={`${id}.cellSize`}
        onReset={reset('cellSize')}
        onChange={value => put('cellSize', value)}
      />
      <NumberField
        label={t('compile.inspector.loadingRange')}
        value={number('loadingRange') ?? LOADING_RANGE}
        min={1}
        step={1}
        hint={HINT_LEFT(t('compile.inspector.loadingRangeHint'))}
        scId={`${id}.loadingRange`}
        onReset={reset('loadingRange')}
        onChange={value => put('loadingRange', value)}
      />
      {settings && (
        <PropertySection
          title={t('compile.inspector.builderSettings')}
          description={t('compile.inspector.builderSettingsNote')}
          scId={`${id}.settings`}
          defaultOpen={false}
        >
          <SchemaForm
            fields={settings}
            values={layer}
            scId={`${id}.settings`}
            onChange={(field, value) => put(field, asJson(value))}
          />
        </PropertySection>
      )}
    </PropertySection>
  )
}

type ModelHlodLayersProps = {
  model: string
  /** The options the model's next compile gets. */
  effective: Options
}

export function ModelHlodLayers({ model, effective }: ModelHlodLayersProps) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const item = schema?.compiler.properties.hlod?.properties?.layers?.items
  const builders = (item?.properties?.builder?.enum ?? []).filter(
    value => typeof value === 'string',
  )
  const settings = item?.properties
    ? Object.fromEntries(
        Object.entries(item.properties).filter(([field]) => !OWN_FIELDS.includes(field)),
      )
    : null
  const form = hlodForm(effective)
  // A simple form the compiler refuses stands for no layers: its refusal is said instead.
  const problem = hlodProblem(effective.hlod)
  const layers = layersOf(effective)
  const fallback = defaultLayerOf(effective)

  const set = (next: readonly HlodLayer[], defaultLayer?: string | null) =>
    act('compile.setHlodLayers', {
      model,
      layers: next,
      ...(defaultLayer === undefined ? {} : { default: defaultLayer }),
    })
  const add = () => {
    // A layer name no layer has yet: `hlod<n>`, from the count up.
    const name = uniqueName('hlod', layers.map(layerName), {
      separator: '',
      from: layers.length,
      bare: false,
    })
    // The first layer, the default one, is the objects themselves: instanced.
    if (!layers.length) return set([{ name, builder: 'instanced' }], name)
    set([...layers, { name, builder: 'merge' }])
  }

  return (
    <PropertySection
      title={t('compile.inspector.layers')}
      description={t('compile.inspector.layersNote')}
      scId="compile.layers"
      plate
      actions={
        <WindowButton
          variant="secondary"
          size="row"
          {...HINT_BOTTOM(t('compile.inspector.addLayerHint'))}
          onClick={add}
        >
          {t('compile.inspector.addLayer')}
        </WindowButton>
      }
    >
      {form === 'none' && (
        <>
          <WindowNote>{t('compile.inspector.noHlod')}</WindowNote>
          <div>
            <WindowButton
              variant="secondary"
              size="row"
              {...HINT_BOTTOM(t('compile.inspector.createChainHint'))}
              onClick={() => set(layersOf({ hlod: expertHlod({}) ?? null }), 'hlod0')}
            >
              {t('compile.inspector.createChain')}
            </WindowButton>
          </div>
        </>
      )}
      {problem && <WindowFailure>{t(REFUSED[problem.reason], { ...problem })}</WindowFailure>}
      {form === 'simple' && !problem && (
        <WindowNote>{t('compile.inspector.simpleForm', { count: layers.length })}</WindowNote>
      )}
      {layers.length > 0 && (
        <SelectField<string>
          label={t('compile.inspector.defaultLayer')}
          value={fallback ?? NONE}
          options={[
            { value: NONE, label: t('compile.inspector.noLayer') },
            ...layers.map(layer => ({ value: layerName(layer), label: layerName(layer) })),
          ]}
          hint={HINT_LEFT(t('compile.inspector.defaultLayerHint'))}
          scId="compile.layers.default"
          onChange={value => set(layers, value === NONE ? null : value)}
        />
      )}
      {layers.map((layer, at) => (
        <LayerSection
          key={at}
          model={model}
          layer={layer}
          at={at}
          layers={layers}
          builders={builders}
          settings={settings}
          onChange={next => set(layers.map((one, index) => (index === at ? next : one)))}
          onRemove={() => set(layers.filter((_, index) => index !== at))}
        />
      ))}
    </PropertySection>
  )
}
