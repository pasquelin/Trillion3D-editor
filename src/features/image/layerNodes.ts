import {
  adjustmentsOf,
  isGroup,
  layerById,
  wearsStyles,
  type CanvasState,
  type Layer,
  type LayerAdjustment,
  type LayerStyle,
  type LayerStyleKind,
} from '@/engines/canvas/canvasState'
import { heldStyles } from '@/engines/canvas/layerStyles'
import type { PartPick } from '@/stores/canvasViews'

/**
 * Something a layer carries that the Layers panel lists as a row under it, apart from a group's
 * layers: its styles and its adjustments. One shape for every such part, so each kind lists, picks
 * and shows its eye the same way.
 */
export type LayerPart =
  | { kind: 'adjustment'; adjustment: LayerAdjustment }
  | { kind: 'style'; style: LayerStyleKind; settings: LayerStyle }

/** A layer as the tree walks it: `Tree` reads `id` and `parentId`, the row reads the layer. */
export type LayerNode = {
  id: string
  /** `null` at the root of the stack. */
  parentId: string | null
  layer: Layer
  /** The part of `layer` this row stands for; absent, the row is the layer itself. */
  part?: LayerPart
}

/** What picks a part: its kind and its id among its layer's — a style's kind, an adjustment's id. */
export const pickOf = (part: LayerPart): PartPick =>
  part.kind === 'style'
    ? { kind: 'style', id: part.style }
    : { kind: 'adjustment', id: part.adjustment.id }

/** The row id of a part: apart from every layer's, whose ids carry no `::`. */
const partNodeId = (layerId: string, part: LayerPart): string => {
  const { kind, id } = pickOf(part)
  return `${layerId}::${kind}:${id}`
}

/**
 * The stack as one flat list, top of the list first — what the eye sees on top is what the hand
 * reaches first, and every editor lays it out that way. The state stores it the other way round,
 * bottom first, because that is the order it is drawn in. `parts`: each layer's styles and
 * adjustments too, as rows under it before a group's layers — the Layers panel's list.
 *
 * Folding is not decided here: a layer keeps its fold (`folded`) and `Tree` hides the subtree,
 * so the same list serves whether a group is open or shut.
 */
export function layerNodes(
  layers: readonly Layer[],
  parentId: string | null = null,
  parts = false,
): LayerNode[] {
  const nodes: LayerNode[] = []

  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]
    if (!layer) continue

    nodes.push({ id: layer.id, parentId, layer })
    if (parts) nodes.push(...partNodes(layer))
    if (isGroup(layer)) nodes.push(...layerNodes(layer.children, layer.id, parts))
  }

  return nodes
}

/**
 * A layer's parts as rows under it, top first like the stack — the last drawn first: its styles,
 * drawn from what its adjustments leave, in Photoshop's list order, then its adjustments, the last
 * to grade first.
 */
function partNodes(layer: Layer): LayerNode[] {
  const parts: LayerPart[] = [
    ...stylesListed(layer).map(([style, settings]): LayerPart => ({
      kind: 'style',
      style,
      settings,
    })),
    ...adjustmentsOf(layer)
      .toReversed()
      .map((adjustment): LayerPart => ({ kind: 'adjustment', adjustment })),
  ]
  return parts.map(part => ({ id: partNodeId(layer.id, part), parentId: layer.id, layer, part }))
}

/** What a search of the Layers panel keeps of its rows, and the groups it shows open. */
export type SearchedLayers = { nodes: LayerNode[]; opened: ReadonlySet<string> }

/**
 * The rows a search of the Layers panel keeps — Photoshop's filter by name, the Outliner's search:
 * every layer whose name holds `term`, whatever its case, its styles and adjustments with it, and
 * the groups above it, which `opened` lists: shown open while the search stands, so a match inside
 * a folded group is seen, its fold left as it is.
 */
export function searchedLayers(
  nodes: readonly LayerNode[],
  term: string,
  language: string,
): SearchedLayers {
  const wanted = term.toLocaleLowerCase(language)
  const byId = new Map(nodes.map(node => [node.id, node]))
  const matched = new Set<string>()
  const opened = new Set<string>()
  for (const node of nodes) {
    if (node.part || !node.layer.name.toLocaleLowerCase(language).includes(wanted)) continue
    matched.add(node.id)
    // Each group once: one already opened has every group above it opened too.
    for (
      let up = node.parentId;
      up !== null && !opened.has(up);
      up = byId.get(up)?.parentId ?? null
    )
      opened.add(up)
  }
  const kept = (node: LayerNode) =>
    node.part ? matched.has(node.layer.id) : matched.has(node.id) || opened.has(node.id)
  return { nodes: nodes.filter(kept), opened }
}

/** The styles listed under a layer: none on one that wears none (`wearsStyles`). */
const stylesListed = (layer: Layer) => (wearsStyles(layer) ? heldStyles(layer.styles) : [])

/**
 * The index `image.moveAdjustment` takes, from the one the list reports for an adjustment dropped
 * among its layer's: the two count from opposite ends, the list's leaves the moved one out, and
 * counts the styles listed above the adjustments.
 */
export function partIndex(layer: Layer, index: number): number {
  const among = index - stylesListed(layer).length
  return Math.max(0, adjustmentsOf(layer).length - 1 - among)
}

/**
 * The index `moveBlock` takes, from the one the list reports. The two count from opposite ends —
 * the list runs top first, the state bottom first — so a drop at the top of a level lands at the
 * end of it, and the arithmetic is the whole reason this is a function with a test rather than a
 * line inside a drop handler.
 *
 * `index` counts the target level once every moved layer has left it, which is what `Tree`
 * reports, and which is also what `moveBlock` expects: the two ends agree, and only the direction
 * flips.
 */
export function stackIndex(
  state: Pick<CanvasState, 'layers'>,
  movedIds: readonly string[],
  parentId: string | null,
  index: number,
): number {
  const level = levelOf(state, parentId)
  const moved = new Set(movedIds)
  const size = level.filter(layer => !moved.has(layer.id)).length
  // A group's adjustments are listed above its layers: the list counts them, the stack does not.
  const parent = parentId === null ? null : layerById(state, parentId)
  const parts = parent ? adjustmentsOf(parent).length : 0

  return Math.max(0, size - Math.max(0, index - parts))
}

/**
 * Where `movedId` sits in that level today, or `null` when it lives somewhere else — which is
 * how a drop that changes nothing is told from one that moves something.
 *
 * A command that rebuilds the stack into an identical stack still takes a place in the history,
 * and the ⌘Z that follows appears to do nothing at all.
 */
export function levelIndexOf(
  state: Pick<CanvasState, 'layers'>,
  movedId: string,
  parentId: string | null,
): number | null {
  const at = levelOf(state, parentId).findIndex(layer => layer.id === movedId)
  return at < 0 ? null : at
}

function levelOf(state: Pick<CanvasState, 'layers'>, parentId: string | null): readonly Layer[] {
  if (parentId === null) return state.layers

  const parent = layerById(state, parentId)
  return parent !== null && isGroup(parent) ? parent.children : []
}

/** How many layers share a level of the stack: what an index into it runs up to. */
export function levelSize(state: Pick<CanvasState, 'layers'>, parentId: string | null): number {
  return levelOf(state, parentId).length
}
