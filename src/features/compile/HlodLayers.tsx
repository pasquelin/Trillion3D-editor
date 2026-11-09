import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { choiceOf, chosen, namedChoices } from '@/components/selectChoice'
import { SelectField } from '@/components/SelectField'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowNote } from '@/components/WindowNote'
import { fieldLabel } from '@/features/settings/fieldWords'
import { HINT_LEFT } from '@/helpers/tooltip'
import { uniqueName } from '@/model/factory'
import type { JsonValue } from '@/model/level'
import { withField, withItemAt } from '@shared/collections'
import { LAYER_ITEM } from './compilerItems'
import { HlodLayerFields } from './HlodLayerFields'
import {
  layerWithBuilder,
  defaultLayerOf,
  ENGINE_CHAIN,
  hlodForm,
  hlodProblem,
  layerName,
  layersOf,
  type HlodLayer,
  type HlodProblem,
  type Options,
  parentChoices,
} from './hlodModel'
import { NameField } from './NameField'
import { BodyButton, RemoveButton } from './surfaceParts'

/**
 * A compiled model's own HLOD layers, kept in its compile settings: each layer's name, then its
 * recipe (`HlodLayerFields`, as a layer file's tab draws it), its parent among the model's layers.
 */

/** What the window says for each form the compiler would refuse, before any job. */
const REFUSED: Record<HlodProblem['reason'], string> = {
  mixed: 'compile.inspector.hlodRefused.mixed',
  field: 'compile.inspector.hlodRefused.field',
  levels: 'compile.inspector.hlodRefused.levels',
  default: 'compile.inspector.hlodRefused.default',
}

/** What a list says of a layer it holds but no layer is called: seen, to be kept or put right. */
export const missingLayer = (t: TFunction) => (name: string) =>
  t('compile.hlodFile.missing', { name })

/** Why the compiler would refuse the model's HLOD, in the window's words; null when it takes it. */
export function hlodRefusedWords(t: TFunction, hlod: JsonValue | undefined): string | null {
  const problem = hlodProblem(hlod)
  return problem && t(REFUSED[problem.reason], { ...problem })
}

type LayerProps = {
  onRename: (from: string, to: string) => void
  layer: HlodLayer
  at: number
  layers: readonly HlodLayer[]
  onChange: (layer: HlodLayer) => void
  onRemove: () => void
}

function LayerSection({ onRename, layer, at, layers, onChange, onRemove }: LayerProps) {
  const { t } = useTranslation()
  const name = layerName(layer)
  const id = `compile.layer.${at}`
  const parent = typeof layer.parent === 'string' ? layer.parent : null

  return (
    <PropertySection
      title={name}
      scId={id}
      // Folded, the layers read as a list of names.
      defaultOpen={false}
      actions={
        <RemoveButton
          surface="window"
          label={t('compile.inspector.removeLayer')}
          hint={t('compile.inspector.removeLayerHint')}
          onClick={onRemove}
        />
      }
    >
      <NameField
        label={t('compile.inspector.layerName')}
        value={name}
        hint={HINT_LEFT(t('compile.inspector.layerNameHint'))}
        scId={`${id}.name`}
        onCommit={to => onRename(name, to)}
      />
      <HlodLayerFields
        surface="window"
        layer={layer}
        id={id}
        parent={
          <SelectField<string>
            label={fieldLabel(t, 'parent', LAYER_ITEM.words)}
            value={choiceOf(parent)}
            options={namedChoices(
              { label: t('compile.inspector.chainTop') },
              parentChoices(layers, name, parent),
              parent,
              missingLayer(t),
            )}
            hint={HINT_LEFT(t('compile.inspector.parentHint'))}
            scId={`${id}.parent`}
            onChange={value => onChange(withField(layer, 'parent', chosen(value)))}
          />
        }
        // A builder refuses another's settings: a new type starts from its own defaults.
        onBuilder={builder => onChange(layerWithBuilder(layer, builder))}
        onField={(field, value) => onChange(withField(layer, field, value))}
      />
    </PropertySection>
  )
}

/** Where the layers are kept: a compiled model's settings. */
export type HlodEdits = {
  setLayers: (layers: readonly HlodLayer[], defaultLayer?: string | null) => void
  renameLayer: (from: string, to: string) => void
}

type HlodLayersProps = {
  /** The options the next compile gets. */
  effective: Options
  edits: HlodEdits
}

export function HlodLayers({ effective, edits }: HlodLayersProps) {
  const { t } = useTranslation()
  const form = hlodForm(effective)
  // A simple form the compiler refuses stands for no layers: its refusal is said instead.
  const refused = hlodRefusedWords(t, effective.hlod)
  const layers = layersOf(effective)
  const fallback = defaultLayerOf(effective)

  const set = edits.setLayers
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
        <BodyButton
          surface="window"
          label={t('compile.inspector.addLayer')}
          hint={t('compile.inspector.addLayerHint')}
          onClick={add}
        />
      }
    >
      {form === 'none' && (
        <>
          <WindowNote>{t('compile.inspector.noHlod')}</WindowNote>
          <div>
            <BodyButton
              surface="window"
              label={t('compile.inspector.createChain')}
              hint={t('compile.inspector.createChainHint')}
              onClick={() => set(ENGINE_CHAIN, 'hlod0')}
            />
          </div>
        </>
      )}
      {refused && <WindowFailure>{refused}</WindowFailure>}
      {form === 'simple' && !refused && (
        <WindowNote>{t('compile.inspector.simpleForm', { count: layers.length })}</WindowNote>
      )}
      {layers.length > 0 && (
        <SelectField<string>
          label={t('compile.inspector.defaultLayer')}
          value={choiceOf(fallback)}
          options={namedChoices(
            { label: t('compile.inspector.noLayer') },
            layers.map(layerName),
            fallback,
            missingLayer(t),
          )}
          hint={HINT_LEFT(t('compile.inspector.defaultLayerHint'))}
          scId="compile.layers.default"
          onChange={value => set(layers, chosen(value))}
        />
      )}
      {layers.map((layer, at) => (
        <LayerSection
          key={at}
          onRename={edits.renameLayer}
          layer={layer}
          at={at}
          layers={layers}
          onChange={next => set(withItemAt(layers, at, next))}
          onRemove={() => set(withItemAt(layers, at, null))}
        />
      ))}
    </PropertySection>
  )
}
