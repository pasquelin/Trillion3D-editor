import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import {
  canRemoveLayers,
  holdsPixels,
  IDENTITY,
  isGroup,
  layerBelow,
  layerById,
  pickedInOrder,
  type CanvasState,
  type Layer,
  type VectorPath,
} from '@/engines/canvas/canvasState'
import { contoursOf, regionsOf } from '@/engines/canvas/vectorPath'
import type { PaintSurface } from '@/engines/canvas/canvasEngineSupport1'
import { paintRefusal, type PaintRefusal } from '@/engines/canvas/paintRule'
import { selectsWith } from '@/engines/canvas/canvasTool'
import { sameSize, type Size } from '@/engines/core/geometry'
import { sameValues } from '@/helpers/objects'
import { i18n } from '@/i18n/i18n'
import {
  activePathOf,
  activeSliceOf,
  cropFrameOf,
  picksOf,
  selectionOf,
  toolOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import { MAX_PICTURE_SIDE } from './imageFiles'
import { engineToolOf } from './imageTools'
import { sizeWanted } from './pictureSize'

/**
 * Why an edit of the stack cannot run, each rule written once: the action throws it, and the Image
 * menu and the Layers menu grey their row with it — a row offered is a row whose action runs, and
 * its key does nothing when it is greyed (`commandAnswer`).
 */
type LayerRefusal =
  | PaintRefusal
  | 'mergeNone'
  | 'mergeNoPixels'
  | 'maskTaken'
  | 'maskless'
  | 'noSelection'
  | 'noCropFrame'
  | 'noGuides'
  | 'sizeRange'
  | 'sizeSame'
  | 'positionLocked'
  | 'flat'
  | 'removeLast'
  | 'notGroup'
  | 'mergeKind'
  | 'noPath'
  | 'pathOpen'
  | 'pathPoint'
  | 'noSlice'
  | 'noSlices'

/** What a menu's tooltip says of each, in the words of what to do first. */
export const REFUSAL_KEYS: Record<LayerRefusal, string> = {
  noLayer: 'layers.noActive',
  mergeNone: 'layers.mergeDownNone',
  mergeNoPixels: 'layers.mergeDownPixels',
  paintLocked: 'layers.paintLocked',
  paintDrawn: 'layers.paintDrawn',
  paintNoPixels: 'layers.paintNoPixels',
  readNoPixels: 'layers.readNoPixels',
  paintCrushed: 'layers.paintCrushed',
  paintBusy: 'layers.paintBusy',
  readBusy: 'layers.readBusy',
  noMask: 'layers.noMask',
  maskTaken: 'layers.maskTaken',
  maskless: 'layers.maskless',
  noSelection: 'imageMenu.needs.selection',
  noCropFrame: 'imageMenu.needs.cropFrame',
  noGuides: 'imageMenu.needs.guides',
  // Only Double can pass the largest side, and only Half can leave a picture as it is (1 × 1).
  sizeRange: 'imageMenu.needs.room',
  sizeSame: 'imageMenu.needs.sameSize',
  positionLocked: 'layers.moveLocked',
  flat: 'layers.flatAlready',
  removeLast: 'layers.removeLast',
  notGroup: 'layers.ungroupNone',
  mergeKind: 'layers.mergeKind',
  noPath: 'imageMenu.needs.path',
  pathOpen: 'imageMenu.needs.pathInside',
  pathPoint: 'imageMenu.needs.pathSegment',
  noSlice: 'imageMenu.needs.slice',
  noSlices: 'imageMenu.needs.slices',
}

/** Why an edit of several layers cannot run, and whom it names: one of them, all, or none. */
type Refused = { refusal: LayerRefusal; layer: Layer | readonly Layer[] | null }

/** No layer to act on: what every rule of one layer or of several answers first. */
const NO_LAYER: Refused = { refusal: 'noLayer', layer: null }

/** What a tooltip says of a refusal, in the words of what to do first. */
export const refusalTip = (refused: Refused): string => i18n.t(REFUSAL_KEYS[refused.refusal])

/** How the panel and its agent name several layers: « Ink, Wall ». */
export const namesOf = (layers: readonly Layer[]): string =>
  layers.map(layer => layer.name).join(', ')

/** Who a refusal names: a layer, the set (« A, B »), or the picture. */
export const nameOf = (layer: Layer | readonly Layer[] | null): string =>
  layer === null ? 'The picture' : 'name' in layer ? layer.name : namesOf(layer)

/**
 * How long an agent's stroke or fill waits for the hand to let go of the tab (`handsFree`) before
 * it is refused: a drag by hand is seconds long, and the call lands once it ends.
 */
export const GESTURE_WAIT = 30_000

/** What an agent reads when the action refuses: the same reason, naming the layer. */
function refusalText(refusal: LayerRefusal, layer: Layer | readonly Layer[] | null): string {
  const name = nameOf(layer)
  const said: Record<LayerRefusal, string> = {
    noLayer: 'The picture has no active layer: name one with layerId, or select one',
    mergeNone: `${name} has no layer under it at its level: nothing to merge into`,
    mergeNoPixels: `${name} or the layer under it is a group or an adjustment layer: only layers with pixels of their own merge`,
    paintLocked: `${name}’s pixels are locked: unlock them to paint`,
    paintDrawn: `${name} is a text or a shape layer, drawn from its settings: paint on a pixel layer`,
    paintNoPixels: `${name} is a group or an adjustment layer, with no pixels of its own to paint`,
    readNoPixels: `${name} is a group or an adjustment layer, with no pixels of its own to select a colour from`,
    paintCrushed: `${name}, or a group it is in, is scaled to nothing on one side: its pixels cannot be reached until both have a width and a height again`,
    paintBusy: `Nothing was painted on ${name}: a gesture by hand in its tab was still under way after ${GESTURE_WAIT / 1000} s, or its pixels were not read yet`,
    readBusy: `No colour was read on ${name}: its pixels were not up in its tab yet — try again in a moment`,
    noMask: `${name} has no mask: add one first (image.addMask)`,
    maskTaken: `${name} already has a mask: change it, or delete it first`,
    maskless: `${name} is a group or an adjustment layer: only pixel, text and shape layers take a mask`,
    noSelection: 'Nothing is selected: select a region first (image.select)',
    noCropFrame:
      'No crop frame is drawn: draw one with the crop tool first (image.crop also takes x, y, width and height)',
    noGuides: `${name} has no guide: pull one off a ruler first`,
    sizeRange: `That size is outside what a picture holds: 1 to ${MAX_PICTURE_SIDE} pixels a side`,
    sizeSame: `${name} already is that size: there is nothing to resample`,
    positionLocked: `${name}’s position is locked: unlock it, or leave it out of the layers moved`,
    flat: 'The picture already is one plain layer: there is nothing to flatten',
    removeLast: `Deleting ${name} would leave no layer to paint on: a picture keeps at least one`,
    notGroup: `${name} is not a group: only groups are taken apart`,
    mergeKind: `${name} is a group or an adjustment layer: only pixel, text and shape layers merge`,
    noPath:
      'No vector path is active: draw one with the pen (image.setTool pen), make one (image.addPath), or choose one (image.selectPath; image.get lists paths)',
    pathOpen:
      'The path encloses nothing: it needs a subpath of three anchors at least — a closed one, or an open one its fill closes',
    pathPoint: 'The path has no segment: it needs a subpath of two anchors at least',
    noSlice:
      'No slice is chosen: draw one with the slice tool, or choose one (image.selectSlice; image.get lists slices)',
    noSlices: 'The picture has no slice: draw one with the slice tool, or add one (image.addSlice)',
  }
  return said[refusal]
}

/**
 * The refusal, thrown as an action answers it; nothing when the rule lets it run — and past the
 * call, the caller's value is known not to be a refusal.
 */
export function throwRefusal(
  refusal: LayerRefusal | null,
  layer: Layer | readonly Layer[] | null,
): asserts refusal is null {
  if (refusal) throw new Error(refusalText(refusal, layer))
}

/** The same for a rule of several layers. */
const throwRefused = (refused: Refused | null): void =>
  throwRefusal(refused?.refusal ?? null, refused?.layer ?? null)

/** A rule of the one layer acted on, naming it when it refuses. */
const naming = (layer: Layer | null, refusal: LayerRefusal | null): Refused | null =>
  refusal && { refusal, layer }

/** The first of `layers` a rule of one layer refuses — the one a refusal of several names. */
function firstRefused(
  layers: readonly Layer[],
  rule: (layer: Layer) => LayerRefusal | null,
): Refused | null {
  if (layers.length === 0) return NO_LAYER
  for (const layer of layers) {
    const refusal = rule(layer)
    if (refusal) return { refusal, layer }
  }
  return null
}

/** Duplicating and grouping: any layers, wherever they hang — one at least. */
const someLayers = (layers: readonly Layer[]): Refused | null =>
  layers.length > 0 ? null : NO_LAYER

/** `image.removeLayer`: never the last layer with pixels to paint on, however many go. */
function removeRefusal(
  state: Pick<CanvasState, 'layers'>,
  layers: readonly Layer[],
): Refused | null {
  if (layers.length === 0) return NO_LAYER
  return canRemoveLayers(state.layers, layers) ? null : { refusal: 'removeLast', layer: layers }
}

/**
 * `image.mergeDown`: one layer, into the one under it at its level, both with pixels of their own;
 * several, into one, each with pixels of its own.
 */
function mergeRefusal(
  state: Pick<CanvasState, 'layers'>,
  layers: readonly Layer[],
): Refused | null {
  const [layer, ...others] = layers
  if (layer && others.length === 0) {
    const below = layerBelow(state.layers, layer.id)
    if (!below) return { refusal: 'mergeNone', layer }
    return holdsPixels(layer) && holdsPixels(below) ? null : { refusal: 'mergeNoPixels', layer }
  }
  return firstRefused(layers, one => (holdsPixels(one) ? null : 'mergeKind'))
}

/**
 * `image.addMask`: a layer the engine masks (pixels, a caption, a shape — not a group nor an
 * adjustment layer), without one yet.
 */
function addMaskRefusal(layer: Layer | null): LayerRefusal | null {
  if (!layer) return 'noLayer'
  if (!holdsPixels(layer)) return 'maskless'
  return layer.mask ? 'maskTaken' : null
}

/** What changes a mask — its switches, deleting it, showing it alone, painting it: needs one. */
export const maskRefusal = (layer: Layer | null): LayerRefusal | null =>
  !layer ? 'noLayer' : layer.mask ? null : 'noMask'

/** A move of layers, by `image.nudge` or the move tool: each one with its position free. */
export const moveRefusal = (layers: readonly Layer[]): Refused | null =>
  firstRefused(layers, layer => (layer.locked.position ? 'positionLocked' : null))

/** The marquee an edit of the selection needs: `image.invertSelection`, `image.moveSelection`. */
export const selectionRefusal = (path: string): LayerRefusal | null =>
  selectionOf(useCanvasViews.getState(), path) ? null : 'noSelection'

/** The crop tool's frame, which `image.crop` without a rectangle and `image.cancelCrop` act on. */
const cropRefusal = (path: string): LayerRefusal | null =>
  cropFrameOf(useCanvasViews.getState(), path) ? null : 'noCropFrame'

/**
 * What an operation on a vector path needs of it — the active one, or the one named: a path at
 * all; an inside to fill or select (`inside`); a segment to stroke, shape or set words on
 * (`segment`).
 */
export function pathRefusal(
  path: VectorPath | null,
  needs: 'any' | 'inside' | 'segment',
): LayerRefusal | null {
  if (!path) return 'noPath'
  if (needs === 'inside') return regionsOf(contoursOf(path.subpaths)).length > 0 ? null : 'pathOpen'
  if (needs === 'segment')
    return path.subpaths.some(subpath => subpath.anchors.length > 1) ? null : 'pathPoint'
  return null
}

/** The active vector path of a held picture, which its operations act on. */
const activePath = (path: string, state: CanvasState): VectorPath | null => {
  const id = activePathOf(useCanvasViews.getState(), path, state)
  return state.paths.find(one => one.id === id) ?? null
}

/** `image.resizeImage`: a size a picture can have (1 to the largest side), other than its own. */
export function resizeRefusal(now: Size, size: Size): LayerRefusal | null {
  if (Math.max(size.width, size.height) > MAX_PICTURE_SIDE || Math.min(size.width, size.height) < 1)
    return 'sizeRange'
  return sameSize(size, now) ? 'sizeSame' : null
}

/** What the arrows move: the selection while a selection tool is armed over one, else null. */
export function nudgedSelection(path: string): CanvasSelection {
  const views = useCanvasViews.getState()
  const selection = selectionOf(views, path)
  return selectsWith(engineToolOf(toolOf(views, path).armed).tool) ? selection : null
}

/**
 * A layer drawn as a flat picture shows it: shown, opaque, normal, unmasked, unclipped, unmoved.
 * What it is called and what it locks are not drawn — a save asks those apart (`needsLayers`).
 */
export const drawsPlain = (layer: Layer): boolean =>
  layer.kind === 'pixel' &&
  layer.visible &&
  layer.opacity === 1 &&
  layer.fillOpacity === 1 &&
  layer.blend === 'normal' &&
  !layer.mask &&
  !layer.clipped &&
  sameValues(layer.transform, IDENTITY)

/** `image.flatten`: anything but the one plain layer it would leave. */
function flattenRefusal(state: Pick<CanvasState, 'layers'>): LayerRefusal | null {
  const [only, ...rest] = state.layers
  return only && rest.length === 0 && drawsPlain(only) ? 'flat' : null
}

/**
 * Ungroup's layers, as drawn: every group named, one inside another named too — each comes apart
 * — and a layer named inside a group named left to that group, which brings it out with the rest.
 * The Layers panel picks a group and what is in it alike; only a layer picked on its own must be
 * a group.
 */
function ungroupedOf(state: Pick<CanvasState, 'layers'>, ids: readonly string[]): Layer[] {
  const wanted = new Set(ids)
  const taken: Layer[] = []
  const walk = (layers: readonly Layer[], inNamed: boolean): void => {
    for (const layer of layers) {
      const named = wanted.has(layer.id)
      if (named && (isGroup(layer) || !inNamed)) taken.push(layer)
      if (isGroup(layer)) walk(layer.children, inNamed || named)
    }
  }
  walk(state.layers, false)
  return taken
}

/**
 * What a rule reads of a held picture: its stack, the one layer acted on (the active one unless
 * named), the layers acted on, taken as the operation takes them, and where a paint of the one
 * layer lands. The three are read only when a rule asks: `refusalAt` runs as a store snapshot on
 * every frame.
 */
type Held = {
  path: string
  state: CanvasState
  readonly layer: Layer | null
  readonly layers: readonly Layer[]
  /**
   * The active layer's mask while the tab paints it and no layer is named — as the engine aims a
   * bucket or a gradient by hand — else the layer's pixels.
   */
  readonly surface: PaintSurface
}

/** An operation on a picture: its action, what it always hands it, the rule it refuses by. */
type PictureOperation = {
  action: string
  input?: Readonly<Record<string, unknown>>
  /**
   * Which layers it acts on, of those named: by default each once, bottom first, one inside a
   * group named with it left to the group (`pickedInOrder`).
   */
  takes?: (state: Pick<CanvasState, 'layers'>, ids: readonly string[]) => Layer[]
  /** A bare refusal is the picture's; a layer's names it (`naming`). */
  rule?: (held: Held) => LayerRefusal | Refused | null
}

/** Image size by a factor, refused as `image.resizeImage` refuses the size it would ask for. */
const scaling = (scale: number): PictureOperation => ({
  action: 'image.resizeImage',
  input: { scale },
  rule: ({ state }) => resizeRefusal(state, sizeWanted(state, { scale })),
})

/**
 * Each operation on a picture's stack, paired once with the layers it takes and the rule it
 * refuses by: its action reads both (`cleared`), and the Image menu, Édition's verbs on a picture,
 * the Layers panel's buttons and menus and Details' mask buttons grey from here (`refusalAt`), so
 * none offers what its action would refuse. One without a rule refuses nothing of its own; each
 * still waits for the picture.
 */
const PICTURE_OPERATIONS = {
  addLayer: { action: 'image.addLayer' },
  rotate: { action: 'image.rotate' },
  flipPicture: { action: 'image.flip' },
  flipLayers: {
    action: 'image.flip',
    input: { layers: true },
    rule: ({ layers }) => moveRefusal(layers),
  },
  scaleHalf: scaling(0.5),
  scaleDouble: scaling(2),
  selectLayers: { action: 'image.selectLayers' },
  selectAll: { action: 'image.selectAll' },
  deselect: { action: 'image.deselect' },
  duplicate: { action: 'image.duplicateLayer', rule: ({ layers }) => someLayers(layers) },
  remove: {
    action: 'image.removeLayer',
    rule: ({ state, layers }) => removeRefusal(state, layers),
  },
  group: { action: 'image.groupLayers', rule: ({ layers }) => someLayers(layers) },
  ungroup: {
    action: 'image.ungroupLayer',
    takes: ungroupedOf,
    rule: ({ layers }) => firstRefused(layers, layer => (isGroup(layer) ? null : 'notGroup')),
  },
  mergeDown: {
    action: 'image.mergeDown',
    rule: ({ state, layers }) => mergeRefusal(state, layers),
  },
  flatten: { action: 'image.flatten', rule: ({ state }) => flattenRefusal(state) },
  invertSelection: { action: 'image.invertSelection', rule: ({ path }) => selectionRefusal(path) },
  fill: {
    action: 'image.fill',
    rule: ({ state, layer, surface }) =>
      naming(layer, paintRefusal(state, layer, surface === 'mask')),
  },
  nudge: {
    action: 'image.nudge',
    rule: ({ path, layers }) => (nudgedSelection(path) ? null : moveRefusal(layers)),
  },
  crop: { action: 'image.crop', rule: ({ path }) => cropRefusal(path) },
  cancelCrop: { action: 'image.cancelCrop', rule: ({ path }) => cropRefusal(path) },
  clearGuides: {
    action: 'image.clearGuides',
    rule: ({ state }) => (state.guides.length > 0 ? null : 'noGuides'),
  },
  addMask: { action: 'image.addMask', rule: ({ layer }) => naming(layer, addMaskRefusal(layer)) },
  addMaskFromSelection: {
    action: 'image.addMask',
    input: { fill: 'selection' },
    rule: ({ path, layer }) => naming(layer, addMaskRefusal(layer) ?? selectionRefusal(path)),
  },
  invertMask: {
    action: 'image.invertMask',
    rule: ({ state, layer }) => naming(layer, paintRefusal(state, layer, true)),
  },
  // A mask, cut into pixels of the layer's own.
  applyMask: {
    action: 'image.applyMask',
    rule: ({ state, layer }) => naming(layer, maskRefusal(layer) ?? paintRefusal(state, layer)),
  },
  deleteMask: {
    action: 'image.deleteMask',
    rule: ({ layer }) => naming(layer, maskRefusal(layer)),
  },
  placeImage: { action: 'image.placeImage' },
  addPath: { action: 'image.addPath' },
  // The active path's: what Details' Paths section acts on.
  removePath: {
    action: 'image.removePath',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'any'),
  },
  pathToSelection: {
    action: 'image.pathToSelection',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'inside'),
  },
  fillPath: {
    action: 'image.fillPath',
    rule: ({ path, state, layer, surface }) =>
      pathRefusal(activePath(path, state), 'inside') ??
      naming(layer, paintRefusal(state, layer, surface === 'mask')),
  },
  strokePath: {
    action: 'image.strokePath',
    rule: ({ path, state, layer, surface }) =>
      pathRefusal(activePath(path, state), 'segment') ??
      naming(layer, paintRefusal(state, layer, surface === 'mask')),
  },
  pathToShape: {
    action: 'image.pathToShape',
    rule: ({ path, state }) => pathRefusal(activePath(path, state), 'segment'),
  },
  removeSlice: {
    action: 'image.removeSlice',
    rule: ({ path, state }) =>
      activeSliceOf(useCanvasViews.getState(), path, state) ? null : 'noSlice',
  },
  exportSlices: {
    action: 'image.exportSlices',
    rule: ({ state }) => (state.slices.length > 0 ? null : 'noSlices'),
  },
} satisfies Record<string, PictureOperation>

export type PictureOperationId = keyof typeof PICTURE_OPERATIONS

export const pictureOperation = (id: PictureOperationId): PictureOperation => PICTURE_OPERATIONS[id]

/** Whom an operation is asked of: the one layer named, and the layers named. */
type Named = { layer?: Layer | null; layers?: readonly Layer[] }

/**
 * The picture at `path` as operation `id` reads it: the one layer named (default the active one),
 * and of the layers named (default those picked in its Layers panel) those the operation takes —
 * each worked out once, and only when read.
 */
export function heldFor(
  id: PictureOperationId,
  path: string,
  state: CanvasState,
  named: Named = {},
): Held {
  const { takes = pickedInOrder } = pictureOperation(id)
  let layers: readonly Layer[] | undefined
  const active = () => layerById(state, state.activeLayerId)
  return {
    path,
    state,
    get layer() {
      return named.layer === undefined ? active() : named.layer
    },
    get surface() {
      const masked = named.layer === undefined && active()?.mask !== undefined
      return masked && toolOf(useCanvasViews.getState(), path).paintsMask ? 'mask' : 'pixels'
    },
    get layers() {
      layers ??= takes(
        state,
        named.layers?.map(layer => layer.id) ?? picksOf(useCanvasViews.getState(), path, state),
      )
      return layers
    },
  }
}

/** Why operation `id` cannot run on `held`, and whom that names; null when it can. */
export function refusedBy(id: PictureOperationId, held: Held): Refused | null {
  const refused = pictureOperation(id).rule?.(held) ?? null
  return typeof refused === 'string' ? { refusal: refused, layer: null } : refused
}

/**
 * The picture as operation `id`'s action acts on it — refused first, as its rows are greyed: the
 * same rule read off the same layers, thrown naming whom.
 */
export function cleared(
  id: PictureOperationId,
  path: string,
  state: CanvasState,
  named: Named = {},
): Held {
  const held = heldFor(id, path, state, named)
  throwRefused(refusedBy(id, held))
  return held
}
