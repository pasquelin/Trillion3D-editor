import { cachedOn } from '@/engines/core/cachedOn'
import {
  newMaterial,
  type GraphNodeDoc,
  type MaterialAsset,
  type MaterialFile,
  type MaterialFunctionFile,
  type MaterialGraphDoc,
} from './materialAsset'
import { withStarterGraph } from './materialGraphEdits'
import type { MaterialNodeTable } from './materialNodeTable'

/**
 * What the engine draws of a material file: the part whose change builds its wearers again
 * (`materialLive.ts`) and draws a node's preview again (`useNodePreviews.ts`). Where a node sits,
 * the comment boxes, the material node's place, the Group a parameter is listed under, the pins a
 * call last named (the build reads the function's own), the preview's settings and a function's
 * description are the editor's alone.
 */

/** A node as the engine reads it. */
export const drawnNode = ({ x: _x, y: _y, group: _g, pins: _p, ...drawn }: GraphNodeDoc) => drawn

const drawnGraph = (graph: MaterialGraphDoc | undefined) =>
  graph && { nodes: graph.nodes.map(drawnNode), outputs: graph.outputs }

function drawnPartOf(asset: MaterialAsset) {
  if (asset.type === 'instance') {
    const { parent, overrides, properties } = asset
    return { type: asset.type, parent, overrides, properties }
  }
  if (asset.type === 'function') return { type: asset.type, graph: drawnGraph(asset.graph) }
  const { domain, properties, surface, graph } = asset
  return { type: asset.type, domain, properties, surface, graph: drawnGraph(graph) }
}

/** Kept per file read: a store write hands every held file again, most of them unchanged. */
const keys = new WeakMap<MaterialAsset, string>()

/** `asset`'s drawn part as one key: equal for two files the engine draws alike. */
export function drawnKeyOf(asset: MaterialAsset): string {
  return cachedOn(keys, asset, () => JSON.stringify(drawnPartOf(asset)))
}

/** A material as the canvas and the graph edits read it: with its graph. */
export type GraphedMaterial = MaterialFile & { graph: MaterialGraphDoc }

const graphed = (file: MaterialFile): file is GraphedMaterial => file.graph !== undefined

/**
 * A function's graph as a material holds it: how its canvas draws it, its edits change it and its
 * nodes are copied — its output nodes standing for the material's node.
 */
export const functionAsMaterial = (fn: MaterialFunctionFile): GraphedMaterial => ({
  ...newMaterial(),
  graph: fn.graph,
})

/** The graph each file is drawn as, kept per file read so the canvas keeps its nodes' props. */
const shown = new WeakMap<MaterialFile | MaterialFunctionFile, GraphedMaterial>()

/**
 * The graph the editor draws a file as, and every graph edit works on (`editGraph`): a material
 * without one is drawn as the starting graph its first graph edit writes (`withStarterGraph`, the
 * same ids and places), so the author opens a material onto its whole graph and Details finds the
 * node picked on it; the file stays as it is until that edit. A function's graph is drawn as a
 * material's, its output nodes standing for the material node.
 */
export function shownGraph(
  file: MaterialFile | MaterialFunctionFile,
  table: MaterialNodeTable,
): GraphedMaterial {
  if (file.type === 'material' && graphed(file)) return file
  return cachedOn(shown, file, () =>
    file.type === 'function'
      ? functionAsMaterial(file)
      : // `as`: its edits are typed on any file, and this one has just been given its graph.
        (withStarterGraph(file, table) as GraphedMaterial),
  )
}
