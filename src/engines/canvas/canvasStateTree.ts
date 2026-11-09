import { clamp } from '@shared/numeric'
import type { CanvasState, GroupLayer, Layer } from './canvasLayers'

export function isGroup(layer: Layer): layer is GroupLayer {
  return layer.kind === 'group'
}
/**
 * Every layer of the stack, groups included, depth first and bottom first. Groups nest, so no
 * caller may assume `state.layers` is the whole document.
 */
export function allLayers(layers: readonly Layer[]): Layer[] {
  return layers.flatMap(layer => (isGroup(layer) ? [layer, ...allLayers(layer.children)] : [layer]))
}

/** The layers drawn, in the same order: a hidden group hides everything it holds. */
export function shownLayers(layers: readonly Layer[]): Layer[] {
  return layers.flatMap(layer =>
    !layer.visible ? [] : isGroup(layer) ? [layer, ...shownLayers(layer.children)] : [layer],
  )
}

export function layerById(state: Pick<CanvasState, 'layers'>, id: string | null): Layer | null {
  if (id === null) return null
  return allLayers(state.layers).find(layer => layer.id === id) ?? null
}

/**
 * The layers sharing a parent with `id`, rebuilt by `change`. Grouping made every neighbour
 * operation — reorder, merge down, duplicate — a question about one level of the tree, not about
 * `state.layers`, which is only the root.
 *
 * Returns the tree unchanged when nothing carries that id.
 */
export function updateSiblings(
  layers: readonly Layer[],
  id: string,
  change: (siblings: readonly Layer[], index: number) => Layer[],
): Layer[] {
  const index = layers.findIndex(layer => layer.id === id)
  if (index >= 0) return change(layers, index)

  return layers.map(layer =>
    isGroup(layer) ? { ...layer, children: updateSiblings(layer.children, id, change) } : layer,
  )
}

/**
 * Whether the stack would still hold something to paint on once `layer` leaves it — its whole
 * subtree, for a group.
 *
 * Counting the paintable layers of the document is not enough, and that is the trap this exists
 * for: a folder holding every pixel layer answers "two paintable" while deleting it empties the
 * document. `deserializeCanvas` reads an empty stack back as `DEFAULT_CANVAS`, silently resetting
 * the size, the colour mode and the bit depth of the picture.
 *
 * Read from both sides on purpose: `removeLayer` refuses the command, and the panel greys the
 * button and the menu row rather than offering a gesture that would do nothing.
 */
export function canRemoveLayer(layers: readonly Layer[], layer: Layer): boolean {
  return canRemoveLayers(layers, [layer])
}

/** The same for several layers leaving together: what stays must still hold one to paint on. */
export function canRemoveLayers(layers: readonly Layer[], leavers: readonly Layer[]): boolean {
  const leaving = new Set(allLayers(leavers).map(one => one.id))

  return allLayers(layers).some(one => !isGroup(one) && !leaving.has(one.id))
}

/**
 * The layers named, bottom first as they are drawn, leaving out any inside a group named with
 * them: the group carries it already, and acting on both would act on it twice.
 */
export function pickedInOrder(state: Pick<CanvasState, 'layers'>, ids: readonly string[]): Layer[] {
  const wanted = new Set(ids)
  const picked: Layer[] = []
  const walk = (layers: readonly Layer[]): void => {
    for (const layer of layers) {
      if (wanted.has(layer.id)) picked.push(layer)
      else if (isGroup(layer)) walk(layer.children)
    }
  }
  walk(state.layers)
  return picked
}

/** The level a layer hangs in: its group (null at the top of the stack) and the layers beside it. */
export function levelHolding(
  layers: readonly Layer[],
  id: string,
  parentId: string | null = null,
): { parentId: string | null; siblings: readonly Layer[] } | null {
  if (layers.some(layer => layer.id === id)) return { parentId, siblings: layers }
  for (const layer of layers) {
    if (!isGroup(layer)) continue
    const found = levelHolding(layer.children, id, layer.id)
    if (found) return found
  }
  return null
}

/** The group `id` sits in, or null at the root of the stack (or when no layer has that id). */
export const parentIdOf = (state: Pick<CanvasState, 'layers'>, id: string): string | null =>
  levelHolding(state.layers, id)?.parentId ?? null

/**
 * Whether a layer may hang at that level: under a GROUP, never under itself, and never under one
 * of its own descendants — the last would cut the branch out of the tree.
 *
 * Read from both sides like `canRemoveLayer`: `moveBlock` refuses the command by handing the state
 * back untouched, and a caller that cannot tell that apart from a move reports every miss as done.
 */
export function canMoveLayer(state: CanvasState, id: string, parentId: string | null): boolean {
  const layer = layerById(state, id)
  if (!layer) return false
  if (parentId === null) return true
  if (parentId === id) return false

  const parent = layerById(state, parentId)
  if (!parent || !isGroup(parent)) return false

  return !(isGroup(layer) && allLayers(layer.children).some(child => child.id === parentId))
}

/**
 * The layer directly under `id` at its own level — what `mergeDown` merges into. Within the level,
 * never through the wall of the group it sits in, exactly as the command reads it.
 *
 * `null` when it is the bottom of its level, or when nothing carries that id: there is nothing to
 * merge into, and the caller has to offer nothing rather than a menu entry that does nothing.
 */
export function layerBelow(layers: readonly Layer[], id: string): Layer | null {
  const index = layers.findIndex(layer => layer.id === id)
  if (index >= 0) return layers[index - 1] ?? null

  for (const layer of layers) {
    if (!isGroup(layer)) continue
    const found = layerBelow(layer.children, id)
    if (found) return found
  }
  return null
}

/**
 * Rebuilds the tree with one layer replaced, wherever it sits. `null` removes it. A group nothing
 * under it changed is handed back as it was, so a row of the Layers panel that shows it is not
 * drawn again for an edit elsewhere.
 */
export function mapLayers(
  layers: readonly Layer[],
  change: (layer: Layer) => Layer | null,
): Layer[] {
  const next: Layer[] = []
  for (const layer of layers) {
    const changed = change(layer)
    if (changed === null) continue
    if (!isGroup(changed)) {
      next.push(changed)
      continue
    }
    const children = mapLayers(changed.children, change)
    const same =
      children.length === changed.children.length &&
      children.every((child, at) => child === changed.children[at])
    next.push(same ? changed : { ...changed, children })
  }
  return next
}

/** The state with the layer `id` changed, wherever it sits; `undefined` from `change` keeps it. */
export function mapLayer(
  state: CanvasState,
  id: string,
  change: (layer: Layer) => Layer | undefined,
): CanvasState {
  return {
    ...state,
    layers: mapLayers(state.layers, layer => (layer.id === id ? (change(layer) ?? layer) : layer)),
  }
}

export function clampOpacity(value: number): number {
  if (Number.isNaN(value)) return 1
  return clamp(value, 0, 1)
}

export function serializeCanvas(state: CanvasState): string {
  return JSON.stringify(state)
}
