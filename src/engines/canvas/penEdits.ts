/**
 * What the pen does with a press and its drag, as Photoshop's pen does it — pure, so it can be
 * tested without a GPU: the engine reads the hand, this says what becomes of the path.
 *
 * A press on empty canvas starts a subpath, and each press after it lays the next anchor: a click
 * a corner, a drag a smooth point whose handles follow the hand (⌥ during the drag breaks them).
 * A press on the subpath's first anchor closes it. With no subpath under way, a press on a segment
 * adds an anchor to it, on an anchor deletes it — on the last anchor of an open subpath it goes on
 * drawing from there — and on a handle pulls it. ⌥ on an anchor makes it a corner, or pulls fresh
 * handles out of it; ⌥ on a handle pulls it alone. ⌘ is the direct selection: a press on an anchor
 * selects it — ⇧ adds it to the selection, or takes it out — and its drag moves every selected
 * anchor with its handles; on a handle it pulls it. ⇧ holds what is laid or pulled to 45°. The
 * anchor just laid is the one selected, as Photoshop shows it filled: Delete takes the selected
 * anchors out (`withoutAnchors`).
 */
import { cachedOn } from '../core/cachedOn'
import type { Point } from '../core/geometry'
import type { Subpath } from './canvasLayers'
import { layerById, type CanvasState, type ShapeLayer } from './canvasState'
import { outlineOnPage } from './commands'
import { constrainedTo } from './shapeGeometry'
import {
  appended,
  closedAt,
  cornerAt,
  cornered,
  holdsRef,
  movedAnchors,
  pulled,
  splitAt,
  withAnchor,
  withHandle,
  withoutAnchor,
  type AnchorRef,
  type PathHit,
} from './vectorPath'

/** The keys a press and a drag read. */
export type PenKeys = { shiftKey: boolean; altKey: boolean; metaKey: boolean }

/** What the pen edits: a vector path of the picture, or a shape layer's outline (`outlineOf`). */
export type PenTarget = { kind: 'path'; id: string } | { kind: 'shape'; layerId: string }

/** What the pen edits as it stands: which, and its subpaths in the document's pixels. */
export type PenAim = { target: PenTarget; subpaths: Subpath[] }

/** What names a target, the same for the same one: what a selection or a subpath is held by. */
export const targetKey = (target: PenTarget): string =>
  target.kind === 'path' ? target.id : `shape:${target.layerId}`

/** Whether a shape's outline is locked: by its pixels, which it draws, or by its place. */
export const outlineLocked = (layer: ShapeLayer): boolean =>
  layer.locked.pixels || layer.locked.position

/** Each stack's active shape outline on the page, mapped once: the pen asks at every move. */
const OUTLINES = new WeakMap<CanvasState, Subpath[]>()

/**
 * The shape layer whose outline the pen edits in `state`, its outline locked or not: the active
 * layer when it is a shape and no vector path, `activePathId`, is active — as Photoshop's pen and
 * direct selection edit a selected shape layer's path. What a call refuses a locked one by.
 */
export function penShapeOf(state: CanvasState, activePathId: string | null): ShapeLayer | null {
  if (state.paths.some(one => one.id === activePathId)) return null
  const layer = layerById(state, state.activeLayerId)
  return layer?.kind === 'shape' ? layer : null
}

/**
 * What the pen edits in `state`: the active vector path, `activePathId`; with none, the active
 * shape layer's outline when it is not locked (`penShapeOf`); else nothing, and a press starts a
 * path.
 */
export function penTargetOf(state: CanvasState, activePathId: string | null): PenAim | null {
  const shape = penShapeOf(state, activePathId)
  if (shape) {
    if (outlineLocked(shape)) return null
    const subpaths = cachedOn(OUTLINES, state, () => outlineOnPage(state, shape))
    return { target: { kind: 'shape', layerId: shape.id }, subpaths }
  }
  const path = state.paths.find(one => one.id === activePathId)
  return path ? { target: { kind: 'path', id: path.id }, subpaths: path.subpaths } : null
}

/** What the drag after a press does to the path. */
export type PenEdit =
  /** The anchor just laid — or the first one, closed on: its handles follow the hand. */
  | { kind: 'pull'; subpath: number; index: number; held: Point | null }
  /** ⌘: the selected anchors dragged, each with both its handles, from where the press took them. */
  | { kind: 'anchors'; picked: AnchorRef[] }
  /** A handle pulled — alone when `breaking`, its smooth point's other one turning with it else. */
  | { kind: 'handle'; subpath: number; index: number; end: 'in' | 'out'; breaking: boolean }
  /** ⌥ on an anchor: the press made it a corner, a drag pulls fresh handles out of it. */
  | { kind: 'convert'; subpath: number; index: number }
  /** The press did all there was to do: an anchor added or deleted, a subpath taken up again. */
  | { kind: 'none' }

/**
 * A press of the pen: the path as it leaves it, what the drag will do, which subpath the next press
 * goes on drawing — null, the next one starts another — and the anchors it leaves selected.
 */
export type PenPress = {
  subpaths: Subpath[]
  edit: PenEdit
  open: number | null
  selected: AnchorRef[]
}

/** `point`, or with ⇧ its direction from `from` held to the nearest 45°. */
const held = (from: Point, point: Point, shift: boolean): Point =>
  constrainedTo('line', from, point, shift)

/** The subpath taken up at its last anchor, which the next press draws on from, that one selected. */
const resumed = (subpaths: Subpath[], at: number): PenPress => ({
  subpaths,
  edit: { kind: 'none' },
  open: at,
  selected: [{ subpath: at, index: (subpaths[at]?.anchors.length ?? 1) - 1 }],
})

/**
 * What ⌘ on anchor `hit` leaves selected, `selected` the anchors selected before: ⇧ adds it, or
 * takes it out; without, it alone — unless it is selected already, which keeps them all for its drag.
 */
function pickedWith(selected: readonly AnchorRef[], hit: AnchorRef, adding: boolean): AnchorRef[] {
  const ref = { subpath: hit.subpath, index: hit.index }
  const already = holdsRef(selected, ref.subpath, ref.index)
  if (adding)
    return already
      ? selected.filter(one => one.subpath !== ref.subpath || one.index !== ref.index)
      : [...selected, ref]
  return already ? [...selected] : [ref]
}

/**
 * What a press at `point` does, with `hit` what lies under it on the active path (`hitPath`),
 * `open` the subpath under way, or null, and `selected` the anchors selected — itself null when a
 * press there does nothing.
 */
export function penPress(
  subpaths: Subpath[],
  hit: PathHit | null,
  open: number | null,
  point: Point,
  keys: PenKeys,
  selected: readonly AnchorRef[] = [],
): PenPress | null {
  if (keys.metaKey) {
    if (hit?.kind === 'handle')
      return { subpaths, edit: { ...hit, breaking: keys.altKey }, open, selected: [...selected] }
    if (hit?.kind === 'anchor') {
      const picked = pickedWith(selected, hit, keys.shiftKey)
      // ⇧ taking the anchor out only deselects it: the drag moves nothing it did not press on.
      const dropped = !holdsRef(picked, hit.subpath, hit.index)
      const edit: PenEdit = dropped ? { kind: 'none' } : { kind: 'anchors', picked }
      return { subpaths, edit, open, selected: picked }
    }
    // ⌘ on nothing lets go of the subpath under way, as it deselects the path in Photoshop.
    return { subpaths, edit: { kind: 'none' }, open: null, selected: [] }
  }
  if (keys.altKey && hit?.kind === 'handle')
    return { subpaths, edit: { ...hit, breaking: true }, open, selected: [] }
  if (keys.altKey && hit?.kind === 'anchor')
    return {
      subpaths: withAnchor(subpaths, hit.subpath, hit.index, cornered),
      edit: { kind: 'convert', subpath: hit.subpath, index: hit.index },
      open,
      selected: [],
    }
  const drawing = open === null ? undefined : subpaths[open]
  if (open !== null && drawing && !drawing.closed) return extended(subpaths, open, hit, point, keys)
  return editedAt(subpaths, hit, point)
}

/** A press while subpath `open` is under way: it closes it on its first anchor, else lays the next. */
function extended(
  subpaths: Subpath[],
  open: number,
  hit: PathHit | null,
  point: Point,
  keys: PenKeys,
): PenPress {
  const anchors = subpaths[open]?.anchors ?? []
  const first = anchors[0]
  if (hit?.kind === 'anchor' && hit.subpath === open && hit.index === 0 && anchors.length > 1)
    return {
      subpaths: closedAt(subpaths, open),
      edit: { kind: 'pull', subpath: open, index: 0, held: first?.in ?? null },
      open: null,
      selected: [{ subpath: open, index: 0 }],
    }
  const last = anchors.at(-1)
  const at = last ? held(last, point, keys.shiftKey) : point
  return {
    subpaths: appended(subpaths, open, cornerAt(at)),
    edit: { kind: 'pull', subpath: open, index: anchors.length, held: null },
    open,
    selected: [{ subpath: open, index: anchors.length }],
  }
}

/** A press with no subpath under way: on the path it edits it, elsewhere it starts a subpath. */
function editedAt(subpaths: Subpath[], hit: PathHit | null, point: Point): PenPress {
  if (hit?.kind === 'handle')
    return { subpaths, edit: { ...hit, breaking: false }, open: null, selected: [] }
  if (hit?.kind === 'anchor') {
    const subpath = subpaths[hit.subpath]
    const last = subpath && !subpath.closed && hit.index === subpath.anchors.length - 1
    if (last && subpath.anchors.length > 1) return resumed(subpaths, hit.subpath)
    return {
      subpaths: withoutAnchor(subpaths, hit.subpath, hit.index),
      edit: { kind: 'none' },
      open: null,
      selected: [],
    }
  }
  if (hit?.kind === 'segment')
    return {
      subpaths: splitAt(subpaths, hit.subpath, hit.index, hit.t),
      edit: { kind: 'none' },
      open: null,
      selected: [{ subpath: hit.subpath, index: hit.index + 1 }],
    }
  const started = subpaths.length
  return {
    subpaths: appended(subpaths, started, cornerAt(point)),
    edit: { kind: 'pull', subpath: started, index: 0, held: null },
    open: started,
    selected: [{ subpath: started, index: 0 }],
  }
}

/**
 * The path as a drag of the hand to `point` leaves it, written whole from `base` — the path as the
 * press left it — and the edit as it now stands: a pull keeps the `in` handle it had while ⌥ was
 * up, so pressing ⌥ mid-drag freezes it where it was.
 */
export function penDrag(
  base: readonly Subpath[],
  edit: PenEdit,
  from: Point,
  point: Point,
  keys: Pick<PenKeys, 'shiftKey' | 'altKey'>,
): { subpaths: Subpath[]; edit: PenEdit } {
  if (edit.kind === 'none') return { subpaths: [...base], edit }
  if (edit.kind === 'anchors')
    return { subpaths: movedAnchors(base, edit.picked, point.x - from.x, point.y - from.y), edit }
  const anchor = base[edit.subpath]?.anchors[edit.index]
  if (!anchor) return { subpaths: [...base], edit }
  const to = held(anchor, point, keys.shiftKey)
  if (edit.kind === 'pull') {
    const next = pulled(anchor, to, keys.altKey, edit.held)
    const kept = keys.altKey ? edit.held : next.in
    return {
      subpaths: withAnchor(base, edit.subpath, edit.index, () => next),
      edit: { ...edit, held: kept },
    }
  }
  if (edit.kind === 'handle') {
    const breaking = edit.breaking || keys.altKey
    return {
      subpaths: withAnchor(base, edit.subpath, edit.index, one =>
        withHandle(one, edit.end, to, breaking),
      ),
      edit,
    }
  }
  return {
    subpaths: withAnchor(base, edit.subpath, edit.index, one => pulled(one, to, keys.altKey)),
    edit,
  }
}

/** What the pen offers where it rests — the mark its cursor wears. */
export type PenMark = 'start' | 'add' | 'remove' | 'close' | 'resume' | 'convert' | 'direct' | null

/** The mark of a press there: what `penPress` would do, said before it does it. */
export function penMark(
  subpaths: readonly Subpath[],
  hit: PathHit | null,
  open: number | null,
  keys: Pick<PenKeys, 'altKey' | 'metaKey'>,
): PenMark {
  if (keys.metaKey) return 'direct'
  if (keys.altKey && (hit?.kind === 'anchor' || hit?.kind === 'handle')) return 'convert'
  const drawing = open === null ? undefined : subpaths[open]
  if (open !== null && drawing && !drawing.closed)
    return hit?.kind === 'anchor' && hit.subpath === open && hit.index === 0 ? 'close' : null
  if (hit?.kind === 'handle') return 'direct'
  if (hit?.kind === 'segment') return 'add'
  if (hit?.kind === 'anchor') {
    const subpath = subpaths[hit.subpath]
    const last = subpath && !subpath.closed && hit.index === subpath.anchors.length - 1
    return last && subpath.anchors.length > 1 ? 'resume' : 'remove'
  }
  return 'start'
}
