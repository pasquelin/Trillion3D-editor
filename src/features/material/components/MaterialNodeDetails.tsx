import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { rowState } from '@/components/fieldDisabled'
import { needSentence } from '@/features/details/fieldNeeds'
import { ChoiceRow } from '@/features/details/fields'
import { PictureField } from '@/features/details/PictureField'
import {
  FUNCTION_CALL,
  FUNCTION_INPUT,
  FUNCTION_OUTPUT,
  type GraphNodeDoc,
  type NodeProp,
  VECTOR_WIDTHS,
} from '@/model/materialAsset'
import { specOf, type MaterialNodeTable } from '@/model/materialNodeTable'
import { colourVector, vectorValue, widthOf } from '@/model/materialParameters'
import { TEXTURE_NODES } from '@/runtime/materialGraph'
import {
  choiceWord,
  nodePropChoices,
  nodePropMeans,
  nodePropTrack,
  nodePropWaitsOn,
} from '../materialNodeProps'
import { CALLABLE } from '../useMaterialTypes'
import { MaterialFileField } from './MaterialFileField'
import { colourFromLinearRgb } from '@shared/domain/color'

/** The words a property may take, from the engine's own lists where it has one. */
function choicesOf(
  table: MaterialNodeTable,
  node: GraphNodeDoc,
  prop: string,
): readonly string[] | null {
  if (prop === 'noiseFunction')
    return node.kind === 'vectorNoise' ? table.vectorNoiseFunctions : table.noiseFunctions
  if (prop === 'id') return table.sceneTextures
  return nodePropChoices(node, prop)
}

/** Properties counted, not measured. */
const WHOLE = new Set([
  'index',
  'levels',
  'quality',
  'repeatSize',
  'tileSize',
  'constCoordinate',
  'attributes',
])

const CHANNELS = ['r', 'g', 'b', 'a']

/** How a texture node reads its image, sRGB (the default) first. */
const COLOR_SPACES: readonly NonNullable<GraphNodeDoc['colorSpace']>[] = ['srgb', 'linear']

/** A function's own pins are named, but no parameter: they have no group. */
const FUNCTION_PINS = new Set([FUNCTION_INPUT, FUNCTION_OUTPUT])

type MaterialNodeDetailsProps = {
  path: string
  node: GraphNodeDoc
  table: MaterialNodeTable
  /** What the engine refused at this node, if anything. */
  fault: string | null
}

/**
 * The node picked on the canvas, in Details: each property its kind
 * holds (from the engine's table), the image of a texture node and how it is read, a parameter's
 * group. Every change is `material.setNode`.
 */
export function MaterialNodeDetails({ path, node, table, fault }: MaterialNodeDetailsProps) {
  const { t } = useTranslation()
  const spec = specOf(table, node.kind)
  const setProps = (props: Record<string, NodeProp>) =>
    act('material.setNode', { path, id: node.id, props }, 'ui')
  const scId = (prop: string) => `material.node.${prop}`
  const label = (prop: string) => t(`material.props.${prop}`)
  const pin = FUNCTION_PINS.has(node.kind)
  /** A property's explanation; a few say what they are on one kind of node alone. */
  const hintKey = (prop: string) => {
    if (pin && prop === 'name') return 'material.propHints.pinName'
    if (pin && prop === 'value') return 'material.propHints.pinValue'
    // A vector noise's functions are its own two, not a noise's lattice.
    if (node.kind === 'vectorNoise' && prop === 'noiseFunction')
      return 'material.propHints.vectorNoiseFunction'
    return `material.propHints.${prop}`
  }
  /** A property's tooltip and grey: what it waits on first, if anything, then what it does. */
  const state = (prop: string) => {
    const waits = nodePropWaitsOn(node, prop)
    return rowState(t(hintKey(prop)), waits && needSentence(t, waits, null))
  }
  // The tooltip alone, for the rows drawn ungreyed: width, colour, channels, group.
  const hint = (prop: string) => state(prop).hint

  const field = (prop: string, value: NodeProp) => {
    // Whatever its stored value holds (a lone number in an old file), a vector parameter is a
    // vector, at its declared width.
    if (node.kind === 'vectorParameter' && prop === 'value')
      return vectorField(prop, vectorValue(value, widthOf(node)))
    const choices = choicesOf(table, node, prop)
    if (choices && typeof value === 'string')
      return (
        <SelectField
          key={prop}
          label={label(prop)}
          {...state(prop)}
          scId={scId(prop)}
          value={value}
          options={choices.map(choice => ({
            value: choice,
            label: choiceWord(t, prop, choice),
          }))}
          onChange={next => setProps({ [prop]: next })}
        />
      )
    if (typeof value === 'boolean')
      return (
        <ToggleField
          key={prop}
          label={label(prop)}
          {...state(prop)}
          scId={scId(prop)}
          value={value}
          onChange={next => setProps({ [prop]: next })}
        />
      )
    if (typeof value === 'string')
      return (
        <TextField
          key={prop}
          label={label(prop)}
          {...state(prop)}
          scId={scId(prop)}
          value={value}
          onChange={next => setProps({ [prop]: next })}
          {...EDIT_GESTURE}
        />
      )
    const track = nodePropTrack(prop)
    if (typeof value === 'number' && track)
      return (
        <SliderField
          key={prop}
          label={label(prop)}
          {...state(prop)}
          scId={scId(prop)}
          value={value}
          min={track.min}
          max={track.max}
          step={track.step}
          onChange={next => setProps({ [prop]: next })}
          {...EDIT_GESTURE}
        />
      )
    if (typeof value === 'number')
      return (
        <NumberField
          key={prop}
          label={label(prop)}
          {...state(prop)}
          scId={scId(prop)}
          value={value}
          step={WHOLE.has(prop) ? 1 : 0.01}
          onChange={next => setProps({ [prop]: next })}
          {...EDIT_GESTURE}
        />
      )
    return vectorField(prop, value)
  }

  /** A list of numbers: a vector parameter's colour, a constant's one to four values. */
  const vectorField = (prop: string, value: readonly number[]) => {
    const parameter = node.kind === 'vectorParameter' && prop === 'value'
    const resizable = parameter || node.kind === 'constant' || node.kind === FUNCTION_INPUT
    /** A parameter's width reaches every vector parameter of its name (`setNode`); a constant or
     *  a function input is cut, or padded with zeros: an alpha of one (`fitVector`) would be a
     *  value of its own there. */
    const widthSelect = () => (
      <SelectField
        label={t('material.props.width')}
        hint={hint('width')}
        scId={scId('width')}
        value={String(value.length)}
        options={(parameter ? VECTOR_WIDTHS : [1, ...VECTOR_WIDTHS]).map(one => ({
          value: String(one),
          label: String(one),
        }))}
        onChange={next =>
          parameter
            ? act('material.setNode', { path, id: node.id, width: Number(next) }, 'ui')
            : setProps({ [prop]: Array.from({ length: Number(next) }, (_, at) => value[at] ?? 0) })
        }
      />
    )
    return (
      <div key={prop} className="flex flex-col">
        {resizable && widthSelect()}
        {parameter && value.length > 2 ? (
          // Written at that width: a colour of a vec3 has no alpha; a vec2 is no colour.
          <ColorField
            label={label('color')}
            hint={hint('color')}
            scId={scId(prop)}
            value={colourFromLinearRgb(value)}
            onChange={colour => setProps({ [prop]: colourVector(colour, value) })}
            {...EDIT_GESTURE}
          />
        ) : (
          value.map((component, at) => (
            <NumberField
              key={at}
              label={`${label(prop)} ${CHANNELS[at]?.toUpperCase() ?? at}`}
              hint={hint(prop)}
              scId={`${scId(prop)}.${at}`}
              value={component}
              step={0.01}
              onChange={next =>
                setProps({ [prop]: value.map((one, i) => (i === at ? next : one)) })
              }
              {...EDIT_GESTURE}
            />
          ))
        )}
      </div>
    )
  }

  const props = Object.entries(node.props).filter(
    ([prop]) => spec && prop in spec.props && nodePropMeans(node, prop),
  )
  return (
    <PropertySection
      title={t(`material.nodeKinds.${node.kind}`)}
      description={
        fault
          ? t('material.nodeFaultHint', { message: fault })
          : t(`material.nodeHints.${node.kind}`)
      }
      scId="material.node"
    >
      {node.kind === FUNCTION_CALL && (
        <MaterialFileField
          label={t('material.props.function')}
          hint={t('material.propHints.function')}
          value={node.function ?? null}
          takes={CALLABLE}
          without={path}
          scId={scId('function')}
          onChange={called =>
            called && act('material.setNode', { path, id: node.id, function: called }, 'ui')
          }
        />
      )}
      {TEXTURE_NODES.has(node.kind) && (
        <>
          <PictureField
            label={t('material.props.texture')}
            hint={t('material.propHints.texture')}
            value={node.texture ?? null}
            scId={scId('texture')}
            onChange={texture => act('material.setNode', { path, id: node.id, texture }, 'ui')}
          />
          <ChoiceRow
            label={t('material.props.colorSpace')}
            hint={t('material.propHints.colorSpace')}
            scId={scId('colorSpace')}
            value={node.colorSpace ?? 'srgb'}
            options={COLOR_SPACES}
            prefix="material.colorSpaces."
            onChange={colorSpace =>
              act('material.setNode', { path, id: node.id, colorSpace }, 'ui')
            }
          />
        </>
      )}
      {props.map(([prop, value]) => field(prop, value))}
      {typeof node.props.name === 'string' && !FUNCTION_PINS.has(node.kind) && (
        <TextField
          label={t('material.props.group')}
          hint={hint('group')}
          scId={scId('group')}
          value={node.group ?? ''}
          onChange={group =>
            act('material.setNode', { path, id: node.id, group: group || null }, 'ui')
          }
        />
      )}
    </PropertySection>
  )
}
