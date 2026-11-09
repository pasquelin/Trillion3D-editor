import { type Layer, type Rect, type TextLayer } from './canvasState'
import {
  dragSelection,
  selectionHolds,
  type CanvasSelection,
  type RasterSelection,
} from './canvasSelection'
import { combineSelections, modeFromKeys } from './selectionOps'
import { centerOf, type HandleHit } from './handles'
import { type Axis } from './guides'
import type { Point, Size } from '../core/geometry'
import { toDocument } from './viewport'
import { sizeOf } from './canvasEngineSupport1'
import type { BrushTarget, PaintSurface } from './canvasEngineSupport1'
import type { PaintRefusal } from './paintRule'
import { isDabTool, type DabTool, type HoverBox, type StrokeSettings } from './canvasEngineSupport2'
import type { QuickMode } from './quickSelect'
import { takesSource } from './canvasTool'
import type { WandOptions } from './wand'
import type { Affine } from './layerSpace'
import { CanvasHitArea } from './CanvasHitArea'

export abstract class CanvasPointerStart extends CanvasHitArea {
  protected abstract capture(event: PointerEvent): void

  protected abstract endGesture(dropped?: unknown): void

  protected abstract setCursor(cursor: string): void

  protected abstract grabGuide(point: Point): { id: string; axis: Axis } | null

  protected abstract pick(point: Point, background: boolean): void

  protected abstract paintTarget(): BrushTarget | null

  protected abstract paintRefused(): PaintRefusal | null

  protected abstract activeLayer(): Layer | null

  protected abstract hoverBox(): HoverBox | null

  protected abstract chromeAt(box: HoverBox, point: Point): HandleHit | null

  protected abstract frameOf(layer: Layer): Rect

  protected abstract captionAt(point: Point): TextLayer | null

  protected abstract levelOfLayer(layerId: string): Affine

  protected abstract setCropping(rect: Rect | null): void

  protected abstract publishSelection(selection: CanvasSelection): void

  protected abstract documentSize(): Size

  protected abstract dab(points: readonly Point[]): boolean

  protected abstract openStroke(
    target: BrushTarget,
    from: Point,
    tool: DabTool,
    settings: StrokeSettings,
    offset: Point | null,
  ): PaintRefusal | null

  protected abstract startPen(event: PointerEvent, point: Point): void

  protected abstract startSlice(point: Point): void

  protected abstract startTextAlong(point: Point): void

  public abstract fillLayer(
    layerId: string | null,
    color: number | null,
    surface?: PaintSurface,
  ): PaintRefusal | null

  public abstract wandRegion(
    layerId: string | null,
    point: Point,
    options: WandOptions,
  ): RasterSelection | PaintRefusal | null

  protected abstract beginQuick(point: Point, mode: QuickMode): boolean

  protected readonly onPointerDown = (event: PointerEvent): void => {
    // A panel can be dragged or a sidebar collapsed without the host resizing; the start of a
    // gesture is the one moment where a stale rectangle would be felt as an offset stroke.
    this.bounds = this.host?.getBoundingClientRect() ?? this.bounds
    const host = this.toHost(event)
    const point = toDocument(this.view.viewport, host)
    this.pointer = host

    // Held from here to `endGesture`, so a drag that leaves the panel keeps being followed.
    if (event.button === 0 || event.button === 1) this.capture(event)

    // Middle button pans whatever the tool: it is the one gesture no tool may take over. It can
    // land mid-drag, so whatever was open is closed rather than abandoned — a guide gesture left
    // open would make the next drag of that guide re-create it instead of moving it. A crop frame
    // is untouched by this: it is not a gesture, and panning to see it is the point.
    if (event.button === 1 || this.spacing || this.tool === 'hand') {
      this.endGesture()
      this.gesture = { kind: 'pan', from: host }
      this.setCursor('grabbing')
      return
    }
    if (event.button !== 0) return

    if (this.startGuide(host, point)) return
    this.startTool(event, point)
  }

  private startGuide(host: Point, point: Point): boolean {
    const band = this.inRuler(host)
    if (band === 'corner') return true
    const grabbed = band === null ? this.grabGuide(point) : null
    if (band === null && !grabbed) return false
    const axis = band ?? grabbed?.axis
    if (!axis) return false
    const position = band ? this.snapped(axis === 'x' ? point.x : point.y, axis) : undefined
    this.options.guides.beginDrag()
    this.gesture = {
      kind: 'guide',
      id: grabbed?.id ?? this.options.guides.add(axis, position ?? 0),
      axis,
    }
    return true
  }

  private startTool(event: PointerEvent, point: Point): void {
    // Ahead of the stroke: with the clone stamp or the healing brush, ⌥ sets where it copies from
    // and paints nothing.
    if (takesSource(this.tool) && event.altKey) return this.setSource(point)
    if (this.tool === 'picker') return this.pick(point, event.altKey)
    if (this.tool === 'fill') return this.startFill()
    if (this.tool === 'gradient') return this.startGradient(point)
    if (this.tool === 'move') return this.startMove(point)
    if (this.tool === 'text') return this.startText(event, point)
    if (this.tool === 'pen') return this.startPen(event, point)
    if (this.tool === 'slice') return this.startSlice(point)
    if (this.tool === 'textPath') return this.startTextAlong(point)
    if (this.tool === 'shape')
      this.gesture = { kind: 'shape', origin: point, from: point, to: point }
    else if (this.tool === 'crop') this.startCrop(point)
    else if (this.tool === 'select') this.startSelect(event, point)
    else if (this.tool === 'wand') this.selectColor(event, point)
    else if (this.tool === 'quickSelect') this.startQuick(event, point)
    else if (isDabTool(this.tool)) this.startPaint(this.tool, point)
  }

  /**
   * A press inside the selection takes hold of it; anywhere else it starts a region, which the
   * keys held right now combine with what is selected — never the keys at the release, so a
   * Shift let go mid-drag does not change what the drag was for.
   */
  private startSelect(event: PointerEvent, point: Point): void {
    const selection = this.selection
    if (selection && this.movesSelection(point, event)) {
      this.gesture = { kind: 'selectMove', from: point, origin: selection, moved: false }
      this.setCursor('move')
      return
    }

    const mode = modeFromKeys(event, this.selectionMode)
    this.gesture = { kind: 'select', from: point, mode, squares: !event.shiftKey }
    const drawn = dragSelection(this.selectionShape, point, point, false)
    if (mode === 'replace') return this.publishSelection(drawn)
    // The selection stays as it is until the release: its ants are what the region is cut
    // from, and React hears about the result once rather than at every move.
    this.marquee = drawn
    this.overlay.invalidate()
  }

  /**
   * Whether a press here would drag the selection rather than carve a new one — the one test the
   * press and the hover's cursor both ask, so the arrows never promise what the press declines.
   */
  protected movesSelection(point: Point, keys: { shiftKey: boolean; altKey: boolean }): boolean {
    return (
      this.tool === 'select' &&
      this.selection !== null &&
      modeFromKeys(keys, this.selectionMode) === 'replace' &&
      selectionHolds(this.selection, point)
    )
  }

  /**
   * The magic wand's click: the colour under it on the armed layer, met with the selection by the
   * keys held — as a marquee's press is — at once, there being no drag to wait for. A press inside
   * the selection selects too: dragging one is the marquee's, and the wand is aimed at a colour.
   */
  private selectColor(event: PointerEvent, point: Point): void {
    const region = this.wandRegion(null, point, this.wand)
    if (typeof region === 'string') return
    const mode = modeFromKeys(event, this.selectionMode)
    const combined = combineSelections(this.selection, region, mode, this.documentSize())
    if (combined !== this.selection) this.publishSelection(combined)
  }

  /**
   * A quick selection stroke: it adds to the selection unless ⌥ is held or the bar subtracts —
   * the brush grows a selection, so a new one starts from a deselection rather than a mode.
   */
  private startQuick(event: PointerEvent, point: Point): void {
    const mode = modeFromKeys(event, this.selectionMode) === 'subtract' ? 'subtract' : 'add'
    if (this.beginQuick(point, mode)) this.gesture = { kind: 'quickSelect', from: point }
  }

  /** The bucket: the armed layer, or its mask, filled as `image.fill` fills it. */
  private startFill(): void {
    this.fillLayer(null, this.brush.color)
  }

  /**
   * A gradient's line, drawn from here; nothing is written until the release. Not started where
   * the release would be refused: a line drawn over a padlock promises a gradient that never lands.
   */
  private startGradient(point: Point): void {
    if (this.paintRefused()) return
    this.gesture = { kind: 'gradient', from: point, to: point }
  }

  private startMove(point: Point): void {
    const layer = this.activeLayer()
    if (!layer || layer.locked.position) return
    const frame = this.hoverBox()
    const hit = frame && this.chromeAt(frame, point)
    const level = this.levelOfLayer(layer.id)
    this.options.layers.beginDrag()
    if (frame && hit) {
      this.gesture =
        hit.kind === 'handle'
          ? {
              kind: 'handle',
              id: layer.id,
              handle: hit.id,
              from: point,
              origin: layer.transform,
              level,
            }
          : {
              kind: 'rotate',
              id: layer.id,
              center: centerOf(frame.corners),
              from: point,
              origin: layer.transform,
              level,
            }
      return
    }
    this.gesture = {
      kind: 'move',
      id: layer.id,
      from: point,
      origin: { x: layer.transform.x, y: layer.transform.y },
      level,
    }
  }

  private startText(event: PointerEvent, point: Point): void {
    const armed = this.activeLayer()
    const frame = this.hoverBox()
    const grip = frame && this.chromeAt(frame, point)
    if (armed?.kind === 'text' && frame && grip)
      return this.startTextGrip(armed, frame, grip, point)
    if (event.metaKey && armed?.kind === 'text') {
      this.options.layers.beginDrag()
      this.gesture = {
        kind: 'move',
        id: armed.id,
        from: point,
        origin: { x: armed.transform.x, y: armed.transform.y },
        level: this.levelOfLayer(armed.id),
      }
      return
    }
    const caption = this.captionAt(point)
    if (caption) this.options.onText({ layerId: caption.id })
    else this.gesture = { kind: 'text', from: point, to: point }
  }

  private startTextGrip(armed: TextLayer, frame: HoverBox, grip: HandleHit, point: Point): void {
    const level = this.levelOfLayer(armed.id)
    this.options.layers.beginDrag()
    this.gesture =
      grip.kind === 'handle'
        ? {
            kind: 'textBox',
            id: armed.id,
            handle: grip.id,
            box: armed.box ?? sizeOf(this.frameOf(armed)),
            origin: armed.transform,
            level,
          }
        : {
            kind: 'rotate',
            id: armed.id,
            center: centerOf(frame.corners),
            from: point,
            origin: armed.transform,
            level,
          }
  }

  private startCrop(point: Point): void {
    const frame = this.hoverBox()
    const grip = frame && this.chromeAt(frame, point)
    if (this.cropping && grip)
      this.gesture = { kind: 'cropHandle', handle: grip.id, origin: this.cropping }
    else {
      this.setCropping(null)
      this.overlay.invalidate()
      this.gesture = { kind: 'crop', from: point }
    }
  }

  /**
   * The press of a tool that lays dabs: its stroke, with the hand's settings, and its first dab —
   * the screen drawn again when it wrote.
   */
  private startPaint(tool: DabTool, point: Point): void {
    const target = this.paintTarget()
    if (!target) return
    const offset = takesSource(tool) ? this.sourceOffsetAt(point) : null
    const settings = { brush: this.brush, strength: this.strength }
    const refused = this.openStroke(target, point, tool, settings, offset)
    // What the person can mend is said — a source to set, or one off the layer to move —, once
    // the layer itself takes paint (`paintTarget`): the cursor already says why it does not.
    if (refused === 'sourceUnset' || refused === 'sourceOff') this.options.onPressRefused(refused)
    if (refused) return
    if (offset) this.sourceOffset = offset
    this.gesture = { kind: 'paint', from: point }
    if (this.dab([point])) this.render()
  }

  /**
   * ⌥-click with the clone stamp or the healing brush: where both copy from, until the next
   * ⌥-click with either.
   */
  private setSource(point: Point): void {
    this.sourcePoint = point
    // A new source, a new alignment: measured from the next press.
    this.sourceOffset = null
    this.overlay.invalidate()
  }

  /**
   * How far from a press at `point` the clone stamp and the healing brush read: the offset the
   * first press after the ⌥-click set, kept from then on; none with no source yet.
   */
  private sourceOffsetAt(point: Point): Point | null {
    const source = this.sourcePoint
    if (!source) return null
    return this.sourceOffset ?? { x: source.x - point.x, y: source.y - point.y }
  }
}
