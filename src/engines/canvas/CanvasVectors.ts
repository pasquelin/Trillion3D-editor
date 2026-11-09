import type { Point } from '../core/geometry'
import type { CanvasTool } from './canvasTool'
import type { Rect, Slice, VectorPath } from './canvasState'
import { CanvasFilters } from './CanvasFilters'
import type { AnchorChrome, PathChrome, SliceChrome } from './CanvasOverlay'
import { cropRect, keptInside, resizeCrop } from './crop'
import { penCursor, resizeCursor, UPRIGHT } from './cursors'
import { cornersOfRect, HANDLE_GRAB, hitTest } from './handles'
import { penDrag, penMark, penPress, type PenKeys } from './penEdits'
import { toDocument } from './viewport'
import { cachedContours, hitPath, nearestAlong, type PathHit } from './vectorPath'

/** How far a press may stray, in screen pixels, and still be a click: the pen's corner. */
const CLICK_SLOP = 2

/** How long a piece of a curve the overlay draws, in screen pixels: smooth at any zoom. */
const SCREEN_STEP = 2

/** Whether two hits of a path take hold of the same thing. */
const sameHit = (one: PathHit | null, other: PathHit | null): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

const holds = (rect: Rect, point: Point): boolean =>
  point.x >= rect.x &&
  point.y >= rect.y &&
  point.x <= rect.x + rect.width &&
  point.y <= rect.y + rect.height

/**
 * The editor's addition to ADS's engine: the picture's vector paths and slices by hand — the pen
 * (`penEdits.ts` says what a press does), the slice tool, and the text on path tool's click — and
 * what the overlay shows of them. The engine knows where the hand went; the paths and the slices
 * are the document's, written through their ports, one press and its drag one history entry.
 */
export abstract class CanvasVectors extends CanvasFilters {
  /** The path the pen draws on and the overlay shows — the session's, pushed in like the tool. */
  setActivePath(id: string | null): void {
    if (id === this.activePath) return
    this.activePath = id
    // Another path, another subpath: the one under way was the last one's.
    if (this.penOpen?.pathId !== id) this.penOpen = null
    this.forgetHover()
    this.overlay.invalidate()
  }

  setTool(tool: CanvasTool): void {
    // A subpath under way belongs to the pen: armed again, it starts another.
    if (tool !== 'pen') this.penOpen = null
    super.setTool(tool)
  }

  /** The slice the slice tool pulls and the overlay lights — the session's too. */
  setActiveSlice(id: string | null): void {
    if (id === this.activeSlice) return
    this.activeSlice = id
    this.overlay.invalidate()
  }

  /**
   * Ends the subpath the pen is drawing, as Esc does in Photoshop: true when there was one — still
   * there and open: one an undo closed or took away leaves Esc to drop the selection.
   */
  endPenPath(): boolean {
    const drawing = this.penDrawing()
    this.penOpen = null
    if (drawing) this.overlay.invalidate()
    return drawing
  }

  /** Whether the pen draws a subpath — still there and open — that Esc would end. */
  penDrawing(): boolean {
    return this.penOpen !== null && this.openOn(this.pathNamed(this.penOpen.pathId)) !== null
  }

  private pathNamed(id: string | null): VectorPath | null {
    return this.state?.paths.find(path => path.id === id) ?? null
  }

  /** The subpath the pen goes on drawing on `path`, while it is still there and open. */
  private openOn(path: VectorPath | null): number | null {
    const open = this.penOpen
    if (!open || !path || open.pathId !== path.id) return null
    return path.subpaths[open.subpath]?.closed === false ? open.subpath : null
  }

  /** How near a press must land to take a path or a slice: the same on screen at any zoom. */
  private grab(): number {
    return HANDLE_GRAB / this.view.viewport.scale
  }

  /**
   * A press of the pen on the active path — a path started when there is none — and what its drag
   * will pull (`penPress`). What changes nothing and pulls nothing takes no step: ⌘ on empty
   * canvas only lets go of the subpath under way.
   */
  protected startPen(event: PointerEvent, point: Point): void {
    const path = this.pathNamed(this.activePath)
    const subpaths = path?.subpaths ?? []
    const hit = path && hitPath(subpaths, point, this.grab())
    const press = penPress(subpaths, hit, this.openOn(path), point, event)
    if (!press) return
    const changes = press.subpaths !== subpaths
    if (!changes && press.edit.kind === 'none') {
      this.penOpen = path && press.open !== null ? { pathId: path.id, subpath: press.open } : null
      this.overlay.invalidate()
      return
    }
    this.options.paths.beginDrag()
    const id = path?.id ?? this.options.paths.create()
    this.activePath = id
    if (changes) this.options.paths.write(id, press.subpaths)
    this.penOpen = press.open === null ? null : { pathId: id, subpath: press.open }
    this.penLit = null
    this.gesture = {
      kind: 'pen',
      pathId: id,
      base: press.subpaths,
      edit: press.edit,
      from: point,
      moved: false,
    }
    this.overlay.invalidate()
  }

  /** A press of the slice tool: a grip of the active slice, a slice under the hand, or a new one. */
  protected startSlice(point: Point): void {
    const slices = this.state?.slices ?? []
    const active = slices.find(slice => slice.id === this.activeSlice)
    const grip = active && hitTest(cornersOfRect(active), point, this.grab(), 0)
    this.options.slices.beginDrag()
    if (active && grip?.kind === 'handle') {
      this.gesture = { kind: 'slice', id: active.id, from: point, origin: active, grip: grip.id }
      return
    }
    const under = slices.findLast(slice => holds(slice, point))
    const id = under?.id ?? this.options.slices.create()
    if (under) this.options.slices.select(under.id)
    this.activeSlice = id
    this.gesture = {
      kind: 'slice',
      id,
      from: point,
      origin: under ?? null,
      grip: under ? 'move' : null,
    }
    this.overlay.invalidate()
  }

  /** A click of the text on path tool: words set on the path nearest it, from where it landed. */
  protected startTextAlong(point: Point): void {
    const near = this.pathAlong(point)
    if (near) this.options.onTextAlong(near)
  }

  /** The point of a path within reach of `point`, the nearest of all the picture's paths. */
  private pathAlong(point: Point): { pathId: string; subpath: number; offset: number } | null {
    let best: { pathId: string; subpath: number; offset: number; gap: number } | null = null
    for (const path of this.state?.paths ?? []) {
      const near = nearestAlong(path.subpaths, point)
      if (near && near.gap <= this.grab() && (!best || near.gap < best.gap))
        best = { pathId: path.id, ...near }
    }
    return best && { pathId: best.pathId, subpath: best.subpath, offset: best.offset }
  }

  protected trackVector(
    gesture: Extract<typeof this.gesture, { kind: 'pen' | 'slice' }>,
    point: Point,
    keys: Pick<PenKeys, 'shiftKey' | 'altKey'>,
  ): void {
    if (gesture.kind === 'slice') return this.trackSlice(gesture, point, keys.shiftKey)
    if (!gesture.moved) {
      const slop = CLICK_SLOP / this.view.viewport.scale
      if (Math.hypot(point.x - gesture.from.x, point.y - gesture.from.y) < slop) return
      gesture.moved = true
    }
    const dragged = penDrag(gesture.base, gesture.edit, gesture.from, point, keys)
    gesture.edit = dragged.edit
    this.options.paths.write(gesture.pathId, dragged.subpaths)
  }

  /** A slice drawn from its press, pulled by a grip, or carried by its inside — whole pixels. */
  private trackSlice(
    gesture: Extract<typeof this.gesture, { kind: 'slice' }>,
    point: Point,
    square: boolean,
  ): void {
    const size = this.documentSize()
    const { origin, grip, from } = gesture
    const rect =
      !origin || !grip
        ? cropRect(from, point, size, square)
        : grip === 'move'
          ? keptInside(
              { ...origin, x: origin.x + point.x - from.x, y: origin.y + point.y - from.y },
              size,
            )
          : resizeCrop(origin, grip, point, size, square)
    if (rect) this.options.slices.write(gesture.id, rect)
  }

  protected endVector(gesture: Extract<typeof this.gesture, { kind: 'pen' | 'slice' }>): void {
    if (gesture.kind === 'pen') this.options.paths.endDrag()
    else this.options.slices.endDrag()
    this.overlay.invalidate()
  }

  /**
   * What the pen, the slice tool and the text on path tool say of where the hand rests: the pen's
   * cursor wears the mark of what a press would do there and lights the anchor or handle it would
   * take; the slice tool's, a grip's arrow or a move over a slice; the text tool's, its beam over
   * a path it would set words on.
   */
  protected hoverVector(point: Point, keys: Pick<PenKeys, 'altKey' | 'metaKey'>): boolean {
    if (this.tool === 'pen') this.hoverPen(point, keys)
    else if (this.tool === 'slice') this.showCursor(this.sliceCursor(point))
    else if (this.tool === 'textPath') this.showCursor(this.pathAlong(point) ? 'text' : 'default')
    else return false
    return true
  }

  private hoverPen(point: Point, keys: Pick<PenKeys, 'altKey' | 'metaKey'>): void {
    const path = this.pathNamed(this.activePath)
    const subpaths = path?.subpaths ?? []
    const hit = path && hitPath(subpaths, point, this.grab())
    const open = this.openOn(path)
    const mark = penMark(subpaths, hit, open, keys)
    const lit = hit && hit.kind !== 'segment' ? hit : null
    if (!sameHit(lit, this.penLit)) {
      this.penLit = lit
      this.overlay.invalidate()
    }
    // The segment the next press would lay follows the hand.
    if (open !== null) this.overlay.invalidate()
    this.showCursor(mark === 'direct' ? 'default' : penCursor(mark))
  }

  private sliceCursor(point: Point): string {
    const active = this.state?.slices.find(slice => slice.id === this.activeSlice)
    const grip = active && hitTest(cornersOfRect(active), point, this.grab(), 0)
    if (grip?.kind === 'handle') return resizeCursor(grip.id, UPRIGHT)
    return this.state?.slices.some(slice => holds(slice, point)) ? 'move' : 'crosshair'
  }

  /** Turns the pointer, once per change: a hover answers per move. */
  private showCursor(cursor: string): void {
    if (cursor === this.vectorCursor) return
    this.vectorCursor = cursor
    this.setCursor(cursor)
  }

  /**
   * The paths on screen: the active one's curves whatever the tool — Photoshop shows the path it
   * edits until it is let go — and, under the pen, its anchors and handles, the one under the hand
   * lit, and the segment the next press would lay. The text on path tool shows every path, any of
   * which a click sets words on.
   */
  protected pathChrome(): PathChrome[] {
    const state = this.state
    if (!state) return []
    const step = SCREEN_STEP / this.view.viewport.scale
    const curves = (path: VectorPath): PathChrome => ({
      contours: cachedContours(path.subpaths, step),
      anchors: [],
      lit: null,
      next: null,
    })
    if (this.tool === 'textPath') return state.paths.map(curves)
    const path = this.pathNamed(this.activePath)
    if (!path) return []
    if (this.tool !== 'pen') return [curves(path)]
    return [{ ...curves(path), ...this.anchorsOf(path) }]
  }

  /** The active path's anchors, the one lit, and the segment under way, for the pen. */
  private anchorsOf(path: VectorPath): Pick<PathChrome, 'anchors' | 'lit' | 'next'> {
    const anchors: AnchorChrome[] = []
    let lit: PathChrome['lit'] = null
    path.subpaths.forEach((subpath, at) => {
      subpath.anchors.forEach((anchor, index) => {
        const hit = this.penLit
        if (hit && hit.subpath === at && hit.index === index && hit.kind !== 'segment')
          lit = { anchor: anchors.length, end: hit.kind === 'handle' ? hit.end : null }
        anchors.push({ at: { x: anchor.x, y: anchor.y }, in: anchor.in, out: anchor.out })
      })
    })
    const open = this.openOn(path)
    const last = open === null ? undefined : path.subpaths[open]?.anchors.at(-1)
    const next =
      last && this.pointer && this.gesture.kind === 'none'
        ? { from: { x: last.x, y: last.y }, to: toDocument(this.view.viewport, this.pointer) }
        : null
    return { anchors, lit, next }
  }

  /** The slices, while the slice tool is armed: each named, the session's active one lit. */
  protected sliceChrome(): SliceChrome[] {
    if (this.tool !== 'slice' || !this.state) return []
    return this.state.slices.map((slice: Slice) => ({
      rect: slice,
      name: slice.name,
      active: slice.id === this.activeSlice,
    }))
  }
}
