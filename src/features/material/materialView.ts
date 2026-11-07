import { create } from 'zustand'

/**
 * How each material's graph is being looked at — its pan and zoom, the nodes picked — session
 * state, as ADS keeps a material's inspected channel: nothing of it is the file's, and no ⌘Z
 * reaches it. The selection is what Details shows: the node clicked.
 */
type GraphView = {
  x: number
  y: number
  zoom: number
  selected: readonly string[]
  /** Node previews: each node draws its value on a square. */
  previews: boolean
  /** A node kind the Palette asks the canvas to place in the middle of what it shows. */
  place: { kind: string; ask: number } | null
}

const NEW_GRAPH_VIEW: GraphView = {
  x: 40,
  y: 40,
  zoom: 1,
  selected: [],
  previews: false,
  place: null,
}

export const useMaterialViews = create<Record<string, GraphView>>(() => ({}))

export const graphViewOf = (views: Record<string, GraphView>, path: string): GraphView =>
  views[path] ?? NEW_GRAPH_VIEW

export function patchGraphView(path: string, patch: Partial<GraphView>): void {
  useMaterialViews.setState(views => ({ [path]: { ...graphViewOf(views, path), ...patch } }))
}

/**
 * Asks the graph's canvas for a node of `kind` in the middle of what it shows: the Palette panel
 * stands apart from the canvas, which alone knows its size, and places it through
 * `material.addNode` as any other.
 */
export function placeInGraph(path: string, kind: string): void {
  useMaterialViews.setState(views => {
    const view = graphViewOf(views, path)
    return { [path]: { ...view, place: { kind, ask: (view.place?.ask ?? 0) + 1 } } }
  })
}
