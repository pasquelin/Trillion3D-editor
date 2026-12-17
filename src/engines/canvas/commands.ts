import type { BlendMode } from '@shared/domain/canvasBlend'
import { sameValues } from '@/helpers/objects'
import { blendCutsFloat, styleCutsFloat } from './floatRules'
import type { EditGesture } from '@/core/gesture'
import { commandId, fieldsId, replaceField, type Command } from '@/core/history'
import type { Point, Size } from '../core/geometry'
import { readParams, type AdjustmentParams } from './adjustmentParams'
import {
  allLayers,
  canRemoveLayer,
  carrying,
  clampOpacity,
  isGroup,
  layerById,
  mapLayer,
  mapLayers,
  parentIdOf,
  updateSiblings,
  wholeBox,
  type CanvasState,
  type Guide,
  type Layer,
  type LayerLocks,
  type LayerStyleKind,
  type LayerStyles,
  type Rect,
  type ShapeLayer,
  type Subpath,
  type TextLayer,
  type Transform,
} from './canvasState'
import { collapseLayers, restructure } from './commandsStructure'
import { applyTo, invert, layerMatrix, placementOf, vectorBy } from './layerSpace'
import { outlineOf, pathBox } from './shapeGeometry'
import { mapSubpaths } from './vectorPath'

/** The history id of the step that added layer `id` — what tells a caption just opened apart. */
export const addLayerId = (id: string): string => commandId('layer:add', [id])

/** The history ids of a guide laid down and of a guide dragged — what a drop on its ruler undoes. */
export const addGuideId = (id: string): string => commandId('guide:add', [id])
export const moveGuideId = (id: string): string => commandId('guide:move', [id])

/**
 * Layer edits, on the same Command model as the scene ones. `engines/core/history` runs them —
 * it is generic and shared, never duplicated per engine.
 *
 * A command captures what it needs to revert as it is applied, not as it is built.
 *
 * A new layer lands as image editors land one: above `targetId`, by default the layer active at
 * its first apply — kept, so a redo lands it there again — and on top of the stack with none. One
 * placement for every way a layer is made: a caption or a shape drawn on the canvas went to the
 * top while the same made by call went above the active layer.
 */
export function addLayer(layer: Layer, targetId?: string): Command<CanvasState> {
  let above: string | null | undefined = targetId
  return {
    id: addLayerId(layer.id),
    apply: state => {
      if (above === undefined) above = state.activeLayerId
      const target = above
      const layers =
        target && layerById(state, target)
          ? updateSiblings(state.layers, target, (siblings, index) =>
              siblings.toSpliced(index + 1, 0, layer),
            )
          : [...state.layers, layer]
      return {
        ...state,
        layers,
        activeLayerId: layer.id,
      }
    },
    revert: state => withoutLayer(state, layer.id),
  }
}

export function removeLayer(id: string): Command<CanvasState> {
  // Restructuring: removing a group takes its whole subtree, which no field-by-field inverse
  // would put back at the right depth.
  return restructure(
    `layer:remove:${id}`,
    state => withoutLayer(state, id),
    state => refusesRemoval(state, id),
  )
}

/**
 * A document with an empty stack cannot be painted on — and a GROUP carries its subtree out with
 * it, so what matters is what stays, not how many layers the document has. See `canRemoveLayer`,
 * which the panel reads to grey the same gesture.
 */
function refusesRemoval(state: CanvasState, id: string): boolean {
  const target = layerById(state, id)
  return !target || !canRemoveLayer(state.layers, target)
}

/**
 * Removing the active layer moves the selection to a neighbour, never leaves it dangling —
 * checked against what survives, not against the id removed: taking a group takes its children
 * with it, and one of those may be the armed one.
 */
function withoutLayer(state: CanvasState, id: string): CanvasState {
  const index = allLayers(state.layers).findIndex(layer => layer.id === id)
  const layers = mapLayers(state.layers, layer => (layer.id === id ? null : layer))

  const remaining = allLayers(layers).filter(layer => !isGroup(layer))
  if (remaining.some(layer => layer.id === state.activeLayerId)) return { ...state, layers }

  const neighbour = remaining[Math.min(index, remaining.length - 1)]
  return { ...state, layers, activeLayerId: neighbour?.id ?? null }
}

/**
 * `command`, refused on a state `rule` refuses: no step, and a gesture never merges it (`refuses`,
 * which a `composed` asks of the whole alone — there, the part leaves the state as it is).
 */
const refusing = (
  command: Command<CanvasState>,
  rule: (state: CanvasState) => boolean,
): Command<CanvasState> => ({
  ...command,
  refuses: rule,
  apply: state => (rule(state) ? state : command.apply(state)),
})

/**
 * A layer's blend — never, on a float picture, one that reads tones under 1 (`blendCutsFloat`): it
 * would cut its light past 1, however the command came — an action, a step replayed. An action
 * refuses it first, saying why (`blendRefusal`).
 */
export function setLayerBlend(id: string, blend: BlendMode): Command<CanvasState> {
  return refusing(patch(`layer:blend:${id}`, id, { blend }), state =>
    blendCutsFloat(state.depth, blend),
  )
}

export function setLayerLocks(id: string, locks: LayerLocks): Command<CanvasState> {
  return patch(`layer:locks:${id}`, id, { locked: locks })
}

export function setLayerFillOpacity(id: string, fillOpacity: number): Command<CanvasState> {
  return patch(`layer:fill-opacity:${id}`, id, { fillOpacity: clampOpacity(fillOpacity) })
}

export function setLayerClipped(id: string, clipped: boolean): Command<CanvasState> {
  return patch(`layer:clip:${id}`, id, { clipped })
}

export function setLayerOpacity(id: string, opacity: number): Command<CanvasState> {
  return patch(`layer:opacity:${id}`, id, { opacity: clampOpacity(opacity) })
}

export function setLayerVisible(id: string, visible: boolean): Command<CanvasState> {
  return patch(`layer:visible:${id}`, id, { visible })
}

export function renameLayer(id: string, name: string): Command<CanvasState> {
  return patch(`layer:rename:${id}`, id, { name })
}

/**
 * Gives a layer a mask, or takes it away. Its pixels belong to the engine like the layer's own;
 * what the stack records is only that there is one, and whether it is hiding anything.
 */
export function setLayerMask(
  id: string,
  mask: { enabled: boolean; linked: boolean } | undefined,
): Command<CanvasState> {
  return patch(`layer:mask:${id}`, id, { mask })
}

/**
 * The settings of an adjustment layer, as one whole, so a slider dragged through them merges into
 * one step and the last value is the whole truth. Typed apart from `patch`, which is spelled on
 * the fields every kind shares — this one belongs to a single kind of layer.
 */
export function setLayerAdjustment(id: string, given: AdjustmentParams): Command<CanvasState> {
  let previous: AdjustmentParams | null = null
  // Each held to its range whoever sets it: the `.ora` writes what the layer holds.
  const params = readParams(given)

  return {
    id: `layer:adjust:${id}`,
    apply: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => {
        if (layer.id !== id || layer.kind !== 'adjustment') return layer
        previous ??= layer.params
        return { ...layer, params }
      }),
    }),
    revert: state => ({
      ...state,
      layers: mapLayers(state.layers, layer =>
        layer.id === id && layer.kind === 'adjustment' && previous
          ? { ...layer, params: previous }
          : layer,
      ),
    }),
  }
}

/** The words of a caption, and how they are set. Its own command, like the grading values. */
export function setLayerText(
  id: string,
  changes: Partial<
    Pick<
      TextLayer,
      | 'text'
      | 'font'
      | 'size'
      | 'color'
      | 'intensity'
      | 'box'
      | 'align'
      | 'lineHeight'
      | 'tracking'
      | 'along'
    >
  >,
): Command<CanvasState> {
  let previous: TextLayer | null = null

  // Here rather than in the caller: a drag, a grip and an MCP client all land on this one line,
  // and the panel's fields keep every digit they are handed.
  const sized = changes.box ? { ...changes, box: wholeBox(changes.box) } : changes

  return {
    id: fieldsId(`layer:text:${id}`, changes),
    apply: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => {
        if (layer.id !== id || layer.kind !== 'text') return layer
        previous ??= layer
        return { ...layer, ...sized }
      }),
    }),
    revert: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => (layer.id === id && previous ? previous : layer)),
    }),
  }
}

/**
 * A caption's box and where it starts, together. One command rather than two: a north or west
 * grip moves both at once, and two entries would be two steps of undo for one pull.
 */
export function resizeCaption(id: string, box: Size, at: Point): Command<CanvasState> {
  let previous: TextLayer | null = null
  // Both halves or neither: rounding the box while the origin stayed fractional moved the edge a
  // west or north grip must hold still, which shift-resizing and a turned caption both reach.
  const corner = { x: Math.round(at.x), y: Math.round(at.y) }
  const sized = wholeBox(box)

  return {
    id: `layer:caption-box:${id}`,
    apply: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => {
        if (layer.id !== id || layer.kind !== 'text') return layer
        previous ??= layer
        return { ...layer, box: sized, transform: { ...layer.transform, ...corner } }
      }),
    }),
    revert: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => (layer.id === id && previous ? previous : layer)),
    }),
  }
}

/** The paint of a shape, and how many points it has. Its own command, like a caption's words. */
export function setLayerShape(
  id: string,
  changes: Partial<Pick<ShapeLayer, 'sides' | 'fill' | 'stroke' | 'intensity'>>,
): Command<CanvasState> {
  let previous: ShapeLayer | null = null

  return {
    id: fieldsId(`layer:shape:${id}`, changes),
    apply: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => {
        if (layer.id !== id || layer.kind !== 'shape') return layer
        previous ??= layer
        return { ...layer, ...changes }
      }),
    }),
    revert: state => ({
      ...state,
      layers: mapLayers(state.layers, layer => (layer.id === id && previous ? previous : layer)),
    }),
  }
}

/**
 * What a step of a shape's outline asks of its linked mask (`CanvasMasks.shiftMask`): laid as the
 * history entry `owner` found it, moved from `from` to `to` — whole pixels, how far the layer's own
 * space has moved since (`maskOffsetOf`); `to` nought on the undo.
 */
export type MaskShift = { owner: string; from: Point; to: Point }

/**
 * What a mask port asks of the picture's engine (`CanvasMasks`): to lay the mask as a step moves
 * it — false when no engine was there to take it —, and whether the entry `owner` can still lay
 * it back as it found it (`holdsMask`).
 */
type MaskMover = {
  shiftMask: (state: CanvasState, layerId: string, move: MaskShift) => boolean
  holdsMask: (layerId: string, owner: string) => boolean
}

/**
 * The engine's half of a shape laid from another corner under a linked mask, for ONE gesture
 * (`maskShiftPort`): every step of it is handed the same, so the entry they merge into is named
 * after the gesture — what the engine keeps for that entry, it keeps under that name — and counts
 * every offset from where its first step found the mask, a redo's too.
 */
export type MaskShiftPort = {
  gesture: EditGesture
  /**
   * Lays layer `layerId`'s linked mask where a step from `state` to `next` leaves its layer's own
   * space, for the entry `owner` — on the stack the step starts from. False, nothing laid, when an
   * undo (`back`) cannot lay it back as the entry found it: an engine moved its pixels, only the
   * copy the entry kept holds what a move pushed past the far edge, and that copy is gone
   * (`holdsMask`).
   */
  follow: (
    state: CanvasState,
    next: CanvasState,
    layerId: string,
    owner: string,
    back: boolean,
  ) => boolean
}

/** A gesture's port (`MaskShiftPort`): the stack its first step is handed held for the rest. */
export function maskShiftPort(gesture: EditGesture, mover: MaskMover): MaskShiftPort {
  let started: CanvasState | null = null
  // Whether an engine has moved the mask's pixels for the entry: none did, an undo moves nothing
  // that a copy would have to give back.
  let shifted = false
  return {
    gesture,
    follow: (state, next, layerId, owner, back) => {
      started ??= state
      const from = maskOffsetOf(started, state, layerId)
      const to = maskOffsetOf(started, next, layerId)
      if (!from || !to || (from.x === to.x && from.y === to.y)) return true
      // From the mask as it was found, nothing past the far edge is lost: it is kept afresh.
      const found = from.x === 0 && from.y === 0
      if (back && shifted && !found && !mover.holdsMask(layerId, owner)) return false
      if (mover.shiftMask(state, layerId, { owner, from, to })) shifted = true
      return true
    },
  }
}

/**
 * A shape layer's outline set anchor by anchor, given in the document's pixels (`outlineOf` reads
 * it so): written in the layer's own space — a live shape becoming a path shape, as Photoshop's
 * does once its anchors move (`outlined`). One id for a drag's steps, which merge: each apply and
 * each revert lays a linked mask at how far the layer's own space has moved since the gesture
 * found it (`maskOffsetOf`), from the copy the entry keeps of it — exact both ways, the pixels a
 * move pushed past the far edge included. That copy gone past the card's budget, the undo stops
 * there (`failed`), as every step whose kept pixels are gone does.
 */
export function setShapeOutline(
  id: string,
  outline: readonly Subpath[],
  mask?: MaskShiftPort,
): Command<CanvasState> {
  const laid = remap(`layer:outline:${id}`, id, (layer, state) =>
    layer.kind === 'shape' ? outlined(state, layer, outline) : layer,
  )
  if (!mask) return laid
  // The gesture's own: what the engine keeps is let go with this entry, and no other.
  const owner = commandId(laid.id, [String(mask.gesture)])
  let failed = false
  return {
    id: owner,
    apply: state => {
      const next = laid.apply(state)
      failed = false
      mask.follow(state, next, id, owner, false)
      return next
    },
    revert: state => {
      const back = laid.revert(state)
      failed = !mask.follow(state, back, id, owner, true)
      return failed ? state : back
    },
    failed: () => failed,
  }
}

/**
 * `layer` with `outline` (document pixels) as its path, laid from its box's corner again, with room
 * for its stroke, as a path made a shape is (`pathBox`): an anchor pulled past that corner would
 * fall off its surface. The layer's place takes up the shift, so nothing moves on the page.
 */
function outlined(state: CanvasState, layer: ShapeLayer, outline: readonly Subpath[]): ShapeLayer {
  const back = invert(placementOf(state, layer))
  // Crushed onto a line, the layer has no space to write the outline in.
  if (!back) return layer
  const local = mapSubpaths(outline, point => applyTo(back, point))
  const laid = pathBox(local, layer.stroke?.width ?? 0, layer.mask?.linked ? outward : undefined)
  // No anchor left: nothing to lay from a corner.
  if (!laid)
    return { ...layer, shape: 'path', from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, subpaths: local }
  const shift = vectorBy(layerMatrix(layer.transform, state), laid.corner)
  return {
    ...layer,
    shape: 'path',
    from: { x: 0, y: 0 },
    to: laid.to,
    subpaths: laid.subpaths,
    transform: {
      ...layer.transform,
      x: layer.transform.x + shift.x,
      y: layer.transform.y + shift.y,
    },
  }
}

/**
 * The corner a shape under a linked mask is laid from: its own, moved out only, to the whole pixel
 * its box reaches past it. The mask's pixels move the other way (`maskOffsetOf`): moved in, the
 * corner would push those at the surface's near edge, under the shape, off it, and moved by a
 * fraction, it would resample them all.
 */
const outward = (box: Rect): Point => ({
  x: Math.min(0, Math.floor(box.x)),
  y: Math.min(0, Math.floor(box.y)),
})

/**
 * How far layer `id`'s own space has moved from `found` to `at`, in its own whole pixels: where its
 * corner in `found` lies in `at`'s — the offset its linked mask is laid at, to stay where it lies
 * on the page. Null when it has no linked mask.
 */
function maskOffsetOf(found: CanvasState, at: CanvasState, id: string): Point | null {
  const before = layerById(found, id)
  const after = layerById(at, id)
  const back = after && invert(layerMatrix(after.transform, at))
  if (!before?.mask?.linked || !back) return null
  const corner = applyTo(back, applyTo(layerMatrix(before.transform, found), { x: 0, y: 0 }))
  // `|| 0`: a rounded -0 made a plain 0.
  return { x: Math.round(corner.x) || 0, y: Math.round(corner.y) || 0 }
}

/** A shape layer's outline in the document's pixels: what the pen edits of it (`outlineOf`). */
export function outlineOnPage(state: CanvasState, layer: ShapeLayer): Subpath[] {
  const placed = placementOf(state, layer)
  return mapSubpaths(outlineOf(layer), point => applyTo(placed, point))
}

/**
 * A layer's styles, whole — what adding, setting or removing one leaves. Named by the kind and the
 * fields it sets (`fieldsId`): a slider dragged merges into itself, never into another field. The
 * fold of its rows goes with the last of them (`carrying`). Never, on a float picture, styles that
 * bring in a blend reading tones under 1 — a colour overlay put in screen (`styleCutsFloat`) —, as
 * `setLayerBlend` holds a layer's: an action refuses it first, saying why.
 */
export function setLayerStyles(
  id: string,
  styles: LayerStyles | undefined,
  kind: LayerStyleKind | 'all',
  changes: object,
): Command<CanvasState> {
  const set = remap(fieldsId(`layer:style:${kind}:${id}`, changes), id, layer =>
    carrying({ ...layer, styles }, layer),
  )
  return refusing(
    set,
    state => styleCutsFloat(state.depth, layerById(state, id)?.styles, styles) !== null,
  )
}

/** The whole transform at once: the inspector's fields all write into the same object. */
export function setLayerTransform(id: string, transform: Transform): Command<CanvasState> {
  return patch(`layer:transform:${id}`, id, { transform })
}

/**
 * One shape for every single-field edit: they all revert by putting the old value back. Typed on
 * the fields shared by every kind, so a patch cannot turn a group into something else.
 */
function patch(
  commandId: string,
  id: string,
  fields: Partial<Omit<Layer, 'kind'>>,
): Command<CanvasState> {
  return remap(commandId, id, layer => ({ ...layer, ...fields }))
}

/** A layer changed by `change`, handed the stack it is in; reverted by putting the old one back. */
function remap(
  commandId: string,
  id: string,
  change: (layer: Layer, state: CanvasState) => Layer,
): Command<CanvasState> {
  let previous: Layer | null = null

  return {
    id: commandId,
    apply: state => {
      previous = allLayers(state.layers).find(layer => layer.id === id) ?? null
      return mapLayer(state, id, layer => change(layer, state))
    },
    revert: state => (previous ? mapLayer(state, id, () => previous ?? undefined) : state),
  }
}

/**
 * Where the moved layer ends up, as an absolute position rather than a step: commands merged
 * into one gesture keep the first one's `revert` and the last one's `apply`, so a relative one
 * would rewind a single pointer move.
 */
export function translateLayer(id: string, x: number, y: number): Command<CanvasState> {
  let previous: Transform | null = null

  return {
    id: `layer:translate:${id}`,
    apply: state => {
      const target = layerById(state, id)
      if (!target) return state
      previous = target.transform
      return mapLayer(state, id, layer => ({ ...layer, transform: { ...layer.transform, x, y } }))
    },
    revert: state =>
      previous
        ? mapLayer(state, id, layer => ({ ...layer, transform: previous ?? layer.transform }))
        : state,
  }
}

/** What the engine will be asked to paint back when this entry is stepped over. */
type PixelPort = {
  /**
   * Brings the engine to the stack a replay starts from: a redo or a jump reaches it before the
   * store hands it over, and the layer the tiles go back on may not be drawn yet.
   */
  sync: (state: CanvasState) => void
  /**
   * `false` when the patch has been thrown away — a resurface drops every tile without anyone
   * hearing — and the entry can no longer be replayed: it says so (`failed`), and the history
   * takes it out rather than keep a ⌘Z that visibly does nothing.
   */
  restore: (patchId: string, side: 'before' | 'after') => boolean
}

/** The history id of the stroke whose tiles the engine keeps under `patchId`. */
export const paintPixelsId = (patchId: string): string => `pixels:${patchId}`

/**
 * A stroke, as far as the history is concerned. The pixels are not in the state and never will
 * be — the engine kept the tiles either side of the gesture, and this only tells it which way to
 * replay them.
 */
export function paintPixels(patchId: string, port: PixelPort): Command<CanvasState> {
  // The layer already holds the "after" pixels when the entry is pushed; blitting them back on
  // that first apply would be a GPU pass for a texture that is already right.
  let recorded = true
  // A replay with no tiles to lay is not done (`failed`).
  let failed = false

  return {
    id: paintPixelsId(patchId),
    failed: () => failed,
    apply: state => {
      failed = false
      if (recorded) recorded = false
      else {
        port.sync(state)
        failed = !port.restore(patchId, 'after')
      }
      return state
    },
    revert: state => {
      port.sync(state)
      failed = !port.restore(patchId, 'before')
      return state
    },
  }
}

/**
 * Idempotent on purpose: pulling a guide off a ruler and dragging it is one gesture, and the
 * commands it emits coalesce on this id. A second one has to move the guide it already laid
 * down, not stack another beside it.
 */
export function addGuide(guide: Guide): Command<CanvasState> {
  let replaced: Guide | null = null

  return {
    id: addGuideId(guide.id),
    apply: state => {
      // Applied over a guide that already carries this id, the inverse is a move back, not a
      // removal — and one gesture reaching this branch is enough to lose a guide on ⌘Z.
      replaced = state.guides.find(other => other.id === guide.id) ?? null
      return { ...state, guides: [...withoutGuide(state.guides, guide.id), guide] }
    },
    revert: state => {
      const rest = withoutGuide(state.guides, guide.id)
      return { ...state, guides: replaced ? [...rest, replaced] : rest }
    },
  }
}

function withoutGuide(guides: readonly Guide[], id: string): Guide[] {
  return guides.filter(guide => guide.id !== id)
}

/** Dragging a guide is one gesture, so the commands it emits coalesce on this id. */
export function moveGuide(id: string, position: number): Command<CanvasState> {
  let previous: number | null = null

  return {
    id: moveGuideId(id),
    apply: state => {
      previous = state.guides.find(guide => guide.id === id)?.position ?? null
      return withGuide(state, id, position)
    },
    revert: state => (previous === null ? state : withGuide(state, id, previous)),
  }
}

function withGuide(state: CanvasState, id: string, position: number): CanvasState {
  return {
    ...state,
    guides: state.guides.map(guide => (guide.id === id ? { ...guide, position } : guide)),
  }
}

/** Dropping a guide back on its ruler removes it, which is how every editor deletes one. */
export function removeGuide(id: string): Command<CanvasState> {
  let previous: Guide | null = null
  let index = 0

  return {
    id: `guide:remove:${id}`,
    apply: state => {
      index = state.guides.findIndex(guide => guide.id === id)
      previous = state.guides[index] ?? null
      return { ...state, guides: withoutGuide(state.guides, id) }
    },
    // Back where it was, not on top: the stack of guides has an order, and undo must be an
    // inverse, not an approximation.
    revert: state =>
      previous === null
        ? state
        : {
            ...state,
            guides: [...state.guides.slice(0, index), previous, ...state.guides.slice(index)],
          },
  }
}

export function clearGuides(): Command<CanvasState> {
  return replaceField('guide:clear', 'guides', () => [])
}

/** A picture's lists of named entries — its vector paths, its slices — by the field holding each. */
export type EntryField = 'paths' | 'slices'

/** What a list holds: a path, a slice. */
export type EntryOf<F extends EntryField> = CanvasState[F][number]

/**
 * The word for one entry of each list: what its history ids are made of — one gesture of the pen,
 * or of the slice tool, a step — the session key choosing the active one, and its id's field.
 */
export const ENTRY_WORD: { paths: 'path'; slices: 'slice' } = { paths: 'path', slices: 'slice' }

/** `entry` in place of the one with its id, or at the end of the list when none has it. */
const upserted = <T extends { id: string }>(list: readonly T[], entry: T): T[] =>
  list.some(one => one.id === entry.id)
    ? list.map(one => (one.id === entry.id ? entry : one))
    : [...list, entry]

/** Whether `list` holds `entry` already, field for field: writing it again is no step. */
const holds = <T extends { id: string }>(list: readonly T[], entry: T): boolean =>
  sameValues(
    list.find(one => one.id === entry.id),
    entry,
  )

/**
 * An entry of a picture's list written whole — a path, a slice —, made at the end of the list when
 * none holds its id. Absolute, as a layer's translate is: the steps of one gesture of the pen or of
 * the slice tool merge, and only the last one survives — the first one's undo takes an entry it
 * made away again.
 */
export function setEntry<F extends EntryField>(field: F, entry: EntryOf<F>): Command<CanvasState> {
  return {
    ...replaceField<CanvasState, F>(
      commandId(`${ENTRY_WORD[field]}:edit`, [entry.id]),
      field,
      // `as`: each field's list holds its `EntryOf`, which a generic key does not carry through.
      list => upserted<EntryOf<F>>(list, entry) as CanvasState[F],
    ),
    refuses: state => holds<EntryOf<F>>(state[field], entry),
  }
}

/** An entry of a picture's list taken away; no step when the list does not hold it. */
export function removeEntry<F extends EntryField>(field: F, id: string): Command<CanvasState> {
  return {
    ...replaceField<CanvasState, F>(
      commandId(`${ENTRY_WORD[field]}:remove`, [id]),
      field,
      // `as`: as `setEntry`'s, a list kept of its own kind, which a generic key does not carry.
      list => list.filter((one: EntryOf<F>) => one.id !== id) as CanvasState[F],
    ),
    refuses: state => !state[field].some((one: EntryOf<F>) => one.id === id),
  }
}

/**
 * Every row up to layer `id`'s own shown in the Layers panel, and its own: the groups above it
 * opened, and its folded rows — a group's, or its adjustments. Out of the history, as a fold is.
 */
export function revealLayer(state: CanvasState, id: string): CanvasState {
  const line = new Set<string>()
  for (let at: string | null = id; at !== null; at = parentIdOf(state, at)) line.add(at)
  // One pass: a layer open already, or with nothing under it, is left as it is.
  return collapseLayers(state, line, false)
}

/** Selection stays out of the history: nobody wants ⌘Z to give them back a selected layer. */
export function selectLayer(state: CanvasState, id: string | null): CanvasState {
  return { ...state, activeLayerId: id }
}

/**
 * Restructuring commands — grouping, merging, flattening — revert by putting the stack back.
 *
 * A stack is metadata: ids, names, opacities. The pixels are not in it, they live in the
 * engine's textures, so this is not a full snapshot of the picture. Inverting a regroup by hand
 * would mean rebuilding a tree from a path, and getting it subtly wrong.
 */
export {
  collapseLayers,
  flipImage,
  flipLayer,
  groupLayers,
  moveBlock,
  rotateImage,
  ungroupLayer,
} from './commandsStructure'
