import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE } from '@/core/gesture'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { JsonValue } from '@/model/level'
import { CELL_SIZE, LAYER_PLACE_FIELDS, LOADING_RANGE } from './hlodModel'
import { SurfaceNote, type Surface } from './surfaceParts'

/** The fields drawn on their own; the rest of a layer's schema is its builder's settings. */
const OWN_FIELDS = ['builder', ...LAYER_PLACE_FIELDS]

/** Where the builder's settings find their words (`engineFields.labels.compilerLayer`). */
const LAYER_WORDS = fieldWords('compilerLayer')

/** The builders the editor has words for; another reads as the engine's word. */
export const BUILDERS = ['instanced', 'merge', 'simplify', 'approximate', 'voxel']

const asJson = (value: unknown): JsonValue | null => {
  const parsed = JsonValue.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** The builders the engine's schema allows, and every other setting it gives a layer. */
function useLayerSchema() {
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
  return { builders, settings }
}

type HlodLayerFieldsProps = {
  surface: Surface
  layer: Record<string, JsonValue | undefined>
  /** The handle the MCP reaches the fields by. */
  id: string
  /** The field naming the layer that builds this one again, farther. */
  parent: ReactNode
  /** A new builder: the layer starts again from that builder's defaults. */
  onBuilder: (builder: string) => void
  /** One setting changed; null takes it back to the engine's default. */
  onField: (field: string, value: JsonValue | null) => void
}

/**
 * One HLOD layer's recipe, a model's own layer or a layer file's: what its stand-ins are made as,
 * said in words, the layer that builds them again farther, and the rest folded under « Avancé » —
 * where it stands and every setting the engine's schema gives its builder.
 */
export function HlodLayerFields({
  surface,
  layer,
  id,
  parent,
  onBuilder,
  onField,
}: HlodLayerFieldsProps) {
  const { t } = useTranslation()
  const { builders, settings } = useLayerSchema()
  const builder = typeof layer.builder === 'string' ? layer.builder : null
  const number = (field: string) => {
    const value = layer[field]
    return typeof value === 'number' ? value : null
  }
  const reset = (field: string) => (field in layer ? () => onField(field, null) : undefined)
  const known = builder !== null && BUILDERS.includes(builder)

  return (
    <>
      <SelectField<string>
        label={t('compile.inspector.builder')}
        value={builder}
        options={builders.map(one => ({
          value: one,
          label: BUILDERS.includes(one) ? t(`compile.inspector.builders.${one}`) : one,
        }))}
        hint={HINT_LEFT(t('compile.inspector.builderHint'))}
        scId={`${id}.builder`}
        onChange={onBuilder}
      />
      {known && (
        <SurfaceNote surface={surface}>
          {t(`compile.inspector.builderNotes.${builder}`)}
        </SurfaceNote>
      )}
      {parent}
      <PropertySection
        title={t('compile.inspector.advanced')}
        description={t('compile.inspector.layerAdvancedNote')}
        scId={`${id}.settings`}
        defaultOpen={false}
      >
        <ToggleField
          label={t('compile.inspector.layerLoaded')}
          value={layer.spatiallyLoaded !== false}
          hint={HINT_LEFT(t('compile.inspector.layerLoadedHint'))}
          scId={`${id}.spatiallyLoaded`}
          onReset={reset('spatiallyLoaded')}
          onChange={value => onField('spatiallyLoaded', value)}
        />
        <NumberField
          {...EDIT_GESTURE}
          label={t('compile.inspector.cellSize')}
          value={number('cellSize') ?? CELL_SIZE}
          min={1}
          step={1}
          hint={HINT_LEFT(t('compile.inspector.cellSizeHint'))}
          scId={`${id}.cellSize`}
          onReset={reset('cellSize')}
          onChange={value => onField('cellSize', value)}
        />
        <NumberField
          {...EDIT_GESTURE}
          label={t('compile.inspector.loadingRange')}
          value={number('loadingRange') ?? LOADING_RANGE}
          min={1}
          step={1}
          hint={HINT_LEFT(t('compile.inspector.loadingRangeHint'))}
          scId={`${id}.loadingRange`}
          onReset={reset('loadingRange')}
          onChange={value => onField('loadingRange', value)}
        />
        {settings && (
          <SchemaForm
            fields={settings}
            values={layer}
            scId={`${id}.settings.fields`}
            words={LAYER_WORDS}
            onChange={(field, value) => onField(field, asJson(value))}
          />
        )}
      </PropertySection>
    </>
  )
}
