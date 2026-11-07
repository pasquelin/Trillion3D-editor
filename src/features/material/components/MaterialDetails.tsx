import { mdiTextureBox } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { DescriptorSection } from '@/components/DescriptorSection'
import { EmptyState } from '@/components/EmptyState'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { useMaterialNodeTable } from '@/engine/materialNodes'
import {
  materialValue,
  materialWaitsOn,
  physicalFields,
  placementFields,
} from '@/features/details/propertyFields'
import { TexturesSection } from '@/features/details/TexturesSection'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useToken } from '@/hooks/useToken'
import type { TextureSlot } from '@/model/level'
import type { FieldValue } from '@shared/domain/propertySpec'
import {
  BLEND_MODES,
  BLENDABLE_LOCATIONS,
  GRAPH_SHADING_MODELS,
  MASK_CLIP_DEFAULT,
  MATERIAL_DOMAINS,
  type GraphComment,
  type MaterialFile,
  type MaterialFunctionFile,
  type MaterialInstanceFile,
  type MaterialProperties,
} from '@/model/materialAsset'
import { tipOf } from '@/components/fieldDisabled'
import { shownGraph } from '@/model/materialDrawn'
import { functionPins } from '@/model/materialFunctions'
import { parametersOf, withOverrides, type MaterialParameter } from '@/model/materialParameters'
import type { GraphFault } from '@/runtime/materialGraph'
import { kindOf, kindReads, slotsOf } from '@/runtime/materialParams'
import { materialDocuments } from '../materialDocuments'
import { faultAt, useMaterialReadouts } from '../materialReadout'
import { blendsOwnWay, surfaceFields } from '../materialSurfaceFields'
import { graphViewOf, useMaterialViews } from '../materialView'
import { useDrawnMaterial } from '../useDrawnMaterial'
import { WEARABLE } from '../useMaterialTypes'
import { MaterialFileField } from './MaterialFileField'
import { MaterialNodeDetails } from './MaterialNodeDetails'
import { MaterialParameterField } from './MaterialParameterField'

/**
 * Details while a material's tab is in front — the material editor's Details: the material's
 * properties, the base attributes it draws with where its graph does not say, its parameters, and
 * the node picked on the canvas; for an instance, its parent, the parameters it overrides and its
 * property overrides.
 */
export function MaterialDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const asset = materialDocuments.useEntries(state => state.entries[path]?.value)
  if (!asset) return <EmptyState icon={mdiTextureBox} message={t('material.loading')} />
  if (asset.type === 'function') return <FunctionDetails path={path} fn={asset} />
  return asset.type === 'material' ? (
    <MaterialFileDetails path={path} file={asset} />
  ) : (
    <InstanceDetails path={path} instance={asset} />
  )
}

/** The comment box picked on the canvas: its title and its tint. */
function CommentDetails({ path, comment }: { path: string; comment: GraphComment }) {
  const { t } = useTranslation()
  // A box's tint until one is picked: the accent the canvas draws it in, the user's own.
  const accent = useToken('--color-accent')
  const set = (change: Record<string, string>) =>
    act('material.setComment', { path, id: comment.id, ...change }, 'ui')
  return (
    <PropertySection title={t('material.sections.comment')} scId="material.comment">
      <TextField
        label={t('material.commentLabel')}
        hint={HINT_LEFT(t('material.commentLabelHint'))}
        scId="material.commentText"
        value={comment.text}
        onChange={text => set({ text })}
        {...EDIT_GESTURE}
      />
      <ColorField
        label={t('material.commentColor')}
        hint={HINT_LEFT(t('material.commentColorHint'))}
        scId="material.commentColor"
        value={comment.color ?? accent}
        onChange={color => set({ color })}
        {...EDIT_GESTURE}
      />
    </PropertySection>
  )
}

const NO_FAULTS: readonly GraphFault[] = []

/**
 * What is picked on the canvas of `file`'s graph: a comment box or a node, found on the graph the
 * canvas draws — a material without one is drawn as its starter graph, whose nodes the graph
 * actions find too. Reads the pick and not the pan or zoom, which move at every step, and the
 * faults the editor found compiling it once (`materialReadout.ts`).
 */
function PickedOnGraph({
  path,
  file,
}: {
  path: string
  file: MaterialFile | MaterialFunctionFile
}) {
  const table = useMaterialNodeTable()
  const picked = useMaterialViews(state => graphViewOf(state, path).selected[0])
  const faults = useMaterialReadouts(state => state[path]?.faults ?? NO_FAULTS)
  if (!table) return null
  const { graph } = shownGraph(file, table)
  const node = graph.nodes.find(one => one.id === picked)
  const comment = graph.comments?.find(one => one.id === picked)
  return (
    <>
      {comment && <CommentDetails path={path} comment={comment} />}
      {node && (
        <MaterialNodeDetails
          key={node.id}
          path={path}
          node={node}
          table={table}
          fault={faultAt(faults, node.id)}
        />
      )}
    </>
  )
}

/**
 * A material function's Details: what the function computes, its pins as a call shows
 * them, and the node picked on its canvas.
 */
function FunctionDetails({ path, fn }: { path: string; fn: MaterialFunctionFile }) {
  const { t } = useTranslation()
  const pins = functionPins(fn)
  return (
    <div className="flex flex-col">
      <PropertySection
        title={t('material.sections.function')}
        description={t('material.functionDescription')}
        scId="material.function"
      >
        <TextField
          label={t('material.functionWhat')}
          hint={HINT_LEFT(t('material.functionWhatHint'))}
          scId="material.functionWhat"
          value={fn.description}
          onChange={description => act('material.describeFunction', { path, description }, 'ui')}
          {...EDIT_GESTURE}
        />
        <p className="text-muted m-0 text-xs">
          {t('material.functionPins', {
            inputs: pins.inputs.join(', ') || '—',
            outputs: pins.outputs.join(', ') || '—',
          })}
        </p>
      </PropertySection>
      <PickedOnGraph path={path} file={fn} />
    </div>
  )
}

/** A base attribute's or a graph parameter's words: its field's label, or its own name. */
function parameterWords(t: (key: string) => string, parameter: MaterialParameter, graph: boolean) {
  return graph
    ? { label: parameter.name, hint: t(`material.parameterHints.${parameter.type}`) }
    : {
        label: t(`inspector.fields.${parameter.name}`),
        hint: t(`inspector.fieldHints.${parameter.name}`),
      }
}

function PropertiesSection({
  path,
  properties,
  domain,
  inherited,
  drawn,
  graph,
  blends,
}: {
  path: string
  properties: Partial<MaterialProperties>
  /** A material's own domain; an instance draws in its parent's and shows none. */
  domain?: MaterialFile['domain']
  /** An instance's parent properties: what a reset gives back. */
  inherited?: MaterialProperties
  /**
   * The domain it draws in: a surface blends and has faces, a post-process material joins the image
   * somewhere, a light function and a volume are their outputs alone.
   */
  drawn: MaterialFile['domain']
  /** Whether it has a graph: only a graph's shading model can be its own output's. */
  graph: boolean
  /** Whether its blend mode counts: a shadow catcher is always blended. */
  blends: boolean
}) {
  const { t } = useTranslation()
  const shown = { ...inherited, ...properties }
  const set = (patch: Record<string, unknown>) =>
    act('material.setProperties', { path, ...patch }, 'ui')
  const reset = (key: keyof MaterialProperties) =>
    inherited && properties[key] !== undefined ? () => set({ [key]: null }) : undefined
  return (
    <PropertySection title={t('material.sections.material')} scId="material.properties">
      {domain && (
        <SelectField
          label={t('material.domain')}
          hint={HINT_LEFT(t('material.domainHint'))}
          scId="material.domain"
          value={domain}
          options={MATERIAL_DOMAINS.map(one => ({
            value: one,
            label: t(`material.domains.${one}`),
          }))}
          onChange={next => set({ domain: next })}
        />
      )}
      {drawn === 'surface' && graph && (
        <SelectField
          label={t('material.shadingModel')}
          hint={HINT_LEFT(t('material.shadingModelHint'))}
          scId="material.shadingModel"
          value={shown.shadingModel ?? 'defaultLit'}
          options={GRAPH_SHADING_MODELS.map(model => ({
            value: model,
            label: t(`material.shadingModels.${model}`),
          }))}
          onChange={shadingModel => set({ shadingModel })}
          actions={
            reset('shadingModel') && (
              <ResetLink onReset={reset('shadingModel')} label={t('material.backToParent')} />
            )
          }
        />
      )}
      {drawn === 'postProcess' && (
        <>
          <SelectField
            label={t('material.blendableLocation')}
            hint={HINT_LEFT(t('material.blendableLocationHint'))}
            scId="material.blendableLocation"
            value={shown.blendableLocation ?? 'sceneColorAfterTonemapping'}
            options={BLENDABLE_LOCATIONS.map(location => ({
              value: location,
              label: t(`material.blendableLocations.${location}`),
            }))}
            onChange={blendableLocation => set({ blendableLocation })}
            actions={
              reset('blendableLocation') && (
                <ResetLink
                  onReset={reset('blendableLocation')}
                  label={t('material.backToParent')}
                />
              )
            }
          />
          <NumberField
            label={t('material.blendablePriority')}
            hint={HINT_LEFT(t('material.blendablePriorityHint'))}
            scId="material.blendablePriority"
            value={shown.blendablePriority ?? 0}
            step={1}
            onChange={blendablePriority =>
              set({ blendablePriority: Math.round(blendablePriority) })
            }
            onReset={reset('blendablePriority')}
            {...EDIT_GESTURE}
          />
          <ToggleField
            label={t('material.blendableOutputAlpha')}
            hint={HINT_LEFT(t('material.blendableOutputAlphaHint'))}
            scId="material.blendableOutputAlpha"
            value={shown.blendableOutputAlpha ?? false}
            onChange={blendableOutputAlpha => set({ blendableOutputAlpha })}
            onReset={reset('blendableOutputAlpha')}
          />
        </>
      )}
      {drawn === 'surface' && (
        <>
          {blends && (
            <SelectField
              label={t('material.blendMode')}
              hint={HINT_LEFT(t('material.blendModeHint'))}
              scId="material.blendMode"
              value={shown.blendMode ?? 'opaque'}
              options={BLEND_MODES.map(mode => ({
                value: mode,
                label: t(`material.blendModes.${mode}`),
              }))}
              onChange={blendMode => set({ blendMode })}
              actions={
                reset('blendMode') && (
                  <ResetLink onReset={reset('blendMode')} label={t('material.backToParent')} />
                )
              }
            />
          )}
          <ToggleField
            label={t('material.twoSided')}
            hint={HINT_LEFT(t('material.twoSidedHint'))}
            scId="material.twoSided"
            value={shown.twoSided ?? false}
            onChange={twoSided => set({ twoSided })}
            onReset={reset('twoSided')}
          />
          {blends && (
            <SliderField
              label={t('material.opacityMaskClipValue')}
              hint={tipOf(
                t('material.opacityMaskClipValueHint'),
                shown.blendMode === 'masked' ? undefined : t('details.needs.say.maskedBlend'),
              )}
              disabled={shown.blendMode !== 'masked'}
              scId="material.opacityMaskClipValue"
              value={shown.opacityMaskClipValue ?? MASK_CLIP_DEFAULT}
              min={0}
              max={1}
              step={0.01}
              onChange={opacityMaskClipValue => set({ opacityMaskClipValue })}
              // An instance gives it back to its parent; a material, to what a new one holds.
              onReset={
                inherited
                  ? reset('opacityMaskClipValue')
                  : shown.opacityMaskClipValue === MASK_CLIP_DEFAULT
                    ? undefined
                    : () => set({ opacityMaskClipValue: MASK_CLIP_DEFAULT })
              }
              {...EDIT_GESTURE}
            />
          )}
        </>
      )}
    </PropertySection>
  )
}

/** A reset that is a word, where a select row has no reset of its own. */
function ResetLink({ onReset, label }: { onReset?: () => void; label: string }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      className="text-accent text-tiny shrink-0 px-1"
      onClick={onReset}
      {...HINT_LEFT(t('material.backToParentHint'))}
    >
      {label}
    </button>
  )
}

/** A light function reads one image: what it lets through. */
const LIGHT_FUNCTION_SLOTS: TextureSlot[] = ['emissiveMap']

function MaterialFileDetails({ path, file }: { path: string; file: MaterialFile }) {
  const { t } = useTranslation()
  const setSurface = (name: string, value: FieldValue | null) =>
    act(
      'material.setSurface',
      { path, patch: { [name]: value === null ? null : (materialValue(name, value) ?? null) } },
      'ui',
    )
  const kind = kindOf(file.surface)
  const read =
    file.graph || file.domain === 'postProcess' || file.domain === 'volume'
      ? []
      : file.domain === 'lightFunction'
        ? LIGHT_FUNCTION_SLOTS
        : slotsOf(kind)
  const fields = surfaceFields(file)
  const parameters = file.graph ? parametersOf(file) : []
  return (
    <div className="flex flex-col">
      <PropertiesSection
        path={path}
        properties={file.properties}
        domain={file.domain}
        drawn={file.domain}
        graph={Boolean(file.graph)}
        blends={blendsOwnWay(file)}
      />
      {fields.length > 0 && (
        <DescriptorSection
          title={t('material.sections.surface')}
          scId="material.surface"
          fields={fields}
          onChange={setSurface}
        />
      )}
      {!file.graph && file.domain === 'surface' && kindReads(kind).physical && (
        <DescriptorSection
          title={t('details.materialPhysical')}
          scId="material.physical"
          fields={physicalFields(file.surface)}
          onChange={setSurface}
        />
      )}
      <TexturesSection
        scope="material.surface"
        slots={read}
        value={slot => file.surface[slot] ?? null}
        onChange={setSurface}
        // A light function's emission is white until it says otherwise (`materialFiles.ts`).
        waits={file.domain === 'surface' ? slot => materialWaitsOn(file.surface, slot) : undefined}
      />
      {/* Where its maps go, as on a mesh: what a graph or another domain reads is its own. */}
      {!file.graph && file.domain === 'surface' && read.length > 0 && (
        <DescriptorSection
          title={t('inspector.placement')}
          scId="material.surface.placement"
          fields={placementFields(file.surface)}
          onChange={setSurface}
        />
      )}
      {file.graph && (
        <PropertySection
          title={t('material.sections.parameters')}
          description={t('material.parametersDescription')}
          scId="material.parameters"
        >
          {parameters.length === 0 && (
            <p className="text-muted m-0 text-xs">{t('material.noParameters')}</p>
          )}
          {parameters.map(parameter => (
            <MaterialParameterField
              key={parameter.name}
              parameter={parameter}
              {...parameterWords(t, parameter, true)}
              onChange={value =>
                act('material.setParameter', { path, name: parameter.name, value }, 'ui')
              }
            />
          ))}
        </PropertySection>
      )}
      <PickedOnGraph path={path} file={file} />
    </div>
  )
}

function InstanceDetails({ path, instance }: { path: string; instance: MaterialInstanceFile }) {
  const { t } = useTranslation()
  // The parent it draws over, read as it draws: its own parents included.
  const parent = useDrawnMaterial(instance.parent || null)
  const drawn = parent.file ? withOverrides(parent.file, instance.overrides) : null
  const parameters = drawn ? parametersOf(drawn) : []
  const graph = Boolean(parent.file?.graph)
  const set = (name: string, value: unknown) =>
    act('material.setParameter', { path, name, value }, 'ui')
  return (
    <div className="flex flex-col">
      <PropertySection title={t('material.sections.parent')} scId="material.parent">
        <MaterialFileField
          label={t('material.parent')}
          hint={t('material.parentHint')}
          value={instance.parent || null}
          takes={WEARABLE}
          without={path}
          scId="material.parentFile"
          onChange={parentPath =>
            parentPath && act('material.setParent', { path, parent: parentPath }, 'ui')
          }
        />
        {parent.problem && <p className="text-error m-0 text-xs">{parent.problem}</p>}
      </PropertySection>
      {parent.file && (
        <PropertiesSection
          path={path}
          properties={instance.properties}
          inherited={parent.file.properties}
          drawn={parent.file.domain}
          graph={Boolean(parent.file.graph)}
          blends={blendsOwnWay(parent.file)}
        />
      )}
      {parent.file && (
        <PropertySection
          title={t('material.sections.parameters')}
          description={t('material.overridesDescription')}
          scId="material.overrides"
        >
          {parameters.length === 0 && (
            <p className="text-muted m-0 text-xs">{t('material.noParameters')}</p>
          )}
          {parameters.map(parameter => {
            const overridden = parameter.name in instance.overrides
            return (
              <MaterialParameterField
                key={parameter.name}
                parameter={parameter}
                {...parameterWords(t, parameter, graph)}
                onChange={value =>
                  // An image let go gives the parent's back: an empty override is no override.
                  set(parameter.name, parameter.type === 'texture' && value === '' ? null : value)
                }
                onReset={overridden ? () => set(parameter.name, null) : undefined}
              />
            )
          })}
        </PropertySection>
      )}
    </div>
  )
}
