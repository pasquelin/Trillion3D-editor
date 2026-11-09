import { clamp } from '@shared/numeric'
import { commandId, type Command } from '@/core/history'
import { sameSize, type Point, type Size } from '../core/geometry'
import { anchoredAt, applyTo, layerMatrix, levelMatrix, levelOf, rehung } from './layerSpace'
import { scaledStyles } from './layerStyles'
import { reframed } from './reframe'
import { clipBases, clipLink, groupLook, lookChains } from './compositor'
import { coveredBy } from './tiles'
import { mapSubpaths } from './vectorPath'
import {
  allLayers,
  canMoveLayer,
  carrying,
  DEFAULT_CANVAS,
  folded,
  folds,
  groupLayer,
  isGroup,
  isRedrawn,
  keptByMerge,
  layerBelow,
  layerById,
  levelHolding,
  mapLayers,
  parentIdOf,
  pickedInOrder,
  pixelLayer,
  showsAdjustments,
  shownLayers,
  sided,
  updateSiblings,
  type CanvasState,
  type Guide,
  type Layer,
  type Rect,
  type Slice,
  type Transform,
  type VectorPath,
} from './canvasState'

/**
 * A layer edit, on the same Command model as the scene ones, which `@/core/history` runs — generic
 * and shared, never duplicated per engine. Its rule (`refuses`) is read as the edit is asked, and
 * again at every apply on the state that apply is handed — once per state —: a redo or a jump in
 * the history, which never asks `refuses`, refused there, is not done (`failed`). Undone, it gives
 * the stack back as it was, with what was written outside the history since kept (`kept`).
 */
export function restructure(
  id: string,
  change: (state: CanvasState) => CanvasState,
  refuses?: (state: CanvasState) => boolean,
): Command<CanvasState> {
  let before: CanvasState | null = null
  let after: CanvasState | null = null
  let failed = false
  // The rule's answer for the last state asked about: `run` asks, then applies on the same state.
  let asked: { state: CanvasState; refused: boolean } | null = null
  const refused =
    refuses &&
    ((state: CanvasState): boolean => {
      if (asked?.state !== state) asked = { state, refused: refuses(state) }
      return asked.refused
    })

  return {
    id,
    apply: state => {
      before = state
      failed = refused?.(state) === true
      after = failed ? state : change(state)
      return after
    },
    revert: state => (before && after ? kept(before, after, state) : DEFAULT_CANVAS),
    refuses: refused,
    failed: refused && (() => failed),
  }
}

/**
 * `before`, the stack the step was applied on, with what was written outside the history since it
 * returned `after` — `now` armed another layer, folded or opened one (`selectLayer`,
 * `collapseLayers`): kept as it stands, as `replaceField` keeps it. What the step itself armed or
 * folded goes back with it.
 */
function kept(before: CanvasState, after: CanvasState, now: CanvasState): CanvasState {
  let next = before
  for (const layer of allLayers(before.layers)) {
    const since = layerById(now, layer.id)
    const then = layerById(after, layer.id)
    if (!since || !then || !folds(layer) || !folds(since)) continue
    if (folded(since) !== folded(then) && folded(since) !== folded(layer))
      next = collapseLayers(next, new Set([layer.id]), folded(since))
  }
  const armed = now.activeLayerId
  const armedSince = armed !== after.activeLayerId && layerById(before, armed) !== null
  return armedSince && armed !== next.activeLayerId ? { ...next, activeLayerId: armed } : next
}

/**
 * Folds the groups of `ids` — their layers and their adjustments — and the other layers'
 * adjustments, or opens them, in one pass over the stack: a row's arrow, or the Layers panel's Fold
 * all. A layer already so, or with nothing under it, is left as it is: its row has nothing to draw
 * again; and with none to change, the state is handed back as it was, which no store writes again.
 * Adds no history entry, like the selection — though an undo of the edit before it does put the
 * fold back, since a command reverts the whole layer it patched.
 */
export function collapseLayers(
  state: CanvasState,
  ids: ReadonlySet<string>,
  collapsed: boolean,
): CanvasState {
  let changed = false
  const layers = mapLayers(state.layers, layer => {
    if (!ids.has(layer.id) || !folds(layer) || folded(layer) === collapsed) return layer
    changed = true
    if (isGroup(layer)) return { ...layer, collapsed }
    return carrying(layer, { adjustments: layer.adjustments, adjustmentsFolded: collapsed })
  })
  return changed ? { ...state, layers } : state
}

/**
 * Where a layer leaving with others lands back: its group (null at the top of the stack), and the
 * place `anchor` held there counted among the layers of that level that stay — what used to cover
 * it still does.
 */
function placeOf(
  state: CanvasState,
  anchor: Layer,
  leaving: ReadonlySet<string>,
): { parentId: string | null; index: number } {
  const level = levelHolding(state.layers, anchor.id)
  const siblings = level?.siblings ?? state.layers
  const below = siblings.slice(
    0,
    siblings.findIndex(layer => layer.id === anchor.id),
  )
  return {
    parentId: level?.parentId ?? null,
    index: below.filter(layer => !leaving.has(layer.id)).length,
  }
}

/** The stack without `leaving`, and `layers` put at `place`, bottom first as given. */
function placed(
  state: CanvasState,
  leaving: ReadonlySet<string>,
  layers: readonly Layer[],
  { parentId, index }: { parentId: string | null; index: number },
): Layer[] {
  const insert = (siblings: readonly Layer[]): Layer[] => {
    const next = [...siblings]
    // Clamped both ways: `splice` counts a negative index from the end, so a drop above the first
    // row would land at the top of the level instead of its bottom.
    next.splice(clamp(index, 0, next.length), 0, ...layers)
    return next
  }
  const without = mapLayers(state.layers, one => (leaving.has(one.id) ? null : one))
  if (parentId === null) return insert(without)
  return mapLayers(without, one =>
    one.id === parentId && isGroup(one) ? { ...one, children: insert(one.children) } : one,
  )
}

/**
 * `layer` as it will hang under `parentId`, still where it is seen: its transform takes over what
 * the groups it leaves did to it, and gives back what the ones it joins will (`rehung`).
 */
function hungUnder(state: CanvasState, layer: Layer, parentId: string | null): Layer {
  const box = { width: state.width, height: state.height }
  const to = levelMatrix(state.layers, parentId, box)
  const transform = rehung(layer.transform, levelOf(state, layer.id), to, box)
  return transform === layer.transform ? layer : { ...layer, transform }
}

/** Whether any of `members` cannot hang under `parentId` — itself, or one of its own groups. */
const strandedIn = (state: CanvasState, members: readonly Layer[], parentId: string | null) =>
  members.length === 0 || members.some(layer => !canMoveLayer(state, layer.id, parentId))

/**
 * Several layers moved as one block, in the order they are drawn, to `index` of the level of
 * `parentId` counted once they have all left it — what a drag of several rows drops.
 */
export function moveBlock(
  ids: readonly string[],
  parentId: string | null,
  index: number,
): Command<CanvasState> {
  return restructure(
    commandId('layer:move', ids),
    state => {
      const members = pickedInOrder(state, ids)
      const leaving = new Set(members.map(layer => layer.id))
      const moved = members.map(layer => hungUnder(state, layer, parentId))
      return { ...state, layers: placed(state, leaving, moved, { parentId, index }) }
    },
    state => strandedIn(state, pickedInOrder(state, ids), parentId),
  )
}

/** The named layers wrapped in a group where the topmost stood (`groupLayers`). */
function grouped(
  state: CanvasState,
  ids: readonly string[],
  groupId: string,
  name: string,
): CanvasState {
  const members = pickedInOrder(state, ids)
  const top = members.at(-1)
  if (!top) return state

  const leaving = new Set(members.map(layer => layer.id))
  const place = placeOf(state, top, leaving)
  // The new group is drawn as it stands, so each member keeps what its old groups did to it.
  const group = groupLayer(
    groupId,
    name,
    members.map(layer => hungUnder(state, layer, place.parentId)),
  )
  return {
    ...state,
    layers: placed(state, leaving, [group], place),
    // The topmost member, not the group: a group holds no pixels, so arming one leaves the
    // brush silently drawing nothing.
    activeLayerId: allLayers(members).findLast(layer => !isGroup(layer))?.id ?? null,
  }
}

/**
 * Wraps the named layers in a group, where the topmost of them stood — wherever each one hung,
 * as every image editor groups a selection. A layer inside a group named with it goes with that
 * group (`pickedInOrder`). Refused where it would change how a layer is seen (`groupRelooks`).
 */
export function groupLayers(
  ids: readonly string[],
  groupId: string,
  name: string,
): Command<CanvasState> {
  return restructure(
    `layer:group:${groupId}`,
    state => grouped(state, ids, groupId, name),
    state => groupRelooks(state, ids),
  )
}

/**
 * What a merge of `ids` takes, bottom first: the shown ones — each with every group it hangs in
 * shown too (`shownLayers`). A hidden one stays where it is, untouched: nothing unseen lands in
 * the result, nothing leaves the stack unseen.
 */
export function mergedOf(state: Pick<CanvasState, 'layers'>, ids: readonly string[]): Layer[] {
  const shown = new Set(shownLayers(state.layers))
  return pickedInOrder(state, ids).filter(layer => shown.has(layer))
}

/** The named layers made one, the bottom one kept where the topmost stood (`mergeLayers`). */
function merged(state: CanvasState, ids: readonly string[]): CanvasState {
  const members = mergedOf(state, ids)
  const [bottom] = members
  const top = members.at(-1)
  if (!bottom || !top || members.length < 2) return state

  const leaving = new Set(members.map(layer => layer.id))
  const place = placeOf(state, top, leaving)
  // Its whole look is in its pixels now, and the others' (`keptByMerge`).
  const kept = { ...keptByMerge(hungUnder(state, bottom, place.parentId)), name: top.name }
  return {
    ...state,
    layers: placed(state, leaving, [kept], place),
    activeLayerId: bottom.id,
  }
}

/**
 * Several layers made one — « Merge Layers »: the bottom one keeps its texture, which the engine
 * draws the others into (`mergeLayersKeeping`), and takes the topmost one's place and name — the
 * shown ones (`mergedOf`). Refused with fewer than two of them, or where it would change how a
 * layer is seen (`mergeRelooks`).
 */
export function mergeLayers(ids: readonly string[]): Command<CanvasState> {
  return restructure(
    commandId('layer:merge', ids),
    state => merged(state, ids),
    state => mergedOf(state, ids).length < 2 || mergeRelooks(state, ids),
  )
}

/** The group `id` dissolved, its children where it stood (`ungroupLayer`). */
function ungrouped(state: CanvasState, id: string): CanvasState {
  const group = layerById(state, id)
  if (!group || !isGroup(group)) return state

  // Out of the group, its children keep what it did to them: a moved group's offset, its turn.
  const parentId = parentIdOf(state, id)
  const freed = group.children.map(child => hungUnder(state, child, parentId))
  const layers = updateSiblings(state.layers, id, (siblings, index) => [
    ...siblings.slice(0, index),
    ...freed,
    ...siblings.slice(index + 1),
  ])
  const armed = allLayers(group.children).findLast(layer => !isGroup(layer))?.id
  return { ...state, layers, activeLayerId: armed ?? state.activeLayerId }
}

/**
 * Dissolves a group, leaving its children where it stood. Refused where that would change how a
 * layer is seen (`ungroupRelooks`): what the group does to what it composes — its adjustments,
 * its opacity, blend or mask, its being hidden — would stop, and an adjustment layer inside it
 * would grade the layers under the group too.
 */
export function ungroupLayer(id: string): Command<CanvasState> {
  return restructure(
    `layer:ungroup:${id}`,
    state => ungrouped(state, id),
    state => ungroupRelooks(state, id),
  )
}

/**
 * Whether anything in the stack makes how a layer is seen depend on where it hangs: a clip, a
 * shown adjustment layer of the old kind, a group that does something to what it holds
 * (`lookChains`). Without one no edit can change it, and the rules, read on every row a menu
 * shows, build no stack to compare.
 */
const seenThrough = (state: CanvasState): boolean =>
  allLayers(state.layers).some(layer => {
    if (layer.kind === 'adjustment') return layer.visible
    if (layer.clipped) return true
    return isGroup(layer) && (showsAdjustments(layer) || groupLook(layer) !== '')
  })

/**
 * Whether the stack going from `before` to `after` changes how a layer is seen: what it is seen
 * through, as the engine draws it (`lookChains`), is not what it was, for a layer still there or
 * one merged into `into` (`mergedIds`). A layer clipped on the one it is merged into is laid
 * clipped (`mergeInto`): its clip ends there. A layer moved by hand is the hand's choice; a merge,
 * a group or an ungroup only gathers or frees.
 */
function relooks(
  before: CanvasState,
  after: CanvasState,
  into?: { id: string; mergedIds: ReadonlySet<string> },
): boolean {
  const now = lookChains(after.layers)
  for (const [id, was] of lookChains(before.layers)) {
    const merged = into !== undefined && into.mergedIds.has(id)
    const kept = now.get(id) ?? (merged ? now.get(into.id) : undefined)
    const laidClipped = merged && was.startsWith(clipLink(into.id))
    const seen = laidClipped ? was.slice(clipLink(into.id).length) : was
    if (kept !== undefined && kept !== seen) return true
  }
  return false
}

/**
 * Whether merging `ids` changes how a layer is seen (`relooks`): each lands in the bottom one.
 * So does a merge into a masked layer another stays clipped on: the stage cuts that one by the
 * lower layer's own pixels, mask or not, and the merge cuts the mask into them (`mergeInto`).
 */
export function mergeRelooks(state: CanvasState, ids: readonly string[]): boolean {
  const members = mergedOf(state, ids)
  const [bottom] = members
  if (!bottom || !seenThrough(state)) return false
  const mergedIds = new Set(members.map(layer => layer.id))
  if (bottom.mask?.enabled) {
    for (const [id, base] of clipBases(state.layers))
      if (base === bottom.id && !mergedIds.has(id)) return true
  }
  return relooks(state, merged(state, ids), { id: bottom.id, mergedIds })
}

/** Whether grouping `ids` changes how a layer is seen (`relooks`); the new group does nothing. */
export const groupRelooks = (state: CanvasState, ids: readonly string[]): boolean =>
  seenThrough(state) && relooks(state, grouped(state, ids, '', ''))

/** Whether dissolving the group `id` changes how a layer is seen (`relooks`). */
export const ungroupRelooks = (state: CanvasState, id: string): boolean =>
  seenThrough(state) && relooks(state, ungrouped(state, id))

/**
 * Whether merging `id` down changes how a layer is seen (`mergeRelooks`) — a layer clipped on it
 * would be cut to the one under it too — or null: nothing shown to merge it with (`mergedDown`).
 */
export function mergeDownRelooks(state: CanvasState, id: string): boolean | null {
  const pair = mergedDown(state, id)
  return pair && mergeRelooks(state, [pair.below.id, id])
}

/**
 * The layer `id` and the one under it at its level, both shown — what Merge Down draws together —
 * or null: no layer there, or one not shown, which never goes into a merge (`mergedOf`).
 */
export function mergedDown(
  state: Pick<CanvasState, 'layers'>,
  id: string,
): { layer: Layer; below: Layer } | null {
  const below = layerBelow(state.layers, id)
  const [lower, layer] = below ? mergedOf(state, [below.id, id]) : []
  return lower && layer ? { layer, below: lower } : null
}

/**
 * Merges a layer into the one below it. The pixels are the engine's to composite; what the
 * stack records is that two layers became one, keeping the lower one's name as every editor does.
 * Refused unless both show, or where it would change how a layer is seen (`mergeDownRelooks`).
 */
export function mergeDown(id: string): Command<CanvasState> {
  return restructure(
    `layer:merge-down:${id}`,
    state => {
      let merged: string | null = null

      // Within its own level: a layer merges into the one below it, not through the wall of the
      // group it sits in.
      const layers = updateSiblings(state.layers, id, (siblings, index) => {
        const below = siblings[index - 1]
        if (!below) return [...siblings]
        // The result takes the lower layer's identity, so its texture is the one kept, and
        // keeps what a merge keeps of it (`keptByMerge`).
        merged = below.id
        return siblings.flatMap((one, at) =>
          at === index ? [] : at === index - 1 ? [keptByMerge(one)] : [one],
        )
      })

      return merged ? { ...state, layers, activeLayerId: merged } : state
    },
    state => mergeDownRelooks(state, id) !== false,
  )
}

/** One opaque layer, named as every editor names it. Hidden layers are dropped, not merged. */
export function flatten(id: string, name: string): Command<CanvasState> {
  return restructure('layer:flatten', state => ({
    ...state,
    layers: [pixelLayer(id, name)],
    activeLayerId: id,
  }))
}

/**
 * Every id in the copy is fresh, children and adjustments included. A shallow copy of a group would
 * leave two layers sharing an id — and everything downstream matches by id: one rename would
 * rename both, and `CanvasEngine` keys its textures that way, so painting one would paint the other.
 */
function copyOf(
  layer: Layer,
  id: string,
  name: string,
  copyIdOf: (sourceId: string) => string,
): Layer {
  const adjustments = layer.adjustments?.map(one => ({
    ...one,
    id: copyIdOf(`adjustment:${one.id}`),
  }))
  const copy = { ...layer, id, name, ...(adjustments ? { adjustments } : {}) }
  return isGroup(copy)
    ? {
        ...copy,
        children: copy.children.map(child =>
          copyOf(child, copyIdOf(child.id), child.name, copyIdOf),
        ),
      }
    : copy
}

export function duplicateLayer(
  id: string,
  copyId: string,
  name: string,
  newId: () => string,
): Command<CanvasState> {
  // Each child's copy keeps the id its first apply gave it: a redo minting fresh ones brought the
  // copies back under new ids, and every later step — a stroke, a rename — aimed at none of them.
  const childCopies = new Map<string, string>()
  const copyIdOf = (sourceId: string): string => {
    const held = childCopies.get(sourceId)
    if (held !== undefined) return held
    const made = newId()
    childCopies.set(sourceId, made)
    return made
  }

  return restructure(commandId('layer:duplicate', [id]), state => {
    const source = layerById(state, id)
    if (!source) return state

    const layers = updateSiblings(state.layers, id, (siblings, index) => {
      const next = [...siblings]
      next.splice(index + 1, 0, copyOf(source, copyId, name, copyIdOf))
      return next
    })
    return { ...state, layers, activeLayerId: copyId }
  })
}

/** The corner of a layer's own pixels. One point is enough once the linear half is right. */
const HELD: Point = { x: 0, y: 0 }

/**
 * The guides carried through a map of the whole document: a line stays a line, and a quarter turn
 * makes an upright one lie down. Two points of each are mapped, which tells which way it now runs.
 */
function guidesThrough(guides: readonly Guide[], map: (point: Point) => Point): Guide[] {
  return guides.map(guide => {
    const upright = guide.axis === 'x'
    const one = map(upright ? { x: guide.position, y: 0 } : { x: 0, y: guide.position })
    const two = map(upright ? { x: guide.position, y: 1 } : { x: 1, y: guide.position })
    return one.x === two.x
      ? { ...guide, axis: 'x', position: one.x }
      : { ...guide, axis: 'y', position: one.y }
  })
}

/** The paths carried through a map of the whole document: every anchor and every handle. */
const pathsThrough = (paths: readonly VectorPath[], map: (point: Point) => Point): VectorPath[] =>
  paths.map(path => ({ ...path, subpaths: mapSubpaths(path.subpaths, map) }))

/**
 * The slices carried through a map of the whole document — a turn, a mirror, a resample: two
 * opposite corners mapped, which a mirror swaps, and the box between them.
 */
function slicesThrough(slices: readonly Slice[], map: (point: Point) => Point): Slice[] {
  return slices.map(slice => {
    const one = map({ x: slice.x, y: slice.y })
    const two = map({ x: slice.x + slice.width, y: slice.y + slice.height })
    const x = Math.min(one.x, two.x)
    const y = Math.min(one.y, two.y)
    return { ...slice, x, y, width: Math.max(one.x, two.x) - x, height: Math.max(one.y, two.y) - y }
  })
}

/**
 * The slices as a new frame `frame` sees them — a crop, a canvas size: moved with its corner and
 * cut to it, whole pixels; what it leaves out is no more of the picture, and one left with
 * nothing goes.
 */
function slicesIn(slices: readonly Slice[], frame: Rect): Slice[] {
  const size = { width: sided(frame.width), height: sided(frame.height) }
  return slices.flatMap(slice => {
    const kept = coveredBy({ ...slice, x: slice.x - frame.x, y: slice.y - frame.y }, size)
    return kept.width > 0 && kept.height > 0 ? [{ ...slice, ...kept }] : []
  })
}

/**
 * Every layer carried through a map of the whole document. The caller writes the linear half —
 * the scales, the angles — and this solves `x`/`y` so the content lands where the map sends it.
 *
 * Solved against the box the surfaces will have AFTER the change: a surface is document-sized,
 * so a resample moves the pivot `origin × box` under every layer at the same time.
 *
 * `levels` says which layers are remapped. A map the pixels stay out of — a mirror — is laid over
 * the top level alone: a group carries it to its children, and remapping them too would apply it
 * once per level of nesting. A map the pixels go through — a turn — is laid over every level: a
 * group's map is then the turn's conjugate, which carries a child only once the child's own map is
 * conjugated too; left alone, a moved or stretched layer of a group slid off its place.
 */
function remapped(
  state: CanvasState,
  size: Size,
  levels: 'top' | 'every',
  map: (point: Point) => Point,
  linear: (transform: Transform, layer: Layer) => Transform,
  carried: (point: Point, layer: Layer) => Point = point => point,
): CanvasState {
  const box = { width: state.width, height: state.height }
  const moved = (layer: Layer): Layer => ({
    ...layer,
    transform: anchoredAt(
      linear(layer.transform, layer),
      size,
      carried(HELD, layer),
      map(applyTo(layerMatrix(layer.transform, box), HELD)),
    ),
  })

  return {
    ...state,
    width: size.width,
    height: size.height,
    guides: guidesThrough(state.guides, map),
    paths: pathsThrough(state.paths, map),
    slices: slicesThrough(state.slices, map),
    layers: levels === 'top' ? state.layers.map(moved) : mapLayers(state.layers, moved),
  }
}

/**
 * Changes the frame without scaling a pixel: the picture keeps its top-left corner and every layer
 * stays where it is seen, so what passes the new right and bottom edges is cut — this is
 * `Canvas size`, not `Image size`. Reframed as a crop is (`reframed`): a surface is document-sized,
 * and a layer moved left or turned showed pixels a cut at the corner would have lost.
 */
export function resizeCanvas(width: number, height: number): Command<CanvasState> {
  return restructure(
    'canvas:resize',
    state => ({
      ...state,
      width: sided(width),
      height: sided(height),
      slices: slicesIn(state.slices, { x: 0, y: 0, width, height }),
      layers: reframed(state, { x: 0, y: 0, width, height }).layers,
    }),
    state => sizedAt(state, width, height),
  )
}

/** Whether the picture already is `width` × `height`, once `sided` has made sides of them. */
const sizedAt = (state: CanvasState, width: number, height: number): boolean =>
  sameSize(state, { width: sided(width), height: sided(height) })

/**
 * A caption or a shape drawn again at a resampled size: what it is drawn from scales with the
 * picture, as the engine scales the others' pixels. Put in its transform instead, the scale was
 * cut off by its surface, which is the picture's size: half a picture showed a quarter of a star.
 */
function resampledDrawing(layer: Layer, scaleX: number, scaleY: number): Layer {
  // A type size and a stroke have one size: the mean of the two scales, exact when they agree.
  const even = Math.sqrt(scaleX * scaleY)
  if (layer.kind === 'text')
    return {
      ...layer,
      size: layer.size * even,
      box: layer.box && { width: layer.box.width * scaleX, height: layer.box.height * scaleY },
      ...(layer.along && {
        along: {
          ...layer.along,
          offset: layer.along.offset * even,
          subpath:
            mapSubpaths([layer.along.subpath], point => ({
              x: point.x * scaleX,
              y: point.y * scaleY,
            }))[0] ?? layer.along.subpath,
        },
      }),
    }
  if (layer.kind === 'shape')
    return {
      ...layer,
      from: { x: layer.from.x * scaleX, y: layer.from.y * scaleY },
      to: { x: layer.to.x * scaleX, y: layer.to.y * scaleY },
      stroke: layer.stroke && { ...layer.stroke, width: layer.stroke.width * even },
      ...(layer.subpaths && {
        subpaths: mapSubpaths(layer.subpaths, point => ({
          x: point.x * scaleX,
          y: point.y * scaleY,
        })),
      }),
    }
  return layer
}

/**
 * Image size: the frame and everything in it resampled to `width` × `height`. The engine scales
 * the pixels themselves (`resampleKeeping`), and a caption or a shape is drawn again larger or
 * smaller (`resampledDrawing`), so a layer keeps its own scale and only its place follows the
 * frame — its map conjugated by the resample, exact unless a turned layer is resampled out of
 * proportion.
 */
export function resizeImage(width: number, height: number): Command<CanvasState> {
  return restructure(
    'canvas:resample',
    state => {
      const size = { width: sided(width), height: sided(height) }
      const scaleX = size.width / state.width
      const scaleY = size.height / state.height
      const scaled = (point: Point): Point => ({ x: point.x * scaleX, y: point.y * scaleY })

      return {
        ...state,
        ...size,
        guides: guidesThrough(state.guides, scaled),
        paths: pathsThrough(state.paths, scaled),
        slices: slicesThrough(state.slices, scaled),
        layers: mapLayers(state.layers, layer => ({
          ...resampledDrawing(layer, scaleX, scaleY),
          // Its styles' sizes with its pixels', or the effects would look heavier on a picture
          // halved.
          ...(layer.styles && { styles: scaledStyles(layer.styles, Math.sqrt(scaleX * scaleY)) }),
          transform: { ...layer.transform, ...scaled(layer.transform) },
        })),
      }
    },
    state => sizedAt(state, width, height),
  )
}

/**
 * A layer mirrored in place, about its own centre — its box's, which is where its pivot sits. As
 * `flipImage` mirrors the picture, by a negative scale: flipping twice is exactly the identity.
 */
export function flipLayer(id: string, axis: FlipAxis): Command<CanvasState> {
  const flip = restructure(commandId(`layer:flip:${axis}`, [id]), state => ({
    ...state,
    layers: mapLayers(state.layers, layer =>
      layer.id === id ? { ...layer, transform: mirrored(layer.transform, axis) } : layer,
    ),
  }))
  return { ...flip, relative: true }
}

/**
 * A map mirrored across one axis of the screen: the angles turn the other way, and one scale
 * changes sign. Where it lands is the caller's.
 */
function mirrored(transform: Transform, axis: FlipAxis): Transform {
  return {
    ...transform,
    rotation: -transform.rotation,
    skewX: -transform.skewX,
    skewY: -transform.skewY,
    ...(axis === 'horizontal' ? { scaleX: -transform.scaleX } : { scaleY: -transform.scaleY }),
  }
}

type FlipAxis = 'horizontal' | 'vertical'

/**
 * Mirrors the whole document. A negative scale rather than rewritten pixels: the layers keep
 * their textures, so flipping and flipping back is exactly the identity — which rewriting them
 * would not be, once resampling has rounded a pixel twice.
 *
 * The angles turn with the scale, and `x`/`y` are SOLVED rather than written: mirroring flips
 * the direction a turned layer sweeps, and `x` is not the position of the content once a scale
 * or a turn is on — writing `width - x` put the whole layer one document outside the frame.
 */
export function flipImage(axis: FlipAxis): Command<CanvasState> {
  const flip = restructure(`canvas:flip:${axis}`, state =>
    remapped(
      state,
      { width: state.width, height: state.height },
      'top',
      point =>
        axis === 'horizontal'
          ? { x: state.width - point.x, y: point.y }
          : { x: point.x, y: state.height - point.y },
      transform => mirrored(transform, axis),
    ),
  )
  return { ...flip, relative: true }
}

/**
 * The engine's half of a document-wide turn: the pixels, which no state can hold — turned once the
 * engine is brought to the stack the turn starts from (`sync`), which a redo or a jump in the
 * history reaches before the store hands it over.
 */
export type TurnPort = {
  sync: (state: CanvasState) => void
  turn: (clockwise: boolean) => void
}

/**
 * Turns the document a quarter turn, pixels included. The frame turns with it — a portrait
 * becomes a landscape — and each layer turns about the document's centre rather than its own.
 *
 * The PIXELS carry the turn, so what is left here is each layer's own placement — a group's and
 * every layer's in it — conjugated by the same turn: the two scales trade places, the two skews
 * trade places and change sign, the angle is untouched. Turning the transform instead would leave each texture holding the sides the
 * document no longer has, and cost half of every layer to the recut that follows.
 *
 * Except where the pixels cannot carry it: a caption and a shape are redrawn from their state, so
 * their turned texture lasts until the next edit and their own box never turned at all. Those take
 * the quarter in their ANGLE, which is what the whole document did before the pixels took over.
 */
export function rotateImage(clockwise: boolean, port: TurnPort): Command<CanvasState> {
  const turned = (state: CanvasState, way: boolean): CanvasState => {
    const turn = (point: Point): Point =>
      way ? { x: state.height - point.y, y: point.x } : { x: point.y, y: state.width - point.x }

    return remapped(
      state,
      { width: state.height, height: state.width },
      'every',
      turn,
      (transform, layer) =>
        isRedrawn(layer)
          ? { ...transform, rotation: transform.rotation + (way ? Math.PI / 2 : -Math.PI / 2) }
          : {
              ...transform,
              scaleX: transform.scaleY,
              scaleY: transform.scaleX,
              skewX: -transform.skewY,
              skewY: -transform.skewX,
            },
      // A redrawn layer's content stayed where it was, so the corner it is anchored by did too.
      (point, layer) => (isRedrawn(layer) ? point : turn(point)),
    )
  }

  return {
    id: `canvas:rotate:${clockwise ? 'cw' : 'ccw'}`,
    relative: true,
    // The pixels first, then the state that reports them — the order merging and cropping use.
    apply: state => (port.sync(state), port.turn(clockwise), turned(state, clockwise)),
    // And back, both halves: a turn undone has to UNTURN the surfaces. Left to the caller, the
    // undo restored a portrait frame over landscape textures, and the recut that followed took
    // half of every layer.
    revert: state => (port.sync(state), port.turn(!clockwise), turned(state, !clockwise)),
  }
}

/**
 * Cropping is the frame closing onto a rectangle: what the rectangle showed is what the new
 * document shows, every layer reframed (`reframed`) — its surface recut where its own visible part
 * lies, its place solved to land that part back where it was seen. A layer moved, or one in a
 * moved, turned or scaled group, shows another part of its pixels than the frame's corner, and
 * cutting every surface there lost it.
 *
 * A caption and a shape move with the frame and keep their drawing: they are drawn again from
 * their state at their own place, so it is their place that follows.
 */
export function cropToRect(rect: Rect): Command<CanvasState> {
  const width = sided(rect.width)
  const height = sided(rect.height)
  return restructure(
    'canvas:crop',
    state => ({
      ...state,
      width,
      height,
      // The guides go with the picture, as a resample and a turn carry them; one the new frame
      // leaves out stands beside nothing, and goes.
      guides: guidesThrough(state.guides, point => ({
        x: point.x - rect.x,
        y: point.y - rect.y,
      })).filter(
        guide => guide.position >= 0 && guide.position <= (guide.axis === 'x' ? width : height),
      ),
      // A path keeps what passes the edge — it is drawn past the picture's edge too.
      paths: pathsThrough(state.paths, point => ({ x: point.x - rect.x, y: point.y - rect.y })),
      slices: slicesIn(state.slices, rect),
      layers: reframed(state, rect).layers,
    }),
    state => sizedAt(state, rect.width, rect.height) && rect.x === 0 && rect.y === 0,
  )
}
