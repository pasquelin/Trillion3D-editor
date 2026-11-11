import type { Point } from '../core/geometry'
import type { CanvasTool } from './canvasTool'
import {
  layerById,
  type CanvasState,
  type Layer,
  type Rect,
  type Slice,
  type Subpath,
  type VectorPath,
} from './canvasState'
import { outlineOnPage } from './commands'
import { CanvasFilters } from './CanvasFilters'
import type { AnchorChrome, PathChrome, SliceChrome } from './CanvasOverlay'
import { cropRect, keptInside, resizeCrop } from './crop'
import { penCursor, resizeCursor, UPRIGHT } from './cursors'
import { cornersOfRect, HANDLE_GRAB, hitTest } from './handles'
import { penDrag, penMark, penPress, type PenKeys, type PenTarget } from './penEdits'
import { toDocument } from './viewport'
import {
  cachedContours,
  hitPath,
  namesAnchors,
  nearestAlong,
  type AnchorRef,
  type PathHit,
} from './vectorPath'

/** How far a press may stray, in screen pixels, and still be a click: the pen's corner. */
const CLICK_SLOP = 2

/** How long a piece of a curve the overlay draws, in screen pixels: smooth at any zoom. */
const SCREEN_STEP = 2

/** Whether two hits of a path take hold of the same thing. */
const sameHit = (one: PathHit | null, other: PathHit | null): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

/**
 * What the pen edits, as it stands: which (`PenTarget`), the key its subpath under way and its
 * selected anchors are kept by, and its subpaths in the document's pixels.
 */
type Edited = { target: PenTarget; key: string; subpaths: Subpath[] }

/** The anchor count of each subpath: what a selection of anchors was picked on. */
const countsOf = (subpaths: readonly Subpath[]): string =>
  subpaths.map(subpath => subpath.anchors.length).join()

/** Whether the pen may edit `layer`'s outline: a shape whose pixels and place are not locked. */
const editsOutline = (layer: Layer | null): layer is Extract<Layer, { kind: 'shape' }> =>
  layer?.kind === 'shape' && !layer.locked.pixels && !layer.locked.position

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
    if (this.penOpen?.target !== id) this.penOpen = null
    this.forgetHover()
    this.overlay.invalidate()
  }

  /**
   * The anchors the pen has selected, and what they are anchors of — the active path, or the active
   * shape layer's outline (`penTarget`): what Delete takes out (`image.removeAnchors`). Null when
   * none is, the pen not armed included: Delete then deletes what it does under any other tool.
   */
  penSelection(): { target: PenTarget; anchors: AnchorRef[] } | null {
    if (this.tool !== 'pen') return null
    const edited = this.penTarget()
    const anchors = this.pickedOn(edited)
    return edited && anchors.length > 0 ? { target: edited.target, anchors } : null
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
    // The path let go of, as Photoshop's Esc deselects it: Delete no longer takes its last anchor.
    if (drawing) this.penPicked = null
    if (drawing) this.overlay.invalidate()
    return drawing
  }

  /** Whether the pen draws a subpath — still there and open — that Esc would end. */
  penDrawing(): boolean {
    return this.penOpen !== null && this.openOn(this.penTarget()) !== null
  }

  private pathNamed(id: string | null): VectorPath | null {
    return this.state?.paths.find(path => path.id === id) ?? null
  }

  /**
   * What the pen edits: the active vector path; with none, the active layer's outline when it is a
   * shape the pen may edit (`editsOutline`) — as Photoshop's pen and direct selection edit a
   * selected shape layer's path; else nothing, and its press starts a path.
   */
  private penTarget(): Edited | null {
    const path = this.pathNamed(this.activePath)
    if (path)
      return { target: { kind: 'path', id: path.id }, key: path.id, subpaths: path.subpaths }
    const state = this.state
    const layer = state && layerById(state, state.activeLayerId)
    if (!state || !editsOutline(layer)) return null
    return {
      target: { kind: 'shape', layerId: layer.id },
      key: `shape:${layer.id}`,
      subpaths: this.outlineShown(state, layer),
    }
  }

  /** The last outline mapped onto the page, kept while the stack is the same object. */
  private outlined: { layers: CanvasState['layers']; id: string; subpaths: Subpath[] } | null = null

  /** A shape layer's outline in the document's pixels (`outlineOnPage`), mapped once a stack. */
  private outlineShown(state: CanvasState, layer: Extract<Layer, { kind: 'shape' }>): Subpath[] {
    const held = this.outlined
    if (held?.layers === state.layers && held.id === layer.id) return held.subpaths
    const subpaths = outlineOnPage(state, layer)
    this.outlined = { layers: state.layers, id: layer.id, subpaths }
    return subpaths
  }

  /** The subpath the pen goes on drawing on `edited`, while it is still there and open. */
  private openOn(edited: Edited | null): number | null {
    const open = this.penOpen
    if (!open || !edited || open.target !== edited.key) return null
    return edited.subpaths[open.subpath]?.closed === false ? open.subpath : null
  }

  /** The anchors selected on `edited`, none when they were picked on what it no longer is. */
  private pickedOn(edited: Edited | null): AnchorRef[] {
    const picked = this.penPicked
    if (!picked || !edited || picked.target !== edited.key) return []
    if (picked.counts !== countsOf(edited.subpaths)) return []
    return namesAnchors(edited.subpaths, picked.anchors) ? picked.anchors : []
  }

  /** `anchors` of `subpaths`, what `key` names, held as the pen's selection. */
  private pickAnchors(key: string, subpaths: readonly Subpath[], anchors: AnchorRef[]): void {
    this.penPicked =
      anchors.length > 0 ? { target: key, anchors, counts: countsOf(subpaths) } : null
  }

  /** A path the pen starts, held as the session's active one (`PathPort.create`). */
  private pathMade(): Edited {
    const id = this.options.paths.create()
    return { target: { kind: 'path', id }, key: id, subpaths: [] }
  }

  /** What the pen laid or pulled, written to what it edits as a step of the drag open. */
  private writePen(target: PenTarget, subpaths: Subpath[]): void {
    if (target.kind === 'path') this.options.paths.write(target.id, subpaths)
    else this.options.paths.outline(target.layerId, subpaths)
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
    const aimed = this.penTarget()
    const hit = aimed && hitPath(aimed.subpaths, point, this.grab())
    const open = this.openOn(aimed)
    // A shape's outline is edited where it lies; a press away from it starts a path, as before.
    const edited = aimed?.target.kind === 'shape' && !hit && open === null ? null : aimed
    const subpaths = edited?.subpaths ?? []
    const press = penPress(subpaths, edited && hit, open, point, event, this.pickedOn(edited))
    if (!press) return
    const changes = press.subpaths !== subpaths
    if (!changes && press.edit.kind === 'none') {
      this.penOpen =
        edited && press.open !== null ? { target: edited.key, subpath: press.open } : null
      if (edited) this.pickAnchors(edited.key, press.subpaths, press.selected)
      this.overlay.invalidate()
      return
    }
    this.options.paths.beginDrag()
    const { target, key } = edited ?? this.pathMade()
    if (target.kind === 'path') this.activePath = target.id
    if (changes) this.writePen(target, press.subpaths)
    this.penOpen = press.open === null ? null : { target: key, subpath: press.open }
    this.pickAnchors(key, press.subpaths, press.selected)
    this.penLit = null
    this.gesture = {
      kind: 'pen',
      target,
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
    this.writePen(gesture.target, dragged.subpaths)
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
    const edited = this.penTarget()
    const subpaths = edited?.subpaths ?? []
    const hit = edited && hitPath(subpaths, point, this.grab())
    const open = this.openOn(edited)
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
   * edits until it is let go — and, under the pen, what it edits (`penTarget`, a shape layer's
   * outline when no path is active): its anchors and handles, the selected ones and the one under
   * the hand lit, and the segment the next press would lay. The text on path tool shows every
   * path, any of which a click sets words on.
   */
  protected pathChrome(): PathChrome[] {
    const state = this.state
    if (!state) return []
    const step = SCREEN_STEP / this.view.viewport.scale
    const curves = (subpaths: readonly Subpath[]): PathChrome => ({
      contours: cachedContours(subpaths, step),
      anchors: [],
      lit: null,
      next: null,
    })
    if (this.tool === 'textPath') return state.paths.map(path => curves(path.subpaths))
    if (this.tool === 'pen') {
      const edited = this.penTarget()
      return edited ? [{ ...curves(edited.subpaths), ...this.anchorsOf(edited) }] : []
    }
    const path = this.pathNamed(this.activePath)
    return path ? [curves(path.subpaths)] : []
  }

  /** The anchors of what the pen edits, the selected ones, the one lit, and the segment under way. */
  private anchorsOf(edited: Edited): Pick<PathChrome, 'anchors' | 'lit' | 'next'> {
    const anchors: AnchorChrome[] = []
    let lit: PathChrome['lit'] = null
    const picked = this.pickedOn(edited)
    edited.subpaths.forEach((subpath, at) => {
      subpath.anchors.forEach((anchor, index) => {
        const hit = this.penLit
        if (hit && hit.subpath === at && hit.index === index && hit.kind !== 'segment')
          lit = { anchor: anchors.length, end: hit.kind === 'handle' ? hit.end : null }
        anchors.push({
          at: { x: anchor.x, y: anchor.y },
          in: anchor.in,
          out: anchor.out,
          picked: picked.some(one => one.subpath === at && one.index === index),
        })
      })
    })
    const open = this.openOn(edited)
    const last = open === null ? undefined : edited.subpaths[open]?.anchors.at(-1)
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
