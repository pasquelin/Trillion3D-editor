import { commandId, type Command } from '@/core/history'
import { newId } from '@/helpers/ids'
import {
  allLayers,
  layerBelow,
  layerById,
  pickedInOrder,
  type CanvasState,
  type Rect,
} from './canvasState'
import type { MaskFill } from './canvasEngineSupport1'
import { setLayerMask } from './commands'
import {
  cropToRect,
  duplicateLayer,
  flatten,
  mergeDown,
  mergeLayers,
  resizeCanvas,
  resizeImage,
  type TurnPort,
} from './commandsStructure'
import type { Size } from '../core/geometry'
import { maskKey } from './compositor'
import { reframed, type Carries } from './reframe'

/**
 * The structural edits whose pixels change with the stack — the editor's addition to ADS, whose
 * engine did the pixel half before the command and never undid it. Here each one is a single
 * history entry that does both halves, and both again on redo:
 *
 * - `change` runs on the engine BEFORE the stack moves, at every apply — a redo replays it against
 *   the stack its undo put back, which still holds every layer it reads.
 * - The surfaces it is about to change are copied first, and the revert pours them back.
 *
 * A layer that only leaves the stack needs neither: the engine holds a departed layer's surface
 * and hands it back when an undo returns the layer.
 */
export type StructurePort = TurnPort & {
  /**
   * Copies the surfaces of these layers (null: all of them) for the history entry `owner`, let go
   * when it leaves the history; the token pours them back.
   */
  keep: (layerIds: readonly string[] | null, owner: string) => string | null
  /** `false` when the copies are gone: past the engine's budget, or no engine at all. */
  restore: (token: string) => boolean
  /** The entry can no longer be undone as it was done: it leaves the history. */
  lost: (commandId: string) => void
  mergeInto: (belowId: string, aboveId: string) => void
  flattenInto: (layerId: string) => void
  copyInto: (sourceId: string, targetId: string) => void
  /** Every surface recut to `rect`'s size, each as `carries` says, and the marquee let go. */
  cropSurfaces: (rect: Rect, carries: Carries) => void
  /** Every surface recut to the frame `frame` names, each as `carries` says. */
  recutSurfaces: (frame: Rect, carries: Carries) => void
  resampleSurfaces: (size: Size) => void
  fillMask: (layerId: string, fill: MaskFill) => void
  applyMask: (layerId: string) => void
  invertMask: (layerId: string) => void
}

/** What a structural edit keeps before it runs: these layers, all of them, or nothing. */
type Kept = readonly string[] | 'all' | 'none'

/**
 * One structural edit as one history entry, under an id of its own — its kind and a token: what
 * it keeps is owned by that id, let go when the entry leaves the history, and reported lost under
 * it (`forget` cuts at the first entry holding it). Shared by every crop, an older crop's keep
 * stayed while a later crop did, and a lost one cut the history at the wrong crop. Two such steps
 * never merge into one, whatever gesture runs them.
 */
function withPixels(
  command: Command<CanvasState>,
  port: StructurePort,
  kept: (state: CanvasState) => Kept,
  change: (before: CanvasState, after: CanvasState) => void,
): Command<CanvasState> {
  const id = commandId(command.id, [newId()])
  let token: string | null = null

  return {
    id,
    refuses: command.refuses,
    apply: state => {
      const wanted = kept(state)
      token = wanted === 'none' ? null : port.keep(wanted === 'all' ? null : wanted, id)
      const next = command.apply(state)
      change(state, next)
      return next
    },
    revert: state => {
      const back = command.revert(state)
      if (token !== null && !port.restore(token)) port.lost(id)
      return back
    },
  }
}

/** The armed layer drawn into the one below it, which keeps its name; ⌘Z separates them again. */
export function mergeDownKeeping(id: string, port: StructurePort): Command<CanvasState> {
  const belowOf = (state: CanvasState) => layerBelow(state.layers, id)
  return withPixels(
    mergeDown(id),
    port,
    state => {
      const below = belowOf(state)
      return below ? [below.id] : 'none'
    },
    before => {
      const below = belowOf(before)
      if (below) port.mergeInto(below.id, id)
    },
  )
}

/**
 * Several layers drawn into the bottom one, bottom up, as they were seen — what `mergeLayers`
 * records; ⌘Z separates them again.
 */
export function mergeLayersKeeping(
  ids: readonly string[],
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(
    mergeLayers(ids),
    port,
    state => {
      const [bottom] = pickedInOrder(state, ids)
      return bottom ? [bottom.id] : 'none'
    },
    before => {
      const [bottom, ...above] = pickedInOrder(before, ids)
      if (bottom) for (const layer of above) port.mergeInto(bottom.id, layer.id)
    },
  )
}

/** The whole stack composed into one layer; ⌘Z gives every layer back. */
export function flattenKeeping(
  layerId: string,
  name: string,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(
    flatten(layerId, name),
    port,
    () => 'none',
    () => port.flattenInto(layerId),
  )
}

/**
 * A copy of a layer above it, with its pixels and its mask's — a group's children each with their
 * own. ADS's duplicate copied the stack's entry and left the copy blank.
 */
export function duplicateKeeping(
  id: string,
  copyId: string,
  name: string,
  newId: () => string,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(
    duplicateLayer(id, copyId, name, newId),
    port,
    () => 'none',
    (before, after) => {
      const source = layerById(before, id)
      const copy = layerById(after, copyId)
      if (!source || !copy) return
      // `copyOf` keeps the subtree's order, so the two walks pair each layer with its copy.
      const copies = allLayers([copy])
      allLayers([source]).forEach((layer, at) => {
        const target = copies[at]
        if (target) port.copyInto(layer.id, target.id)
      })
    },
  )
}

/**
 * The document cut to `rect`, everything seen inside it kept where it was seen; ⌘Z gives back the
 * frame AND the pixels it cut away. The surfaces are recut as the stack before the crop places
 * them — the same reading the command's own half takes (`reframed`).
 */
export function cropKeeping(rect: Rect, port: StructurePort): Command<CanvasState> {
  return withPixels(
    cropToRect(rect),
    port,
    () => 'all',
    before => port.cropSurfaces(rect, reframed(before, rect).carries),
  )
}

/**
 * Image size: every pixel resampled to `width` × `height`; ⌘Z gives back the pixels as they were,
 * which a resample down and up again would not.
 */
export function resampleKeeping(
  width: number,
  height: number,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(
    resizeImage(width, height),
    port,
    () => 'all',
    () => port.resampleSurfaces({ width, height }),
  )
}

/**
 * The frame resized, the layers kept where they are seen. Shrinking cuts what falls out of the
 * frame, and ⌘Z gives it back.
 */
export function resizeCanvasKeeping(
  width: number,
  height: number,
  port: StructurePort,
): Command<CanvasState> {
  const frame = { x: 0, y: 0, width, height }
  return withPixels(
    resizeCanvas(width, height),
    port,
    // A canvas that only grows cuts nothing — every surface keeps its corner — so an undo has
    // nothing to pour back.
    state => (width >= state.width && height >= state.height ? 'none' : 'all'),
    before => port.recutSurfaces(frame, reframed(before, frame).carries),
  )
}

/** The layer's mask set as one entry of its own: a mask added, deleted or applied is not a setting. */
const maskStep = (
  label: string,
  layerId: string,
  mask: { enabled: boolean; linked: boolean } | undefined,
) => ({
  ...setLayerMask(layerId, mask),
  id: `mask:${label}:${layerId}`,
})

/**
 * A mask given to a layer, filled as asked — everything shown, everything hidden, or the
 * selection. The fill runs again on a redo: a mask's surface goes with the mask, and comes back
 * white.
 */
export function addMaskKeeping(
  layerId: string,
  fill: MaskFill,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(
    maskStep('add', layerId, { enabled: true, linked: true }),
    port,
    () => 'none',
    () => port.fillMask(layerId, fill),
  )
}

/** The mask taken off the layer, its pixels kept for ⌘Z — a mask is never held on its own. */
export function deleteMaskKeeping(layerId: string, port: StructurePort): Command<CanvasState> {
  return withPixels(
    maskStep('delete', layerId, undefined),
    port,
    () => [maskKey(layerId)],
    () => {},
  )
}

/**
 * The mask applied: the layer's pixels cut by it for good, then the mask taken off. ⌘Z gives both
 * back as they were.
 */
export function applyMaskKeeping(layerId: string, port: StructurePort): Command<CanvasState> {
  return withPixels(
    maskStep('apply', layerId, undefined),
    port,
    () => [layerId, maskKey(layerId)],
    () => port.applyMask(layerId),
  )
}

/** A mask inverted: its own undo, so both ways run it again and nothing is kept. */
export function invertMaskStep(layerId: string, port: StructurePort): Command<CanvasState> {
  const invert = (state: CanvasState) => {
    port.invertMask(layerId)
    return state
  }
  return { id: `mask:invert:${layerId}`, apply: invert, revert: invert }
}
