import { withoutKey } from '@shared/collections'
import { linearRgbOf } from '@shared/domain/color'
import {
  FUNCTION_CALL,
  GraphComment as GraphCommentShape,
  REROUTE,
  STATIC_SWITCH,
  type GraphComment,
  type GraphNodeDoc,
  type GraphPin,
  type MaterialFile,
  type MaterialGraphDoc,
  type NodeProp,
  VECTOR_MOST,
  VECTOR_WIDTHS,
} from './materialAsset'
import { uniqueName } from './factory'
import { parameterNameOf, vectorValue, widthOf } from './materialParameters'
import { inputsOf, outputsOf, specOf, type MaterialNodeTable } from './materialNodeTable'

/**
 * The edits of a material's node graph, pure: each takes the file and gives the next one, or
 * throws the reason it refuses, in words an agent can act on. The actions (`features/material`)
 * and the canvas make every change through these.
 */

/** Where a wire lands: an input of a node, or an output of the graph. */
export type WireEnd = { node: string; input: string } | { output: string }

const EMPTY_GRAPH: MaterialGraphDoc = { nodes: [], outputs: {} }

const graphOf = (file: MaterialFile): MaterialGraphDoc => file.graph ?? EMPTY_GRAPH

function nodeIn(graph: MaterialGraphDoc, id: string): GraphNodeDoc {
  const node = graph.nodes.find(one => one.id === id)
  if (!node) throw new Error(`No node "${id}" in the graph`)
  return node
}

const commentsOf = (graph: MaterialGraphDoc): GraphComment[] => graph.comments ?? []

/** A node or a comment box of the graph, refused when it holds neither. */
function heldIn(graph: MaterialGraphDoc, id: string): void {
  if (!commentsOf(graph).some(one => one.id === id)) nodeIn(graph, id)
}

/** The first `n<k>` no node holds. */
const freeNodeId = (graph: MaterialGraphDoc): string =>
  uniqueName(
    'n',
    graph.nodes.map(node => node.id),
    { separator: '', from: graph.nodes.length + 1, bare: false },
  )

/** A parameter name no node of the graph uses yet: `Param`, `Param2`… */
const freeParameterName = (graph: MaterialGraphDoc, base: string): string =>
  uniqueName(
    base,
    graph.nodes.flatMap(node => parameterNameOf(node) ?? []),
    { separator: '' },
  )

/** The default names a parameter node is born with. */
const PARAMETER_BASES: Record<string, string> = {
  scalarParameter: 'Param',
  vectorParameter: 'Color',
  textureParameter: 'Texture',
  [STATIC_SWITCH]: 'Switch',
}

type AddedNode = { file: MaterialFile; id: string }

/**
 * A node of `kind` at (x, y), on its spec's defaults with `props` over them — a parameter given a
 * name no other holds. A material without a graph is given one.
 */
export function addNode(
  file: MaterialFile,
  table: MaterialNodeTable,
  kind: string,
  at: { x: number; y: number },
  props: Record<string, NodeProp> = {},
  texture?: string,
): AddedNode {
  const spec = specOf(table, kind)
  if (!spec) throw new Error(`"${kind}" is not a node of the engine's material graph`)
  for (const name of Object.keys(props))
    if (!(name in spec.props)) throw new Error(`${kind} has no property "${name}"`)
  const graph = graphOf(file)
  const id = freeNodeId(graph)
  const base = PARAMETER_BASES[kind]
  const named: Record<string, NodeProp> =
    base && !props.name ? { name: freeParameterName(graph, base) } : {}
  const node: GraphNodeDoc = {
    id,
    kind,
    x: Math.round(at.x),
    y: Math.round(at.y),
    props: { ...spec.props, ...named, ...props },
    inputs: {},
    ...(texture ? { texture } : {}),
  }
  return { file: { ...file, graph: { ...graph, nodes: [...graph.nodes, node] } }, id }
}

/** The wires of `wires` whose source passes `keep`: the same object when every one does. */
function pinsKept(
  wires: Record<string, GraphPin>,
  keep: (pin: GraphPin) => boolean,
): Record<string, GraphPin> {
  const kept = Object.entries(wires).filter(([, pin]) => keep(pin))
  return kept.length === Object.keys(wires).length ? wires : Object.fromEntries(kept)
}

/**
 * The graph with every wire whose source fails `keep` let go, into nodes and into the graph's
 * outputs alike. A node that loses none stays the same object: the canvas keeps its render.
 */
function wiresKept(graph: MaterialGraphDoc, keep: (pin: GraphPin) => boolean): MaterialGraphDoc {
  return {
    ...graph,
    nodes: graph.nodes.map(node => {
      const inputs = pinsKept(node.inputs, keep)
      return inputs === node.inputs ? node : { ...node, inputs }
    }),
    outputs: pinsKept(graph.outputs, keep),
  }
}

/** The nodes taken away, with every wire into them and every output they fed. */
export function removeNodes(file: MaterialFile, ids: readonly string[]): MaterialFile {
  const graph = graphOf(file)
  const gone = new Set(ids)
  for (const id of ids) heldIn(graph, id)
  const kept = wiresKept(graph, pin => !gone.has(pin.node))
  const comments = commentsOf(graph).filter(one => !gone.has(one.id))
  return {
    ...file,
    graph: {
      ...kept,
      ...(graph.comments ? { comments } : {}),
      nodes: kept.nodes.filter(node => !gone.has(node.id)),
    },
  }
}

/** Whether `from` is reached by walking up the inputs of `start`: a wire from there would loop. */
function feeds(graph: MaterialGraphDoc, start: string, from: string): boolean {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const seen = new Set<string>()
  const walk = (id: string): boolean => {
    if (id === from) return true
    if (seen.has(id)) return false
    seen.add(id)
    return Object.values(byId.get(id)?.inputs ?? {}).some(pin => walk(pin.node))
  }
  return walk(start)
}

/**
 * A wire from the output `from.output` of `from.node` into `to` — an input of a node, which loses
 * the wire it held, or an output of the graph the domain reads. A wire that would loop, an input
 * the kind does not have or an output the node does not give is refused.
 */
export function connect(
  file: MaterialFile,
  table: MaterialNodeTable,
  from: GraphPin,
  to: WireEnd,
): MaterialFile {
  const graph = graphOf(file)
  const source = nodeIn(graph, from.node)
  const outputs = outputsOf(table, source.kind, source.props, source.pins)
  if (from.output >= outputs.length)
    throw new Error(`${source.kind} "${source.id}" has ${outputs.length} output(s)`)
  if ('output' in to) {
    const read = table.domains[file.domain] ?? []
    if (!read.includes(to.output))
      throw new Error(
        `The ${file.domain} domain does not read "${to.output}"; it reads ${read.join(', ')}`,
      )
    return { ...file, graph: { ...graph, outputs: { ...graph.outputs, [to.output]: from } } }
  }
  const target = nodeIn(graph, to.node)
  const inputs = inputsOf(table, target)
  if (!inputs.includes(to.input))
    throw new Error(
      `${target.kind} has no input "${to.input}"; its inputs are ${inputs.join(', ') || 'none'}`,
    )
  if (feeds(graph, from.node, to.node))
    throw new Error(`A wire from "${from.node}" into "${to.node}" would make a loop`)
  return {
    ...file,
    graph: {
      ...graph,
      nodes: graph.nodes.map(node =>
        node.id === to.node ? { ...node, inputs: { ...node.inputs, [to.input]: from } } : node,
      ),
    },
  }
}

/** The wire into `to` taken away; nothing wired there is no change. */
export function disconnect(file: MaterialFile, to: WireEnd): MaterialFile {
  const graph = graphOf(file)
  if ('output' in to)
    return { ...file, graph: { ...graph, outputs: withoutKey(graph.outputs, to.output) } }
  nodeIn(graph, to.node)
  return {
    ...file,
    graph: {
      ...graph,
      nodes: graph.nodes.map(node =>
        node.id === to.node ? { ...node, inputs: withoutKey(node.inputs, to.input) } : node,
      ),
    },
  }
}

/** Every wire leaving `from` taken away, into nodes and into the graph's outputs alike. */
export function disconnectFrom(file: MaterialFile, from: GraphPin): MaterialFile {
  const graph = graphOf(file)
  nodeIn(graph, from.node)
  return {
    ...file,
    graph: wiresKept(graph, pin => pin.node !== from.node || pin.output !== from.output),
  }
}

/**
 * Properties of a node written over its own, checked against its kind; `texture` sets the image a
 * texture node reads (`null` clears it), `group` its parameter Group, `width` a vector
 * parameter's width (2, 3 or 4: its value is fitted to it). A wire held by an output the
 * node no longer gives (a constant made shorter) is let go.
 */
export function setNode(
  file: MaterialFile,
  table: MaterialNodeTable,
  id: string,
  change: {
    props?: Record<string, NodeProp>
    texture?: string | null
    group?: string | null
    width?: number
  },
): MaterialFile {
  const graph = graphOf(file)
  const node = nodeIn(graph, id)
  const spec = specOf(table, node.kind)
  for (const name of Object.keys(change.props ?? {}))
    if (!spec || !(name in spec.props)) throw new Error(`${node.kind} has no property "${name}"`)
  let next: GraphNodeDoc = { ...node, props: { ...node.props, ...change.props } }
  if (change.texture !== undefined) {
    if (change.texture) next.texture = change.texture
    else delete next.texture
  }
  if (change.group !== undefined) {
    if (change.group) next.group = change.group
    else delete next.group
  }
  if (change.width !== undefined && node.kind !== 'vectorParameter')
    throw new Error(`${node.kind} has no width`)
  if (change.width !== undefined && !VECTOR_WIDTHS.includes(change.width))
    throw new Error(`A vector is ${VECTOR_WIDTHS.join(', ')} numbers wide`)
  // One name has one width (the engine sets a parameter by name): a width given reaches every
  // vector parameter of the name, and a node renamed onto a name takes that name's width.
  const peers = node.kind === 'vectorParameter' ? vectorsNamed(graph, next.props.name, id) : []
  const width = change.width ?? (isRenamed(node, next) && peers[0] ? widthOf(peers[0]) : undefined)
  const refit = new Set<string>(change.width === undefined ? [] : peers.map(one => one.id))
  if (width !== undefined) next = withWidth(next, width)
  const count = outputsOf(table, next.kind, next.props, next.pins).length
  const kept = wiresKept(graph, pin => pin.node !== id || pin.output < count)
  return {
    ...file,
    graph: {
      ...kept,
      nodes: kept.nodes.map(one => {
        if (one.id === id) return next
        return refit.has(one.id) && width !== undefined ? withWidth(one, width) : one
      }),
    },
  }
}

/** The vector parameters of the name `name`, but for the node `but`. */
const vectorsNamed = (graph: MaterialGraphDoc, name: NodeProp | undefined, but: string) =>
  graph.nodes.filter(
    one => one.id !== but && one.kind === 'vectorParameter' && one.props.name === name,
  )

const isRenamed = (before: GraphNodeDoc, after: GraphNodeDoc): boolean =>
  before.props.name !== after.props.name

/** `node` at `width`: its value fitted to it, and none declared at the default four. */
function withWidth(node: GraphNodeDoc, width: number): GraphNodeDoc {
  const { width: _was, ...rest } = node
  return {
    ...rest,
    ...(width === VECTOR_MOST ? {} : { width }),
    props: { ...node.props, value: vectorValue(node.props.value, width) },
  }
}

/**
 * A function call pointed at the function `path`, with the pins it now has: a wire into an input it
 * no longer has, or from an output past its last, is let go.
 */
export function callFunction(
  file: MaterialFile,
  id: string,
  path: string,
  pins: { inputs: string[]; outputs: string[] },
): MaterialFile {
  const graph = graphOf(file)
  const node = nodeIn(graph, id)
  if (node.kind !== FUNCTION_CALL) throw new Error(`"${id}" is a ${node.kind}, not a function call`)
  const kept = wiresKept(graph, pin => pin.node !== id || pin.output < pins.outputs.length)
  return {
    ...file,
    graph: {
      ...kept,
      nodes: kept.nodes.map(one =>
        one.id === id
          ? {
              ...one,
              function: path,
              pins,
              inputs: Object.fromEntries(
                Object.entries(one.inputs).filter(([input]) => pins.inputs.includes(input)),
              ),
            }
          : one,
      ),
    },
  }
}

/** The id the material's own node is moved by: no node of the graph can hold it. */
export const RESULT_NODE = '@result'

/** Nodes moved to where the canvas let them go; `@result` moves the material's own node. */
export function moveNodes(
  file: MaterialFile,
  moves: Readonly<Record<string, { x: number; y: number }>>,
): MaterialFile {
  const graph = graphOf(file)
  for (const id of Object.keys(moves)) if (id !== RESULT_NODE) heldIn(graph, id)
  const result = moves[RESULT_NODE]
  const placed = <T extends { id: string; x: number; y: number }>(one: T): T => {
    const to = moves[one.id]
    return to ? { ...one, x: Math.round(to.x), y: Math.round(to.y) } : one
  }
  return {
    ...file,
    graph: {
      ...graph,
      ...(result ? { result: { x: Math.round(result.x), y: Math.round(result.y) } } : {}),
      ...(graph.comments ? { comments: graph.comments.map(placed) } : {}),
      nodes: graph.nodes.map(node => {
        const to = moves[node.id]
        return to ? { ...node, x: Math.round(to.x), y: Math.round(to.y) } : node
      }),
    },
  }
}

/**
 * A reroute put on the wire into `to`: the wire then bends through it, at (x, y). Returns the
 * reroute's id.
 */
export function insertReroute(
  file: MaterialFile,
  table: MaterialNodeTable,
  to: WireEnd,
  at: { x: number; y: number },
): AddedNode {
  const graph = graphOf(file)
  const held = 'output' in to ? graph.outputs[to.output] : nodeIn(graph, to.node).inputs[to.input]
  if (!held) throw new Error('No wire there to bend through a reroute')
  const added = addNode(file, table, REROUTE, at)
  const through = connect(added.file, table, held, { node: added.id, input: 'input' })
  return { file: connect(through, table, { node: added.id, output: 0 }, to), id: added.id }
}

/** The first `c<k>` no comment holds. */
function freeCommentId(graph: MaterialGraphDoc): string {
  const comments = commentsOf(graph)
  const taken = comments.map(one => one.id)
  return uniqueName('c', taken, { separator: '', from: comments.length + 1, bare: false })
}

/** A comment box on the canvas, framing what lies in `box`. Returns its id. */
export function addComment(
  file: MaterialFile,
  box: { x: number; y: number; width: number; height: number },
  text: string,
): AddedNode {
  const graph = graphOf(file)
  const id = freeCommentId(graph)
  const comment: GraphComment = {
    id,
    text,
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  }
  return { file: { ...file, graph: { ...graph, comments: [...commentsOf(graph), comment] } }, id }
}

/** A comment box's text, frame or tint changed. */
export function setComment(
  file: MaterialFile,
  id: string,
  change: Partial<Omit<GraphComment, 'id'>>,
): MaterialFile {
  const graph = graphOf(file)
  if (!commentsOf(graph).some(one => one.id === id)) throw new Error(`No comment "${id}"`)
  return {
    ...file,
    graph: {
      ...graph,
      comments: commentsOf(graph).map(one =>
        one.id === id ? GraphCommentShape.parse({ ...one, ...change }) : one,
      ),
    },
  }
}

/** Nodes and comment boxes copied out of a graph, with the wires between them alone. */
export type GraphClip = { nodes: GraphNodeDoc[]; comments: GraphComment[] }

/** What a copy of `ids` takes: those nodes and comments, a wire from outside them let go. */
export function copyNodes(file: MaterialFile, ids: readonly string[]): GraphClip {
  const graph = graphOf(file)
  for (const id of ids) heldIn(graph, id)
  const picked = new Set(ids)
  const nodes = graph.nodes
    .filter(node => picked.has(node.id))
    .map(node => ({ ...node, inputs: pinsKept(node.inputs, pin => picked.has(pin.node)) }))
  return { nodes, comments: commentsOf(graph).filter(one => picked.has(one.id)) }
}

/**
 * A clip laid into the graph `offset` away from where it was copied, each node and comment under
 * a new id, its own wires kept. Returns the new ids, nodes first.
 */
export function pasteNodes(
  file: MaterialFile,
  clip: GraphClip,
  offset: { x: number; y: number },
): { file: MaterialFile; ids: string[] } {
  let graph = graphOf(file)
  const renamed = new Map<string, string>()
  for (const node of clip.nodes) {
    const id = freeNodeId(graph)
    renamed.set(node.id, id)
    graph = { ...graph, nodes: [...graph.nodes, { ...node, id }] }
  }
  const nodes = graph.nodes.map(node => {
    if (![...renamed.values()].includes(node.id)) return node
    return {
      ...node,
      x: Math.round(node.x + offset.x),
      y: Math.round(node.y + offset.y),
      inputs: Object.fromEntries(
        Object.entries(node.inputs).flatMap(([input, pin]) => {
          const source = renamed.get(pin.node)
          return source ? [[input, { ...pin, node: source }]] : []
        }),
      ),
    }
  })
  graph = { ...graph, nodes }
  const commentIds: string[] = []
  for (const comment of clip.comments) {
    const id = freeCommentId(graph)
    commentIds.push(id)
    const moved = { ...comment, id, x: comment.x + offset.x, y: comment.y + offset.y }
    graph = { ...graph, comments: [...commentsOf(graph), moved] }
  }
  return { file: { ...file, graph }, ids: [...renamed.values(), ...commentIds] }
}

/**
 * A plain material given the starting graph of a new material: its colour, roughness and
 * metalness as three parameters wired into the outputs, so it draws as it did and an instance can
 * already change each one.
 */
export function withStarterGraph(file: MaterialFile, table: MaterialNodeTable): MaterialFile {
  if (file.graph) return file
  const [r, g, b] = linearRgbOf(file.surface.color)
  let next: MaterialFile = { ...file, graph: EMPTY_GRAPH }
  const place = (kind: string, y: number, props: Record<string, NodeProp>) => {
    const added = addNode(next, table, kind, { x: 40, y }, props)
    next = added.file
    return added.id
  }
  const color = place('vectorParameter', 40, { name: 'BaseColor', value: [r, g, b, 1] })
  // A light function reads its emission alone: the colour is what it lets through.
  const lit = file.domain !== 'lightFunction'
  next = connect(
    next,
    table,
    { node: color, output: 0 },
    { output: lit ? 'baseColor' : 'emissive' },
  )
  if (!lit) return next
  const roughness = place('scalarParameter', 220, {
    name: 'Roughness',
    value: file.surface.roughness,
  })
  const metallic = place('scalarParameter', 320, {
    name: 'Metallic',
    value: file.surface.metalness,
  })
  next = connect(next, table, { node: roughness, output: 0 }, { output: 'roughness' })
  return connect(next, table, { node: metallic, output: 0 }, { output: 'metallic' })
}
