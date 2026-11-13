import type { GraphData, MaterialGraph, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { normalizePath } from '@/vfs/types'
import { messageOf } from '@shared/guards'
import type { GraphFault } from '@/model/materialInspection'
import { fitVector, vectorValue, widthOf } from '@/model/materialParameters'
import {
  REROUTE,
  STATIC_SWITCH,
  type GraphNodeDoc,
  type GraphPin,
  type MaterialDomain,
  type MaterialGraphDoc,
  type NodeProp,
  type TextureColorSpace,
} from '@/model/materialAsset'

/**
 * A material file's node graph as the engine's `MaterialGraph`, for the editor, the play mode and
 * the exported game alike. The editor's own nodes go first: a Static Switch is replaced by the
 * side it picks, compiled as a static permutation. Only the nodes the outputs reach are made,
 * inputs first, so a node left aside on the canvas costs nothing.
 *
 * Every parameter node is made on a neutral value, its own given by `set`: a value is then never
 * part of the program's text, and a slider moved in Details or in an instance repaints without the
 * engine compiling anything again.
 */

export type ResolvedGraph = {
  /** The nodes the outputs reach, each after every node it reads; no switch among them. */
  nodes: GraphNodeDoc[]
  /** Each node's inputs, a switch's chosen side in place of the switch. */
  inputs: ReadonlyMap<string, Record<string, GraphPin>>
  outputs: Record<string, GraphPin>
  faults: GraphFault[]
}

/**
 * Where a pin leads once the switches on its way have picked a side and the reroutes handed on
 * what they read; `null` for an open side or an unwired reroute.
 */
function throughSwitches(
  byId: ReadonlyMap<string, GraphNodeDoc>,
  pin: GraphPin,
): GraphPin | null | 'loop' {
  const seen = new Set<string>()
  let at: GraphPin | undefined = pin
  while (at) {
    const node = byId.get(at.node)
    if (node?.kind !== STATIC_SWITCH && node?.kind !== REROUTE) return at
    if (seen.has(node.id)) return 'loop'
    seen.add(node.id)
    at =
      node.kind === REROUTE
        ? node.inputs.input
        : node.inputs[node.props.value === false ? 'false' : 'true']
  }
  return null
}

/** The graph the engine is given: switches resolved, the nodes the outputs reach, inputs first. */
export function resolveGraph(doc: MaterialGraphDoc): ResolvedGraph {
  const byId = new Map(doc.nodes.map(node => [node.id, node]))
  const faults: GraphFault[] = []
  const order: GraphNodeDoc[] = []
  const inputs = new Map<string, Record<string, GraphPin>>()
  const state = new Map<string, 'open' | 'done'>()

  const resolve = (pin: GraphPin, from: string | null, output: string | null): GraphPin | null => {
    const through = throughSwitches(byId, pin)
    if (through === 'loop') {
      faults.push({ node: from, output, message: 'The switches or reroutes on this wire loop' })
      return null
    }
    if (through && !byId.has(through.node)) {
      faults.push({ node: from, output, message: `No node "${through.node}" for this wire` })
      return null
    }
    return through
  }

  const visit = (id: string): boolean => {
    const mark = state.get(id)
    if (mark === 'done') return true
    if (mark === 'open') {
      faults.push({ node: id, output: null, message: 'This node reads itself through a loop' })
      return false
    }
    const node = byId.get(id)
    if (!node) return false
    state.set(id, 'open')
    const own: Record<string, GraphPin> = {}
    for (const [name, pin] of Object.entries(node.inputs)) {
      const to = resolve(pin, id, null)
      if (!to) continue
      if (!visit(to.node)) return false
      own[name] = to
    }
    state.set(id, 'done')
    inputs.set(id, own)
    order.push(node)
    return true
  }

  const outputs: Record<string, GraphPin> = {}
  for (const [name, pin] of Object.entries(doc.outputs)) {
    const to = resolve(pin, null, name)
    if (to && visit(to.node)) outputs[name] = to
  }
  return { nodes: order, inputs, outputs, faults }
}

/** The texture nodes, which read an image the build loads first. */
export const TEXTURE_NODES = new Set(['textureSample', 'textureObject', 'textureParameter'])

/**
 * The value a parameter node is made on: none of the program's text depends on it. A vector is
 * made on as many numbers as its width, which its value is fitted to: the program and its value
 * always agree on a length, and a file that declares none is four numbers, as it always was.
 */
function neutralValue(node: GraphNodeDoc): NodeProp | undefined {
  if (node.kind === 'scalarParameter') return 0
  if (node.kind !== 'vectorParameter') return undefined
  return fitVector([], widthOf(node))
}

/** The images a resolved graph reads, with how each is read, keyed as `textureKey` keys them. */
export function graphTextures(resolved: ResolvedGraph): { path: string; linear: boolean }[] {
  const seen = new Map<string, { path: string; linear: boolean }>()
  for (const node of resolved.nodes) {
    if (!TEXTURE_NODES.has(node.kind) || !node.texture) continue
    const linear = node.colorSpace === 'linear'
    seen.set(textureKey(node.texture, linear), { path: node.texture, linear })
  }
  return [...seen.values()]
}

export const textureKey = (path: string, linear: boolean): string =>
  `${linear ? 'linear' : 'srgb'}:${path}`

export type BuiltGraph = {
  /** `null` where a node refused: the material is then drawn from its parameters, as the
   *  engine draws a graph it refuses. */
  graph: MaterialGraph | null
  faults: GraphFault[]
  /** The editor id of each engine node, by rank: how a refusal the engine names is placed. */
  ranks: string[]
  /** What the program's text is made of: the same shape compiles to the same program. */
  shape: string
  /** The parameter values `set` gives, by name. */
  values: [string, number | number[]][]
}

/**
 * The engine graph of a resolved graph, on the textures loaded for it; `null` makes it without
 * any, as a saved graph holds none (`savedGraph`). A node or an output the engine refuses is
 * named, and the graph left out.
 */
export function buildGraph(
  engine: Engine,
  resolved: ResolvedGraph,
  domain: MaterialDomain,
  textures: ReadonlyMap<string, Texture> | null,
): BuiltGraph {
  const graph = engine.material.graph(domain)
  const ranks: string[] = []
  const rankOf = new Map<string, number>()
  const values: [string, number | number[]][] = []
  /** The width each vector parameter's name was first given: the program's shape holds them. */
  const widths = new Map<string, number>()
  const faults = [...resolved.faults]
  const fail = (fault: GraphFault): BuiltGraph => ({
    graph: null,
    faults: [...faults, fault],
    ranks,
    shape: '',
    values,
  })

  for (const node of resolved.nodes) {
    const props: Record<string, NodeProp> = { ...node.props }
    const neutral = neutralValue(node)
    const name = node.props.name
    if (neutral !== undefined && typeof name === 'string') {
      const value = node.props.value
      // The value is the program's length (an old file may hold another): the two always agree.
      if (node.kind === 'vectorParameter') {
        // The engine sets a parameter by name: one name has one width.
        const width = widthOf(node)
        const was = widths.get(name)
        if (was !== undefined && was !== width)
          return fail({
            node: node.id,
            output: null,
            message: `"${name}" is ${was} numbers wide on another node: one name has one width`,
          })
        widths.set(name, width)
        values.push([name, vectorValue(value, width)])
      } else if (typeof value === 'number' || Array.isArray(value)) values.push([name, value])
      props.value = neutral
    }
    const wired: Record<string, { node: number; output: number }> = {}
    for (const [input, pin] of Object.entries(resolved.inputs.get(node.id) ?? {})) {
      const rank = rankOf.get(pin.node)
      if (rank !== undefined) wired[input] = { node: rank, output: pin.output }
    }
    const texture =
      textures && node.texture
        ? textures.get(textureKey(node.texture, node.colorSpace === 'linear'))
        : undefined
    if (textures && TEXTURE_NODES.has(node.kind) && node.texture && !texture)
      return fail({ node: node.id, output: null, message: `${node.texture} could not be read` })
    try {
      // The engine's own kinds: `resolveGraph` took the editor's switches away.
      const pin = graph.addNode(
        node.kind as Parameters<typeof graph.addNode>[0],
        props,
        wired,
        texture,
      )
      rankOf.set(node.id, pin.node)
      ranks[pin.node] = node.id
    } catch (error) {
      return fail({ node: node.id, output: null, message: messageOf(error) })
    }
  }
  for (const [output, pin] of Object.entries(resolved.outputs)) {
    const rank = rankOf.get(pin.node)
    if (rank === undefined) continue
    try {
      graph.output(output, { node: rank, output: pin.output })
    } catch (error) {
      return fail({ node: null, output, message: messageOf(error) })
    }
  }
  for (const [name, value] of values) graph.set(name, value)
  return { graph, faults, ranks, shape: `${graph.signature()}|${[...widths]}`, values }
}

/** A graph as a compile job names it (`materials.<name>.graph`): its saved form and the image each
 *  texture node reads, by the node's rank. */
export type SavedGraph = {
  graph: GraphData
  textures: Record<
    number,
    { image: string; colorSpace: TextureColorSpace; wrapS: 'repeat'; wrapT: 'repeat' }
  >
}

/**
 * The graph of `resolved` as a compile job takes it, the HLOD baking it (the engine's
 * `materials.<name>.graph`): its saved form, which holds no texture, and the image of each texture
 * node by rank. A node or an output the engine refuses gives the faults instead.
 */
export function savedGraph(
  engine: Engine,
  resolved: ResolvedGraph,
  domain: MaterialDomain,
): SavedGraph | { faults: GraphFault[] } {
  const built = buildGraph(engine, resolved, domain, null)
  if (!built.graph) return { faults: built.faults }
  const textures: SavedGraph['textures'] = {}
  const byId = new Map(resolved.nodes.map(node => [node.id, node]))
  built.ranks.forEach((id, rank) => {
    const node = byId.get(id)
    if (node?.texture && TEXTURE_NODES.has(node.kind))
      textures[rank] = {
        // As the job's file map keys the project's files.
        image: normalizePath(node.texture),
        colorSpace: node.colorSpace ?? 'srgb',
        // As the editor loads every graph texture (`textureOf`): a tiled one must not clamp.
        wrapS: 'repeat',
        wrapT: 'repeat',
      }
  })
  return { graph: built.graph.toJSON(), textures }
}
