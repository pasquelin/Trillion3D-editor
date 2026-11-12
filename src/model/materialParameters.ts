import { linearRgbOf } from '@shared/domain/color'
import { kindOf, kindReads, shadingReads, slotsOf } from '@/runtime/materialParams'
import type { MaterialDesc } from './level'
import {
  STATIC_SWITCH,
  type GraphNodeDoc,
  type MaterialFile,
  type NodeProp,
  type ParameterValue,
  VECTOR_FEWEST,
  VECTOR_MOST,
} from './materialAsset'

/**
 * What a material exposes to its instances — its parameters, by name:
 * - a material with a graph exposes its parameter nodes: Scalar, Vector, Texture (a texture
 *   sample or object given a name) and Static Switch;
 * - a material without one exposes every base attribute its kind reads, each under its own name
 *   (`color`, `roughness`, `map`…), so an instance of a plain material is useful at once.
 *
 * An instance is then its parent with values written over (`withOverrides`): the runtime builds
 * one material, whatever the depth of the chain.
 */

type ParameterType = 'scalar' | 'vector' | 'color' | 'texture' | 'switch'

export type MaterialParameter = {
  name: string
  type: ParameterType
  value: ParameterValue
  /** The parameter's Group, for sorting. */
  group?: string
  /** The graph node that declares it, for a graph parameter. */
  node?: string
}

/** The kinds of graph node that declare a parameter, and what they hold. */
const PARAMETER_NODES: Record<string, ParameterType> = {
  scalarParameter: 'scalar',
  vectorParameter: 'vector',
  textureParameter: 'texture',
  textureSample: 'texture',
  [STATIC_SWITCH]: 'switch',
}

/** A graph node's parameter name, when it declares one (a texture sample only once named). */
export function parameterNameOf(node: GraphNodeDoc): string | null {
  if (!(node.kind in PARAMETER_NODES)) return null
  const name = node.props.name
  return typeof name === 'string' && name.trim() !== '' ? name : null
}

function nodeValue(node: GraphNodeDoc, type: ParameterType): ParameterValue {
  if (type === 'texture') return node.texture ?? ''
  const value = node.props.value
  if (type === 'switch') return value === true
  if (type === 'vector') return vectorValue(value, widthOf(node))
  return typeof value === 'number' ? value : 0
}

/** The base attributes that are not parameters: like base properties, they choose the shader. */
const NOT_PARAMETERS = new Set(['kind', 'shadingModel'])

const COLOR_FIELDS = new Set(['color', 'emissive', 'sheenColor', 'subsurfaceColor'])
const SWITCH_FIELDS = new Set(['wireframe', 'flatShading'])

/** Every base attribute a kind reads, in the Details' order: what a plain material exposes. */
function surfaceFieldNames(desc: MaterialDesc): string[] {
  const kind = kindOf(desc)
  const reads = kindReads(kind)
  const model = shadingReads(reads.shading ? desc.shadingModel : undefined)
  return [
    'color',
    ...(reads.metalRough ? ['roughness', 'metalness'] : []),
    ...(reads.shininess ? ['shininess'] : []),
    ...(reads.emission ? ['emissive', 'emissiveIntensity'] : []),
    'opacity',
    ...(model.subsurfaceColor ? ['subsurfaceColor'] : []),
    ...(model.subsurfaceOpacity ? ['subsurfaceOpacity'] : []),
    ...(model.iris ? ['irisMask', 'irisDistance'] : []),
    ...(reads.physical
      ? [
          'transmission',
          'ior',
          'thickness',
          'clearcoat',
          'clearcoatRoughness',
          'sheen',
          'sheenColor',
          'sheenRoughness',
          'specularIntensity',
        ]
      : []),
    ...slotsOf(kind),
    // Where the maps go: the numbers an instance can change. The mode itself is the parent's, and
    // a density has nothing to do under one that stretches.
    ...(slotsOf(kind).length
      ? [
          ...(desc.uvMode === 'stretch' ? [] : ['tilesPerMetre']),
          'uvOffsetU',
          'uvOffsetV',
          'uvRotation',
        ]
      : []),
    ...(kind === 'shadow' ? [] : ['wireframe', 'flatShading']),
  ].filter(name => !NOT_PARAMETERS.has(name))
}

const SLOT_NAMES = new Set<string>(slotsOf('physical'))

function fieldType(name: string): ParameterType {
  if (COLOR_FIELDS.has(name)) return 'color'
  if (SWITCH_FIELDS.has(name)) return 'switch'
  if (SLOT_NAMES.has(name)) return 'texture'
  return 'scalar'
}

/** What an unset attribute reads as, so an instance shows the value it would override. */
const FIELD_DEFAULTS: Record<string, ParameterValue> = {
  emissive: '#000000',
  emissiveIntensity: 1,
  opacity: 1,
  shininess: 30,
  subsurfaceColor: '#ffffff',
  subsurfaceOpacity: 1,
  irisMask: 0.5,
  irisDistance: 0.5,
  transmission: 0,
  ior: 1.5,
  thickness: 0,
  clearcoat: 0,
  clearcoatRoughness: 0,
  sheen: 0,
  sheenColor: '#000000',
  sheenRoughness: 0,
  specularIntensity: 0.5,
  tilesPerMetre: 0,
  uvOffsetU: 0,
  uvOffsetV: 0,
  uvRotation: 0,
  wireframe: false,
  flatShading: false,
}

function fieldValue(desc: MaterialDesc, name: string, type: ParameterType): ParameterValue {
  const value: unknown = Reflect.get(desc, name)
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return value
  if (type === 'texture') return ''
  return FIELD_DEFAULTS[name] ?? 0
}

/** The parameters a material exposes, in the order an instance lists them. */
export function parametersOf(file: MaterialFile): MaterialParameter[] {
  if (!file.graph)
    return surfaceFieldNames(file.surface).map(name => {
      const type = fieldType(name)
      return { name, type, value: fieldValue(file.surface, name, type) }
    })
  const seen = new Set<string>()
  const parameters: MaterialParameter[] = []
  for (const node of file.graph.nodes) {
    const name = parameterNameOf(node)
    const type = PARAMETER_NODES[node.kind]
    // Two nodes of one name are one parameter: the first declares it.
    if (!name || !type || seen.has(name)) continue
    seen.add(name)
    parameters.push({
      name,
      type,
      value: nodeValue(node, type),
      node: node.id,
      ...(node.group ? { group: node.group } : {}),
    })
  }
  return parameters
}

/**
 * Why `value` is no vector for a parameter declared as `declared` (whose length it keeps), or
 * null: the program is made on that length, and a write of another is refused. At the current
 * engine pin every vector parameter is compiled as a four-number slot; the engine's next pin sizes
 * it by its count and `graph.set` refuses another length by name. The declared width, this refusal
 * and the recompile on a width change prepare for that.
 */
function vectorFault(value: ParameterValue, declared?: ParameterValue): string | null {
  if (!Array.isArray(value)) return 'it takes an array of numbers'
  if (!value.every(Number.isFinite)) return 'its numbers must be finite'
  if (value.length < VECTOR_FEWEST || value.length > VECTOR_MOST)
    return `it takes ${VECTOR_FEWEST} to ${VECTOR_MOST} numbers`
  if (Array.isArray(declared) && value.length !== declared.length)
    return `it needs ${declared.length} numbers`
  return null
}

/** Whether `value` fits a parameter of `type`: what an override is checked against. */
export function fitsParameter(
  type: ParameterType,
  value: ParameterValue,
  declared?: ParameterValue,
): boolean {
  switch (type) {
    case 'scalar':
      return typeof value === 'number' && Number.isFinite(value)
    case 'switch':
      return typeof value === 'boolean'
    case 'color':
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
    case 'texture':
      return typeof value === 'string'
    case 'vector':
      return vectorFault(value, declared) === null
  }
}

/** A vector parameter node's width: the one it declares, else four (what a file without one
 *  always meant). */
export const widthOf = (node: Pick<GraphNodeDoc, 'width'>): number => node.width ?? 4

/** The numbers a value holds: a lone number is the first, numbers are themselves, else none. */
const numbersOf = (value: unknown): readonly number[] =>
  Array.isArray(value) ? value : typeof value === 'number' ? [value] : []

/** A vector parameter's value as its program uses it (`buildGraph` draws the same): a number is
 *  its first component, and the numbers are cut or padded to its `width`. */
export const vectorValue = (value: NodeProp | readonly number[] | undefined, width = 4): number[] =>
  fitVector(numbersOf(value), width)

/** A colour (`#rrggbb`) written into a vector of `current`'s length: its linear red, green and
 *  blue, then `current`'s alpha if it has one; a pair keeps its first two. */
export const colourVector = (hex: string, current: readonly number[]): number[] =>
  fitVector([...linearRgbOf(hex), current[3] ?? 1], current.length)

/** A parameter's value as the list of numbers a vector is: a list is itself, else the lone number
 *  (or nothing) it stands for at the default width. */
export const vectorOf = (value: ParameterValue): readonly number[] =>
  Array.isArray(value) ? value : vectorValue(value)

/** `value` cut or padded to `length` numbers: a missing one is 0, a missing fourth 1 (alpha). */
export const fitVector = (value: readonly number[], length: number): number[] =>
  Array.from({ length }, (_, at) => value[at] ?? (at === 3 ? 1 : 0))

/**
 * An override as the parameter it is over draws it. Files are fitted when read, so an old file
 * keeps drawing: a vector of another length than the declared one (or a lone number) keeps its
 * numbers, cut or padded to it; any other value that does not fit is `undefined`. Only an
 * explicit write refuses (`refusedValue`).
 */
function fittedOverride(
  type: ParameterType,
  value: ParameterValue,
  declared: ParameterValue,
): ParameterValue | undefined {
  if (type === 'vector' && Array.isArray(declared)) {
    const numbers = numbersOf(value)
    return numbers.length > 0 && numbers.every(Number.isFinite)
      ? fitVector(numbers, declared.length)
      : undefined
  }
  return fitsParameter(type, value, declared) ? value : undefined
}

/** Why `value` is refused for `parameter` (an explicit write, as an action or a script makes it),
 *  or null; `declared` is the vector whose length it must keep. Only the true reason is said. */
export function refusedValue(
  parameter: Pick<MaterialParameter, 'name' | 'type'>,
  value: ParameterValue,
  declared?: ParameterValue,
): string | null {
  if (fitsParameter(parameter.type, value, declared)) return null
  const what = `"${parameter.name}" is a ${parameter.type} parameter`
  if (parameter.type === 'scalar' && typeof value === 'number')
    return `${what}: its number must be finite`
  const fault = parameter.type === 'vector' ? vectorFault(value, declared) : null
  return fault ? `${what}: ${fault}` : what
}

function nodeWith(node: GraphNodeDoc, type: ParameterType, value: ParameterValue): GraphNodeDoc {
  if (type === 'texture')
    return typeof value === 'string' && value ? { ...node, texture: value } : node
  return { ...node, props: { ...node.props, value } }
}

/**
 * The material as an instance draws it: `overrides` written over the parameters of `file`, every
 * node of a parameter's name taking the value. An override no parameter has, or of the wrong kind,
 * is left out — the parent changed under it, so the override is stale.
 */
export function withOverrides(
  file: MaterialFile,
  overrides: Readonly<Record<string, ParameterValue>>,
): MaterialFile {
  const parameters = new Map(parametersOf(file).map(one => [one.name, one]))
  const fitting = Object.entries(overrides).flatMap(([name, value]): [string, ParameterValue][] => {
    const parameter = parameters.get(name)
    const fit = parameter && fittedOverride(parameter.type, value, parameter.value)
    return fit === undefined ? [] : [[name, fit]]
  })
  if (fitting.length === 0) return file
  const values = new Map(fitting)
  if (!file.graph) {
    const surface: Record<string, unknown> = { ...file.surface }
    for (const [name, value] of values) {
      const type = parameters.get(name)?.type
      surface[name] = type === 'texture' && value === '' ? undefined : value
    }
    // Every key written is one `parametersOf` listed, of the kind its field holds.
    return { ...file, surface: surface as MaterialDesc }
  }
  return {
    ...file,
    graph: {
      ...file.graph,
      nodes: file.graph.nodes.map(node => {
        const name = parameterNameOf(node)
        const type = PARAMETER_NODES[node.kind]
        const value = name ? values.get(name) : undefined
        return value === undefined || !type ? node : nodeWith(node, type, value)
      }),
    },
  }
}
