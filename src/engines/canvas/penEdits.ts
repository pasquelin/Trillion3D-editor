/**
 * What the pen does with a press and its drag, as Photoshop's pen does it — pure, so it can be
 * tested without a GPU: the engine reads the hand, this says what becomes of the path.
 *
 * A press on empty canvas starts a subpath, and each press after it lays the next anchor: a click
 * a corner, a drag a smooth point whose handles follow the hand (⌥ during the drag breaks them).
 * A press on the subpath's first anchor closes it. With no subpath under way, a press on a segment
 * adds an anchor to it, on an anchor deletes it — on the last anchor of an open subpath it goes on
 * drawing from there — and on a handle pulls it. ⌥ on an anchor makes it a corner, or pulls fresh
 * handles out of it; ⌥ on a handle pulls it alone. ⌘ is the direct selection: it drags an anchor
 * with its handles, or a handle. ⇧ holds what is laid or pulled to 45°.
 */
import type { Point } from '../core/geometry'
import type { Subpath } from './canvasLayers'
import { constrainedTo } from './shapeGeometry'
import {
  appended,
  closedAt,
  cornerAt,
  cornered,
  pulled,
  shifted,
  splitAt,
  withAnchor,
  withHandle,
  withoutAnchor,
  type PathHit,
} from './vectorPath'

/** The keys a press and a drag read. */
export type PenKeys = { shiftKey: boolean; altKey: boolean; metaKey: boolean }

/** What the drag after a press does to the path. */
export type PenEdit =
  /** The anchor just laid — or the first one, closed on: its handles follow the hand. */
  | { kind: 'pull'; subpath: number; index: number; held: Point | null }
  /** ⌘: the anchor dragged with both its handles, from where the press took it. */
  | { kind: 'anchor'; subpath: number; index: number }
  /** A handle pulled — alone when `breaking`, its smooth point's other one turning with it else. */
  | { kind: 'handle'; subpath: number; index: number; end: 'in' | 'out'; breaking: boolean }
  /** ⌥ on an anchor: the press made it a corner, a drag pulls fresh handles out of it. */
  | { kind: 'convert'; subpath: number; index: number }
  /** The press did all there was to do: an anchor added or deleted, a subpath taken up again. */
  | { kind: 'none' }

/**
 * A press of the pen: the path as it leaves it, what the drag will do, and which subpath the
 * next press goes on drawing — null, the next one starts another.
 */
export type PenPress = { subpaths: Subpath[]; edit: PenEdit; open: number | null }

/** `point`, or with ⇧ its direction from `from` held to the nearest 45°. */
const held = (from: Point, point: Point, shift: boolean): Point =>
  constrainedTo('line', from, point, shift)

/** The subpath taken up at its last anchor, which the next press draws on from. */
const resumed = (subpaths: Subpath[], at: number): PenPress => ({
  subpaths,
  edit: { kind: 'none' },
  open: at,
})

/**
 * What a press at `point` does, with `hit` what lies under it on the active path (`hitPath`) and
 * `open` the subpath under way, or null — itself null when a press there does nothing.
 */
export function penPress(
  subpaths: Subpath[],
  hit: PathHit | null,
  open: number | null,
  point: Point,
  keys: PenKeys,
): PenPress | null {
  if (keys.metaKey) {
    if (hit?.kind === 'handle') return { subpaths, edit: { ...hit, breaking: keys.altKey }, open }
    if (hit?.kind === 'anchor') return { subpaths, edit: { ...hit }, open }
    // ⌘ on nothing lets go of the subpath under way, as it deselects the path in Photoshop.
    return { subpaths, edit: { kind: 'none' }, open: null }
  }
  if (keys.altKey && hit?.kind === 'handle')
    return { subpaths, edit: { ...hit, breaking: true }, open }
  if (keys.altKey && hit?.kind === 'anchor')
    return {
      subpaths: withAnchor(subpaths, hit.subpath, hit.index, cornered),
      edit: { kind: 'convert', subpath: hit.subpath, index: hit.index },
      open,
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
    }
  const last = anchors.at(-1)
  const at = last ? held(last, point, keys.shiftKey) : point
  return {
    subpaths: appended(subpaths, open, cornerAt(at)),
    edit: { kind: 'pull', subpath: open, index: anchors.length, held: null },
    open,
  }
}

/** A press with no subpath under way: on the path it edits it, elsewhere it starts a subpath. */
function editedAt(subpaths: Subpath[], hit: PathHit | null, point: Point): PenPress {
  if (hit?.kind === 'handle') return { subpaths, edit: { ...hit, breaking: false }, open: null }
  if (hit?.kind === 'anchor') {
    const subpath = subpaths[hit.subpath]
    const last = subpath && !subpath.closed && hit.index === subpath.anchors.length - 1
    if (last && subpath.anchors.length > 1) return resumed(subpaths, hit.subpath)
    return {
      subpaths: withoutAnchor(subpaths, hit.subpath, hit.index),
      edit: { kind: 'none' },
      open: null,
    }
  }
  if (hit?.kind === 'segment')
    return {
      subpaths: splitAt(subpaths, hit.subpath, hit.index, hit.t),
      edit: { kind: 'none' },
      open: null,
    }
  const started = subpaths.length
  return {
    subpaths: appended(subpaths, started, cornerAt(point)),
    edit: { kind: 'pull', subpath: started, index: 0, held: null },
    open: started,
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
  if (edit.kind === 'anchor') {
    const dx = point.x - from.x
    const dy = point.y - from.y
    return {
      subpaths: withAnchor(base, edit.subpath, edit.index, one => shifted(one, dx, dy)),
      edit,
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
