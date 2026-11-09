import { commandId, holding, type Command } from '@/core/history'
import { newId } from '@/helpers/ids'
import { allLayers, layerById, type CanvasState, type Rect } from './canvasState'
import { composedRule, mergeRule, type PaintRefusal } from './paintRule'
import type { MaskFill } from './canvasEngineSupport1'
import { removeLayer, setLayerMask } from './commands'
import {
  cropToRect,
  duplicateLayer,
  flatten,
  mergeDown,
  mergedDown,
  mergedOf,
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
 * - The layers it takes off the stack hand their surfaces to the same keep as they leave: its undo
 *   gives their pixels back, or — the keep gone past the card's budget — stops honestly, rather
 *   than bringing them back empty.
 */
export type StructurePort = TurnPort & {
  /**
   * Copies the surfaces of these layers (null: all of them) for the history entry `owner`, let go
   * when it leaves the history — and holds under it the surfaces of `departing`, the layers and
   * masks the entry takes off the stack, as they leave; the token pours them all back.
   */
  keep: (
    layerIds: readonly string[] | null,
    owner: string,
    departing: readonly string[],
  ) => string | null
  /** `false` when the copies are gone: past the engine's budget, or no engine at all. */
  restore: (token: string) => boolean
  /** Whether the copies kept under `token` are still there: what `restore` would pour back. */
  holds: (token: string) => boolean
  /**
   * Holds one step open for the budget until the release it returns: what it keeps meanwhile is
   * spared, and a `composed` entry holds its parts in one (`Command.hold`).
   */
  hold: () => () => void
  /**
   * Lets go of what the entry `commandId` kept: an apply that could not be done never stands in
   * the history, which would otherwise let go of it.
   */
  release: (commandId: string) => void
  /** Lets go of what is held for these layers (`copyInto`, a surface they left): they will not come. */
  dropPictures: (layerIds: readonly string[]) => void
  /** Whether the tab's page compiles the gradings' passes — WebGL 2: a capability, never a state. */
  gradesPixels: () => boolean
  /**
   * Why the engine cannot draw `aboveIds` into `belowId` as it stands (`mergeReady`), or null:
   * asked as the edit is made, when the engine draws the stack the edit is made on.
   */
  mergeReady: (belowId: string, aboveIds: readonly string[]) => PaintRefusal | null
  /**
   * Lays `aboveIds` into `belowId`, bottom up, the lower layer's whole look baked into its pixels
   * first (`keptByMerge`). Refused (`mergePlan`: a surface not up, the lower layer crushed), nothing
   * is written.
   */
  mergeInto: (belowId: string, aboveIds: readonly string[]) => PaintRefusal | null
  /** Why the engine cannot compose the picture now, or null — asked as the edit is made. */
  flattenReady: () => PaintRefusal | null
  /** The whole picture, composed for the layer `layerId` is about to be. */
  flattenInto: (layerId: string) => PaintRefusal | null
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
 * An edit's pixel half: what it reads off the stack it is applied on — worked out once per state
 * and handed to the rest —, the surfaces it keeps, the change, what it lets go of when its entry
 * will never stand (`discard`), and the rules it is held to besides its stack's own, each a reason
 * or null: `pure`, read on the state each apply is handed as well as when the edit is made (a redo,
 * a jump in the history, never ask `refuses`), and `ready`, the engine's, asked only when the edit
 * is made — the one moment the engine is known to draw the stack it is made on.
 */
type PixelHalf<R> = {
  read: (state: CanvasState) => R
  kept: (read: R, state: CanvasState) => Kept
  change: (read: R, before: CanvasState, after: CanvasState) => boolean | void
  discard?: () => void
  pure?: (read: R, state: CanvasState) => PaintRefusal | null
  ready?: (read: R) => PaintRefusal | null
}

/** What an edit reads off its stack when its rules and its change need nothing of it. */
const readsNothing = (): null => null

/** The surfaces a step from `before` to `after` takes off the stack: layers gone, their masks. */
function departingOf(before: CanvasState, after: CanvasState): string[] {
  const staying = new Set(allLayers(after.layers).map(layer => layer.id))
  return allLayers(before.layers)
    .filter(layer => !staying.has(layer.id))
    .flatMap(layer => (layer.mask ? [layer.id, maskKey(layer.id)] : [layer.id]))
}

/**
 * One structural edit as one history entry, under an id of its own — its kind and a token: what
 * it keeps is owned by that id, let go when the entry leaves the history. Shared by every crop, an
 * older crop's keep stayed while a later crop did. Two such steps never merge into one, whatever
 * gesture runs them.
 *
 * Each apply and each revert first brings the engine to the stack it starts from (`sync`): a redo
 * or a jump replays the history before the store hands the engine what it ends on, and what is
 * kept, changed and poured back must be that stack's. Where it ends, the store hands it over: the
 * state it writes, or the same again when a step failed half through (`rehand`). A move that
 * cannot be done — its rule refusing that stack, the engine still unable to draw it, the pixels an
 * undo pours back gone — says so (`failed`), and the history takes it out. A stack the edit has
 * nothing to do on is left as it is, nothing kept nor changed: not a failure.
 */
function withPixels<R>(
  command: Command<CanvasState>,
  port: StructurePort,
  half: PixelHalf<R>,
): Command<CanvasState> {
  const id = commandId(command.id, [newId()])
  let token: string | null = null
  let failed = false
  // The read and the rule of the last state asked about: `refuses`, then the apply that follows on
  // the same state, read it once.
  let ruled: { state: CanvasState; read: R; refusal: PaintRefusal | null } | null = null
  const ruleOn = (state: CanvasState) => {
    if (ruled?.state !== state) {
      const read = half.read(state)
      ruled = { state, read, refusal: half.pure?.(read, state) ?? null }
    }
    return ruled
  }
  const discard = () => {
    token = null
    port.release(id)
    half.discard?.()
  }

  return {
    id,
    refuses: state => {
      if (command.refuses?.(state)) return true
      const { read, refusal } = ruleOn(state)
      return (refusal ?? half.ready?.(read) ?? null) !== null
    },
    failed: () => failed,
    discard,
    canRevert: () => token === null || port.holds(token),
    hold: port.hold,
    // Each one step for the budget: what it keeps is spared until it is over.
    apply: state =>
      holding(port.hold, () => {
        // Nothing kept by an earlier apply is this one's: a later ⌘Z must never pour it back.
        token = null
        failed = false
        port.sync(state)
        const { read, refusal } = ruleOn(state)
        // Served once, to the apply that follows `refuses`: a redo reads its own state afresh.
        ruled = null
        if (refusal !== null) {
          failed = true
          return state
        }
        const next = command.apply(state)
        // Its own rule refusing the stack a redo hands it: not done. Nothing to do on this stack — a
        // part of a gesture whose layer has none — is no failure: a gesture is still made when one
        // of its parts does not move (`composed`).
        if (command.failed?.()) {
          failed = true
          return state
        }
        if (next === state) return state
        const wanted = half.kept(read, state)
        const departing = departingOf(state, next)
        token =
          wanted === 'none' && departing.length === 0
            ? null
            : port.keep(wanted === 'all' ? null : wanted === 'none' ? [] : wanted, id, departing)
        if (half.change(read, state, next) !== false) return next
        // The engine, at the stack, still could not draw it: what it holds goes with it.
        discard()
        failed = true
        return state
      }),
    revert: state =>
      holding(port.hold, () => {
        failed = false
        port.sync(state)
        const back = command.revert(state)
        if (token === null || port.restore(token)) return back
        failed = true
        return state
      }),
  }
}

/** What a merge draws on a stack: its shown layers, the one the others go into first. */
type Merged = { below: string; above: readonly string[] } | null

/**
 * A merge as one entry with its pixels: the lower layer kept, its mask too — the merged layer
 * keeps none (`keptByMerge`), and a mask that leaves while its layer stays is let go, so ⌘Z would
 * bring it back white —, the others laid into it bottom up, on the stack each apply is handed,
 * its rule read there too (`mergeRule`).
 */
function mergeKeeping(
  command: Command<CanvasState>,
  mergedOn: (state: CanvasState) => Merged,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(command, port, {
    read: mergedOn,
    kept: merged => (merged ? [merged.below, maskKey(merged.below)] : 'none'),
    change: merged => !merged || port.mergeInto(merged.below, merged.above) === null,
    pure: (merged, state) =>
      merged && mergeRule(state, merged.below, merged.above, port.gradesPixels()),
    ready: merged => merged && port.mergeReady(merged.below, merged.above),
  })
}

/** The armed layer drawn into the one below it, which keeps its name; ⌘Z separates them again. */
export const mergeDownKeeping = (id: string, port: StructurePort): Command<CanvasState> =>
  mergeKeeping(
    mergeDown(id),
    state => {
      const pair = mergedDown(state, id)
      return pair && { below: pair.below.id, above: [id] }
    },
    port,
  )

/**
 * Several layers drawn into the bottom one, bottom up, as they were seen — the shown ones, what
 * `mergeLayers` records; ⌘Z separates them again.
 */
export const mergeLayersKeeping = (
  ids: readonly string[],
  port: StructurePort,
): Command<CanvasState> =>
  mergeKeeping(
    mergeLayers(ids),
    state => {
      const [below, ...above] = mergedOf(state, ids)
      return below ? { below: below.id, above: above.map(layer => layer.id) } : null
    },
    port,
  )

/**
 * A layer taken off the stack — a group with everything in it —, its surfaces held by its entry as
 * they leave: ⌘Z gives them back with their pixels, or says it cannot.
 */
export const removeLayerKeeping = (id: string, port: StructurePort): Command<CanvasState> =>
  withPixels(removeLayer(id), port, {
    read: readsNothing,
    kept: () => 'none',
    change: () => undefined,
  })

/** The whole stack composed into one layer; ⌘Z gives every layer back. */
export function flattenKeeping(
  layerId: string,
  name: string,
  port: StructurePort,
): Command<CanvasState> {
  return withPixels(flatten(layerId, name), port, {
    read: readsNothing,
    kept: () => 'none',
    change: () => port.flattenInto(layerId) === null,
    pure: (_, state) => composedRule(state, port.gradesPixels()),
    ready: () => port.flattenReady(),
  })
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
  // What the last apply copied into: held for layers that only come once the stack has them.
  let copied: string[] = []
  return withPixels(duplicateLayer(id, copyId, name, newId), port, {
    read: readsNothing,
    kept: () => 'none',
    change: (_, before, after) => {
      const source = layerById(before, id)
      const copy = layerById(after, copyId)
      if (!source || !copy) return
      // `copyOf` keeps the subtree's order, so the two walks pair each layer with its copy.
      const copies = allLayers([copy])
      copied = copies.map(layer => layer.id)
      allLayers([source]).forEach((layer, at) => {
        const target = copies[at]
        if (target) port.copyInto(layer.id, target.id)
      })
    },
    discard: () => port.dropPictures(copied),
  })
}

/**
 * The document cut to `rect`, everything seen inside it kept where it was seen; ⌘Z gives back the
 * frame AND the pixels it cut away. The surfaces are recut as the stack before the crop places
 * them — the same reading the command's own half takes (`reframed`).
 */
export function cropKeeping(rect: Rect, port: StructurePort): Command<CanvasState> {
  return withPixels(cropToRect(rect), port, {
    read: readsNothing,
    kept: () => 'all',
    change: (_, before) => port.cropSurfaces(rect, reframed(before, rect).carries),
  })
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
  return withPixels(resizeImage(width, height), port, {
    read: readsNothing,
    kept: () => 'all',
    change: () => port.resampleSurfaces({ width, height }),
  })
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
  return withPixels(resizeCanvas(width, height), port, {
    read: readsNothing,
    // A canvas that only grows cuts nothing — every surface keeps its corner — so an undo has
    // nothing to pour back.
    kept: (_, state) => (width >= state.width && height >= state.height ? 'none' : 'all'),
    change: (_, before) => port.recutSurfaces(frame, reframed(before, frame).carries),
  })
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
  return withPixels(maskStep('add', layerId, { enabled: true, linked: true }), port, {
    read: readsNothing,
    kept: () => 'none',
    change: () => port.fillMask(layerId, fill),
  })
}

/** The mask taken off the layer, its pixels kept for ⌘Z — a mask is never held on its own. */
export function deleteMaskKeeping(layerId: string, port: StructurePort): Command<CanvasState> {
  return withPixels(maskStep('delete', layerId, undefined), port, {
    read: readsNothing,
    kept: () => [maskKey(layerId)],
    change: () => {},
  })
}

/**
 * The mask applied: the layer's pixels cut by it for good, then the mask taken off. ⌘Z gives both
 * back as they were.
 */
export function applyMaskKeeping(layerId: string, port: StructurePort): Command<CanvasState> {
  return withPixels(maskStep('apply', layerId, undefined), port, {
    read: readsNothing,
    kept: () => [layerId, maskKey(layerId)],
    change: () => port.applyMask(layerId),
  })
}

/**
 * A mask inverted: its own undo, so both ways run it again and nothing is kept — on the engine
 * brought to the stack the step starts from (`sync`).
 */
export function invertMaskStep(layerId: string, port: StructurePort): Command<CanvasState> {
  const invert = (state: CanvasState) => {
    port.sync(state)
    port.invertMask(layerId)
    return state
  }
  return { id: `mask:invert:${layerId}`, apply: invert, revert: invert, relative: true }
}
