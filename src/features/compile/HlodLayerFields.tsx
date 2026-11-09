import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { EDIT_GESTURE } from '@/core/gesture'
import { fieldChoice } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import type { JsonValue } from '@/model/level'
import { readNumber } from '@shared/guards'
import {
  buildersOf,
  LAYER_ITEM,
  ownFieldWords,
  useItemFields,
  useSettingChange,
} from './compilerItems'
import { CELL_SIZE, LAYER_PLACE_FIELDS, LOADING_RANGE } from './hlodModel'
import { SurfaceNote, type Surface } from './surfaceParts'

/** The fields drawn on their own; the rest of a layer's schema is its builder's settings. */
const OWN_FIELDS = ['builder', ...LAYER_PLACE_FIELDS]

/** The builders whose stand-ins the editor says in a sentence (`builderNotes`). */
export const BUILDERS = ['instanced', 'merge', 'simplify', 'approximate', 'voxel']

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
  const { fields, settings } = useItemFields(LAYER_ITEM, OWN_FIELDS)
  const words = (field: string) => ownFieldWords(t, field, fields, LAYER_ITEM.words)
  const onSetting = useSettingChange(onField)
  const builder = typeof layer.builder === 'string' ? layer.builder : null
  const reset = (field: string) => (field in layer ? () => onField(field, null) : undefined)
  const known = builder !== null && BUILDERS.includes(builder)

  return (
    <>
      <SelectField<string>
        {...words('builder')}
        value={builder}
        options={buildersOf(fields).map(one => ({
          value: one,
          label: fieldChoice(t, 'builder', one, LAYER_ITEM.words),
        }))}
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
          {...words('spatiallyLoaded')}
          value={layer.spatiallyLoaded !== false}
          scId={`${id}.spatiallyLoaded`}
          onReset={reset('spatiallyLoaded')}
          onChange={value => onField('spatiallyLoaded', value)}
        />
        <NumberField
          {...EDIT_GESTURE}
          {...words('cellSize')}
          value={readNumber(layer, 'cellSize', CELL_SIZE)}
          min={1}
          step={1}
          scId={`${id}.cellSize`}
          onReset={reset('cellSize')}
          onChange={value => onField('cellSize', value)}
        />
        <NumberField
          {...EDIT_GESTURE}
          {...words('loadingRange')}
          value={readNumber(layer, 'loadingRange', LOADING_RANGE)}
          min={1}
          step={1}
          scId={`${id}.loadingRange`}
          onReset={reset('loadingRange')}
          onChange={value => onField('loadingRange', value)}
        />
        {settings && (
          <SchemaForm
            fields={settings}
            values={layer}
            scId={`${id}.settings.fields`}
            words={LAYER_ITEM.words}
            onChange={onSetting}
          />
        )}
      </PropertySection>
    </>
  )
}
