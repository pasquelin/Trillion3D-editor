import { z } from 'zod'
import {
  FUNCTION_CALL,
  FUNCTION_INPUT,
  FUNCTION_OUTPUT,
  NodeProp,
  REROUTE,
  STATIC_SWITCH,
  type GraphNodeDoc,
} from './materialAsset'

/**
 * The engine's material graph as `public/engine/material-graph.json` lists it
 * (`scripts/engine-material-graph.ts`): what the palette offers, what each pin is called, and what
 * each domain reads. Read through this schema, since it crosses a boundary.
 */

const NodeSpec = z.object({
  inputs: z.array(z.string()),
  required: z.array(z.string()),
  props: z.record(z.string(), NodeProp),
  outputs: z.array(z.string()),
  description: z.string().default(''),
})
type NodeSpec = z.infer<typeof NodeSpec>

export const MaterialNodeTable = z.object({
  nodes: z.record(z.string(), NodeSpec),
  outputs: z.record(z.string(), z.object({ type: z.string(), fallback: z.array(z.number()) })),
  domains: z.record(z.string(), z.array(z.string())),
  shadingModels: z.record(z.string(), z.number()),
  noiseFunctions: z.array(z.string()),
  /** A vector noise's own: its cells as colours, or the nearest of their points. */
  // Absent from a table written before it: that node's menu empty, not every graph refused.
  vectorNoiseFunctions: z.array(z.string()).default([]),
  sceneTextures: z.array(z.string()),
})
export type MaterialNodeTable = z.infer<typeof MaterialNodeTable>

/** The Static Switch Parameter, which the editor resolves before the engine sees the graph. */
const SWITCH_SPEC: NodeSpec = {
  inputs: ['true', 'false'],
  required: [],
  props: { name: '', value: true },
  outputs: [''],
  description: '',
}

/** A function's input: what a call feeds it, its value where the call feeds nothing. */
const FUNCTION_INPUT_SPEC: NodeSpec = {
  inputs: [],
  required: [],
  props: { name: 'In', value: [0, 0, 0] },
  outputs: [''],
  description: '',
}

/** A function's output: what a call gives, by name. */
const FUNCTION_OUTPUT_SPEC: NodeSpec = {
  inputs: ['input'],
  required: [],
  props: { name: 'Out' },
  outputs: [],
  description: '',
}

/** A call's pins are its function's (`GraphNodeDoc.pins`): its spec holds none of its own. */
const FUNCTION_CALL_SPEC: NodeSpec = {
  inputs: [],
  required: [],
  props: {},
  outputs: [],
  description: '',
}

/** A bend in a wire: what it reads, handed on. */
const REROUTE_SPEC: NodeSpec = {
  inputs: ['input'],
  required: [],
  props: {},
  outputs: [''],
  description: '',
}

const EDITOR_SPECS: Record<string, NodeSpec> = {
  [REROUTE]: REROUTE_SPEC,
  [STATIC_SWITCH]: SWITCH_SPEC,
  [FUNCTION_INPUT]: FUNCTION_INPUT_SPEC,
  [FUNCTION_OUTPUT]: FUNCTION_OUTPUT_SPEC,
  [FUNCTION_CALL]: FUNCTION_CALL_SPEC,
}

/** The spec of a kind, the editor's own included; `null` for one the engine does not have. */
export function specOf(table: MaterialNodeTable, kind: string): NodeSpec | null {
  return EDITOR_SPECS[kind] ?? table.nodes[kind] ?? null
}

/** A node's input pins: its kind's, or a call's as its function names them. */
export function inputsOf(
  table: MaterialNodeTable,
  node: Pick<GraphNodeDoc, 'kind' | 'pins'>,
): readonly string[] {
  if (node.kind === FUNCTION_CALL) return node.pins?.inputs ?? []
  return specOf(table, node.kind)?.inputs ?? []
}

/**
 * The component masks of a node's outputs, as the engine's `outputMasks`: a constant's whole
 * value then its channels, every other kind its spec's list. `''` is the whole value.
 */
export function outputsOf(
  table: MaterialNodeTable,
  kind: string,
  props: Readonly<Record<string, NodeProp>>,
  pins?: GraphNodeDoc['pins'],
): readonly string[] {
  if (kind === FUNCTION_CALL) return pins?.outputs ?? []
  if (kind !== 'constant') return specOf(table, kind)?.outputs ?? ['']
  const value = props.value
  const width = Array.isArray(value) ? value.length : 1
  const whole = 'rgba'.slice(0, Math.max(width, 1))
  return width === 1 ? [''] : [whole, ...'rgba'.slice(0, width), ...(width === 4 ? ['rgb'] : [])]
}

/** Kinds the palette leaves out: a sparse volume needs a volume asset no project holds. */
const UNOFFERED = new Set([
  'sparseVolumeTextureObject',
  'sparseVolumeTextureParameter',
  'sparseVolumeTextureSample',
])

/**
 * The engine's own functions and parameter collections, which the editor still resolves itself
 * before the engine (`materialFunctions.ts`, « Instances de matière et collections de paramètres »
 * in `docs/fr/ecarts-moteur.md`): offered once the editor hands them to the engine.
 */
const RESOLVED_BY_THE_EDITOR = new Set(['call', 'collectionParameter', FUNCTION_INPUT])

/** The scene textures only a post-process material reads. */
const POST_PROCESS_ONLY = new Set(['sceneTexture', 'sceneTextureSize'])

/** The palette's categories, by engine kind; a kind the engine adds later lands in `other`. */
const CATEGORIES: Record<string, string> = {
  constant: 'constants',
  scalarParameter: 'parameters',
  vectorParameter: 'parameters',
  textureParameter: 'parameters',
  [STATIC_SWITCH]: 'parameters',
  [REROUTE]: 'utility',
  [FUNCTION_CALL]: 'functions',
  [FUNCTION_INPUT]: 'functions',
  [FUNCTION_OUTPUT]: 'functions',
  textureSample: 'textures',
  textureObject: 'textures',
  texCoord: 'coordinates',
  panner: 'coordinates',
  rotator: 'coordinates',
  time: 'coordinates',
  worldPosition: 'world',
  cameraPosition: 'world',
  objectPosition: 'world',
  vertexNormal: 'world',
  pixelNormal: 'world',
  cameraVector: 'world',
  add: 'math',
  subtract: 'math',
  multiply: 'math',
  divide: 'math',
  power: 'math',
  abs: 'math',
  min: 'math',
  max: 'math',
  clamp: 'math',
  saturate: 'math',
  lerp: 'math',
  oneMinus: 'math',
  frac: 'math',
  floor: 'math',
  ceil: 'math',
  round: 'math',
  sign: 'math',
  fmod: 'math',
  sqrt: 'math',
  exp: 'math',
  exp2: 'math',
  log: 'math',
  log2: 'math',
  log10: 'math',
  sine: 'waves',
  cosine: 'waves',
  tangent: 'waves',
  arctangent2: 'waves',
  dot: 'vectors',
  cross: 'vectors',
  normalize: 'vectors',
  length: 'vectors',
  appendVector: 'vectors',
  componentMask: 'vectors',
  if: 'utility',
  fresnel: 'color',
  desaturation: 'color',
  contrast: 'color',
  noise: 'utility',
}

export const PALETTE_CATEGORIES = [
  'parameters',
  'functions',
  'constants',
  'textures',
  'coordinates',
  'world',
  'math',
  'waves',
  'vectors',
  'color',
  'utility',
  'other',
]

export const categoryOf = (kind: string): string => CATEGORIES[kind] ?? 'other'

/**
 * The kinds a graph of `domain` can hold, the editor's own first; a function's graph adds its
 * inputs and outputs.
 */
export function paletteKinds(
  table: MaterialNodeTable,
  domain: string,
  inFunction = false,
): string[] {
  const own = [
    STATIC_SWITCH,
    REROUTE,
    FUNCTION_CALL,
    ...(inFunction ? [FUNCTION_INPUT, FUNCTION_OUTPUT] : []),
  ]
  const engine = Object.keys(table.nodes).filter(kind => !RESOLVED_BY_THE_EDITOR.has(kind))
  return [...own, ...engine].filter(
    kind => !UNOFFERED.has(kind) && (domain === 'postProcess' || !POST_PROCESS_ONLY.has(kind)),
  )
}
