import type { BlendMode, MaterialFile, NodeProp } from '@/model/materialAsset'
import { resolveGraph, TEXTURE_NODES, type GraphFault } from '@/runtime/materialGraph'
import { editorUrl } from './loadEngine'

/**
 * A material's graph checked by the engine's own compiler (`public/engine/material-check.js`,
 * bundled by `scripts/engine-material-graph.ts`): a missing input, a type error, a node the domain
 * has no value for, named on the node it is about, before any world draws the material. Only the
 * nodes the outputs reach are checked, switches resolved, as built.
 */

type CheckNode = {
  kind: string
  props: Record<string, NodeProp>
  inputs: Record<string, { node: number; output: number }>
  texture: boolean
}
type CheckData = {
  domain: string
  nodes: CheckNode[]
  outputs: Record<string, { node: number; output: number }>
  blend: 'opaque' | 'mask' | 'blend'
  lit: boolean
}
type CheckFault = { node: number | null; output: string | null; message: string }
type Checker = { checkGraph: (data: CheckData) => CheckFault[] }

let loading: Promise<Checker> | null = null

function checker(): Promise<Checker> {
  // The module the build script bundles exports `checkGraph` alone.
  loading ??= import(/* @vite-ignore */ editorUrl('engine/material-check.js')) as Promise<Checker>
  loading.catch(() => {
    loading = null
  })
  return loading
}

/** How the engine's passes read a blend mode: opaque, cut by its mask, or mixed. */
const blendOf = (mode: BlendMode): CheckData['blend'] =>
  mode === 'opaque' ? 'opaque' : mode === 'masked' ? 'mask' : 'blend'

/** The faults the engine finds in a material's graph, on the editor's nodes; none without one. */
export async function checkMaterial(file: MaterialFile): Promise<GraphFault[]> {
  if (!file.graph) return []
  const resolved = resolveGraph(file.graph)
  const rankOf = new Map(resolved.nodes.map((node, rank) => [node.id, rank]))
  const pinOf = (pin: { node: string; output: number }) => ({
    node: rankOf.get(pin.node) ?? -1,
    output: pin.output,
  })
  const data: CheckData = {
    domain: file.domain,
    nodes: resolved.nodes.map(node => ({
      kind: node.kind,
      props: node.props,
      inputs: Object.fromEntries(
        Object.entries(resolved.inputs.get(node.id) ?? {}).map(([name, pin]) => [name, pinOf(pin)]),
      ),
      texture: TEXTURE_NODES.has(node.kind) && Boolean(node.texture),
    })),
    outputs: Object.fromEntries(
      Object.entries(resolved.outputs).map(([name, pin]) => [name, pinOf(pin)]),
    ),
    blend: blendOf(file.properties.blendMode),
    lit: file.surface.kind !== 'basic',
  }
  const faults = (await checker()).checkGraph(data)
  return [
    ...resolved.faults,
    ...faults.map(fault => ({
      node: fault.node === null ? null : (resolved.nodes[fault.node]?.id ?? null),
      output: fault.output,
      message: fault.message,
    })),
  ]
}
