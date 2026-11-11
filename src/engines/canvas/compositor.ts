import { adjustmentsOf, allLayers, isGroup, showsAdjustments, type Layer } from './canvasState'
import { hasStyles } from './layerStyles'

/**
 * What the engine has to build, as plain data: one node per layer, groups nesting.
 *
 * It answers the questions a stack asks before a single texture is touched — which sprite cuts
 * which, which container holds which group — so they can be tested without a GPU.
 */
export type CompositeNode =
  | {
      kind: 'surface'
      id: string
      /** The layer whose alpha cuts this one out, or `null` when nothing does. */
      clippedBy: string | null
      /** The layer whose mask texture this one carries. Today always itself. */
      maskedBy: string | null
      /** Whether that mask hides anything: unticking the box keeps its pixels on the GPU. */
      maskEnabled: boolean
      /** Whether it is drawn in a node of its own (`drawnApart`, `attachSurface`). */
      apart: boolean
      /**
       * Whether it draws styles: the tree then shows its look (`LayerStyler`), its pixels with what
       * is drawn around them, its mask already cut in, rather than its pixels under their mask.
       */
      styled: boolean
    }
  | { kind: 'group'; id: string; children: CompositeNode[] }
  /**
   * A grading pass over what it covers. Photoshop's rule: everything below it in its parent, or,
   * clipped, its clipping group — the base and every layer clipped onto it under the grading —
   * so `children` is what the filter wraps, not what the layer contains.
   */
  | { kind: 'adjust'; id: string; children: CompositeNode[] }

/**
 * Where a layer's mask lives among the surfaces. One namespace for both, so an undo patch filed
 * under a key finds its way back without knowing which of the two it recorded.
 */
const MASK_SUFFIX = ':mask'

export function maskKey(layerId: string): string {
  return `${layerId}${MASK_SUFFIX}`
}

/** Whether a surface key names a mask rather than a layer's own pixels. */
export function isMaskKey(key: string): boolean {
  return key.endsWith(MASK_SUFFIX)
}

/** The layer wearing the mask a mask key names. */
export const maskWearer = (key: string): string => key.slice(0, -MASK_SUFFIX.length)

/** The layer a surface key is one of: the layer wearing a mask, or the layer itself. */
export const surfaceLayer = (key: string): string => (isMaskKey(key) ? maskWearer(key) : key)

/**
 * The surfaces `layer` holds: its own, and its mask's — by its presence, not `enabled`: unticking
 * the box hides a mask, it does not erase it.
 */
export const surfaceKeysOf = (layer: Layer): string[] =>
  layer.mask ? [layer.id, maskKey(layer.id)] : [layer.id]

/**
 * Whether a layer that draws is drawn in a node of its own, its sprite laid normal inside, which
 * carries its mask, its adjustments and its blend as passes, the blend last, over the stack: an
 * adjustment of it shows, or its blend is not normal while its mask or its clip cuts it. Pixi lays
 * a cut in a pass of its own, and a sprite's blend inside a pass reads the pass's empty texture,
 * not the stack. A plain layer keeps the cheap path: its sprite blends itself. A styled layer
 * shows its look, which holds its mask and its adjustments already (`LayerStyler`): only a clip
 * under a blend other than normal is left to its node.
 */
export function drawnApart(layer: Layer): boolean {
  if (isGroup(layer) || layer.kind === 'adjustment') return false
  if (hasStyles(layer)) return layer.blend !== 'normal' && layer.clipped
  if (showsAdjustments(layer)) return true
  return layer.blend !== 'normal' && (layer.mask?.enabled === true || layer.clipped)
}

/** Bottom first, like the stack itself: the last node is the one the eye sees on top. */
export function composite(layers: readonly Layer[]): CompositeNode[] {
  let base: string | null = null
  // Where the clipping group on top of the level starts: its base's node, everything after it
  // clipped onto it. Taking the last node alone graded a layer clipped onto the base without the
  // base under it.
  let group = 0
  const nodes: CompositeNode[] = []
  for (const layer of layers) {
    if (layer.kind === 'adjustment') {
      // Unclipped, it covers the whole level, and its pass becomes what a clipped one wraps next.
      if (!layer.clipped) group = 0
      // The pass takes the place of what it covers: a chain of clipped gradings nests, each one
      // over the previous, and none reaches past the base.
      const covered = nodes.splice(group)
      if (covered.length > 0) nodes.push({ kind: 'adjust', id: layer.id, children: covered })
      continue
    }

    if (!layer.clipped) group = nodes.length

    if (isGroup(layer)) {
      if (!layer.clipped) base = layer.id
      nodes.push({ kind: 'group', id: layer.id, children: composite(layer.children) })
      continue
    }

    const clippedBy = layer.clipped ? base : null
    if (!layer.clipped) base = layer.id

    nodes.push({
      kind: 'surface',
      id: layer.id,
      clippedBy,
      maskedBy: layer.mask ? layer.id : null,
      maskEnabled: layer.mask?.enabled === true,
      apart: drawnApart(layer),
      styled: hasStyles(layer),
    })
  }
  return nodes
}

/**
 * What a group does to what it holds besides its adjustments, as a link of `lookChains`: hidden,
 * faded, blended, masked, isolated. A group doing none of it — a new one — adds nothing.
 */
export function groupLook(group: Layer): string {
  const isolated = isGroup(group) && group.isolation === 'isolate'
  const look = [
    group.visible ? '' : 'hidden',
    group.opacity === 1 ? '' : `opacity ${group.opacity}`,
    group.blend === 'normal' ? '' : group.blend,
    group.mask?.enabled ? 'mask' : '',
    isolated ? 'isolate' : '',
  ].filter(one => one !== '')
  return look.length === 0 ? '' : `${group.id}[${look.join(',')}]|`
}

/**
 * What each layer with pixels of its own is seen through, by id, innermost first, read off the
 * tree the engine draws (`composite`) so the two never part: the base it is clipped to, each shown
 * grading pass over it — an adjustment layer of the old kind over its level or, clipped, over its
 * clipping group alone — and each group holding it, by its shown adjustments and what else it
 * does to them (`groupLook`). A merge, a group or an ungroup that changes one changes how that
 * layer is seen. One walk.
 */
export function lookChains(layers: readonly Layer[]): Map<string, string> {
  const byId = new Map(allLayers(layers).map(layer => [layer.id, layer]))
  const chains = new Map<string, string>()
  const walk = (nodes: readonly CompositeNode[], outer: string): void => {
    for (const node of nodes) {
      const layer = byId.get(node.id)
      if (node.kind === 'surface')
        chains.set(node.id, (node.clippedBy === null ? '' : clipLink(node.clippedBy)) + outer)
      else if (node.kind === 'adjust')
        walk(node.children, layer?.visible ? `${node.id}|${outer}` : outer)
      else {
        const own = layer ? adjustmentsOf(layer).filter(one => one.visible) : []
        const look = layer ? groupLook(layer) : ''
        walk(node.children, `${own.map(one => `${node.id}/${one.id}|`).join('')}${look}${outer}`)
      }
    }
  }
  walk(composite(layers), '')
  return chains
}

/** The link of `lookChains` a layer clipped to `baseId` starts with. */
export const clipLink = (baseId: string): string => `clip ${baseId}|`

/** The base each clipped layer is cut to, by id, as the engine draws it (`composite`). */
export function clipBases(layers: readonly Layer[]): Map<string, string> {
  const bases = new Map<string, string>()
  const walk = (nodes: readonly CompositeNode[]): void => {
    for (const node of nodes)
      if (node.kind !== 'surface') walk(node.children)
      else if (node.clippedBy !== null) bases.set(node.id, node.clippedBy)
  }
  walk(composite(layers))
  return bases
}

/**
 * Everything the built tree depends on, as one string. A state that leaves it unchanged — a layer
 * being dragged, a guide being laid — must not cost a rebuild of the whole document.
 */
export function placement(nodes: readonly CompositeNode[]): string {
  return nodes
    .map(node =>
      node.kind === 'surface'
        ? `${node.id}:${node.clippedBy ?? ''}:${node.maskedBy ?? ''}${node.maskEnabled ? '!' : ''}${node.apart ? '%' : ''}${node.styled ? '*' : ''}`
        : `${node.id}${node.kind === 'adjust' ? '~' : ''}(${placement(node.children)})`,
    )
    .join(' ')
}
