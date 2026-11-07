import { messageOf } from '@shared/guards'
import {
  FUNCTION_CALL,
  FUNCTION_INPUT,
  FUNCTION_OUTPUT,
  newMaterial,
  type GraphNodeDoc,
  type GraphPin,
  type MaterialAsset,
  type MaterialFile,
  type MaterialFunctionFile,
  type MaterialGraphDoc,
  type NodeProp,
} from './materialAsset'

/**
 * The material functions, flattened by the editor: a call is replaced by a copy of its
 * function's nodes, each named `call/inner` so a fault inside points back at the call, the
 * function's inputs by what the call feeds them and its outputs by what they read. The engine only
 * ever sees one plain graph, in the editor, the play mode and the exported game alike.
 */

export type FunctionReader = (path: string) => Promise<MaterialAsset>

export type FunctionPins = { inputs: string[]; outputs: string[] }

export type FunctionFault = { node: string; message: string }

export type FlatGraph = {
  graph: MaterialGraphDoc
  faults: FunctionFault[]
  /** The function files read, every depth: a change to any of them changes what is drawn. */
  paths: string[]
}

/** A function is called this deep at most, as a function calling itself would never end. */
const MAX_DEPTH = 8

const nameOf = (node: GraphNodeDoc, fallback: string): string =>
  typeof node.props.name === 'string' && node.props.name ? node.props.name : fallback

/** A function's pins, in the order its input and output nodes stand in its graph; first wins. */
export function functionPins(fn: Pick<MaterialFunctionFile, 'graph'>): FunctionPins {
  const pins = (kind: string, fallback: string) => [
    ...new Set(fn.graph.nodes.filter(node => node.kind === kind).map(n => nameOf(n, fallback))),
  ]
  return { inputs: pins(FUNCTION_INPUT, 'In'), outputs: pins(FUNCTION_OUTPUT, 'Out') }
}

/** The constant an input left unfed by its call stands for: its own value, as numbers. */
function constantOf(value: NodeProp | undefined): number[] {
  if (Array.isArray(value) && value.length > 0) return value.slice(0, 4)
  return typeof value === 'number' ? [value] : [0]
}

/** Whether a graph calls any function: one that does not is given to the engine as it is. */
export const callsFunctions = (graph: MaterialGraphDoc): boolean =>
  graph.nodes.some(node => node.kind === FUNCTION_CALL)

/** `graph` with every call replaced by its function's nodes, functions inside functions too. */
export async function flattenFunctions(
  graph: MaterialGraphDoc,
  read: FunctionReader,
  stack: readonly string[] = [],
): Promise<FlatGraph> {
  const faults: FunctionFault[] = []
  const paths = new Set<string>()
  const nodes: GraphNodeDoc[] = []
  /** Where a call's output leads, by call and output rank; a call is never itself a node. */
  const outputsOfCall = new Map<string, (GraphPin | null)[]>()

  for (const node of graph.nodes) {
    if (node.kind !== FUNCTION_CALL) {
      nodes.push(node)
      continue
    }
    const fault = (message: string) => {
      faults.push({ node: node.id, message })
      outputsOfCall.set(node.id, [])
    }
    const path = node.function
    if (!path) {
      fault('This call names no function')
      continue
    }
    if (stack.includes(path) || stack.length >= MAX_DEPTH) {
      fault(`${path} calls itself`)
      continue
    }
    let fn: MaterialAsset
    try {
      fn = await read(path)
    } catch (error) {
      fault(messageOf(error))
      continue
    }
    paths.add(path)
    if (fn.type !== 'function') {
      fault(`${path} is not a material function`)
      continue
    }
    const inner = await flattenFunctions(fn.graph, read, [...stack, path])
    for (const at of inner.paths) paths.add(at)
    for (const innerFault of inner.faults)
      faults.push({ node: node.id, message: `${path}: ${innerFault.message}` })

    const prefix = `${node.id}/`
    const byId = new Map(inner.graph.nodes.map(innerNode => [innerNode.id, innerNode]))
    const fed = new Map<string, GraphPin | null>()
    const pinOf = (pin: GraphPin): GraphPin | null => {
      const source = byId.get(pin.node)
      if (source?.kind !== FUNCTION_INPUT) return { node: prefix + pin.node, output: pin.output }
      const name = nameOf(source, 'In')
      if (!fed.has(name)) fed.set(name, node.inputs[name] ?? null)
      return fed.get(name) ?? { node: prefix + source.id, output: 0 }
    }
    const remapped = (inputs: Record<string, GraphPin>) =>
      Object.fromEntries(
        Object.entries(inputs).flatMap(([input, pin]) => {
          const to = pinOf(pin)
          return to ? [[input, to]] : []
        }),
      )
    const given = new Map<string, GraphPin | null>()
    for (const innerNode of inner.graph.nodes) {
      if (innerNode.kind === FUNCTION_OUTPUT) {
        const name = nameOf(innerNode, 'Out')
        const wire = innerNode.inputs.input
        if (!given.has(name)) given.set(name, wire ? pinOf(wire) : null)
        continue
      }
      if (innerNode.kind === FUNCTION_INPUT) {
        // Only an input its call feeds nothing becomes a node: its own value.
        if (node.inputs[nameOf(innerNode, 'In')]) continue
        nodes.push({
          id: prefix + innerNode.id,
          kind: 'constant',
          x: innerNode.x,
          y: innerNode.y,
          props: { value: constantOf(innerNode.props.value) },
          inputs: {},
        })
        continue
      }
      nodes.push({ ...innerNode, id: prefix + innerNode.id, inputs: remapped(innerNode.inputs) })
    }
    const named = node.pins?.outputs ?? functionPins(fn).outputs
    outputsOfCall.set(
      node.id,
      named.map(name => {
        if (!given.has(name))
          faults.push({ node: node.id, message: `${path} has no output "${name}"` })
        return given.get(name) ?? null
      }),
    )
  }

  // A pin on a call leads where its function's output does — perhaps to another call, in turn.
  const settle = (pin: GraphPin): GraphPin | null => {
    let at: GraphPin | null = pin
    for (let hops = 0; at && outputsOfCall.has(at.node); hops++) {
      if (hops > graph.nodes.length) return null
      at = outputsOfCall.get(at.node)?.[at.output] ?? null
    }
    return at
  }
  const settled = (inputs: Record<string, GraphPin>) =>
    Object.fromEntries(
      Object.entries(inputs).flatMap(([input, pin]) => {
        const to = settle(pin)
        return to ? [[input, to]] : []
      }),
    )
  return {
    graph: {
      ...graph,
      nodes: nodes.map(node => ({ ...node, inputs: settled(node.inputs) })),
      outputs: settled(graph.outputs),
    },
    faults,
    paths: [...paths],
  }
}

/**
 * What a function's document previews: a material whose emissive is the function's first output,
 * so the preview shows the value it computes, glowing on black.
 */
export function functionPreview(fn: MaterialFunctionFile): MaterialFile {
  const first = functionPins(fn).outputs[0]
  const output = fn.graph.nodes.find(
    node => node.kind === FUNCTION_OUTPUT && nameOf(node, 'Out') === first,
  )
  const wire = output?.inputs.input
  const base = newMaterial({ kind: 'standard', color: '#000000', roughness: 1, metalness: 0 })
  // Its inputs are fed nothing here: each stands for its own value.
  const nodes = fn.graph.nodes.flatMap(node => {
    if (node.kind === FUNCTION_OUTPUT) return []
    if (node.kind !== FUNCTION_INPUT) return [node]
    return [{ ...node, kind: 'constant', props: { value: constantOf(node.props.value) } }]
  })
  return { ...base, preview: fn.preview, graph: { nodes, outputs: wire ? { emissive: wire } : {} } }
}
