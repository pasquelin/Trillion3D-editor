import { layerById, type Rect } from './canvasState'
import {
  dragSelection,
  extendLasso,
  selectionBounds,
  type CanvasSelection,
} from './canvasSelection'
import { translateSelection } from './selectionOps'
import { applyTo, compose, invert, layerMatrix, vectorBy } from './layerSpace'
import { resizeBy, resizedBox, rotateBy } from './handles'
import { cropRect, resizeCrop } from './crop'
import { box, constrainedTo, shapeGeometry } from './shapeGeometry'
import type { Point } from '../core/geometry'
import { onWholePixels } from './pixelGrid'
import { toDocument } from './viewport'
import { isRinged } from './canvasEngineSupport2'
import { CanvasPainting } from './CanvasPainting'

export abstract class CanvasPointerTracking extends CanvasPainting {
  protected abstract hovering(
    host: Point,
    keys: { shiftKey: boolean; altKey: boolean; metaKey: boolean },
  ): void

  protected abstract stroke(from: Point, to: Point): boolean

  protected abstract setCropping(rect: Rect | null): void

  protected abstract endGesture(dropped?: unknown): void

  protected abstract quickAlong(from: Point, to: Point): void

  protected abstract trackVector(
    gesture: Extract<typeof this.gesture, { kind: 'pen' | 'slice' }>,
    point: Point,
    keys: { shiftKey: boolean; altKey: boolean },
  ): void

  protected readonly onPointerMove = (event: PointerEvent): void => {
    const host = this.toHost(event)
    this.pointer = host
    // Two things follow the pointer without a gesture: the rulers echo it, and the brush ring
    // rides on it. Either one makes an idle move cost one overlay frame; neither armed, and it
    // costs none.
    if (this.view.rulers || isRinged(this.tool)) this.overlay.invalidate()

    const gesture = this.gesture
    if (gesture.kind === 'none') return this.hovering(host, event)

    if (gesture.kind === 'pan') return this.trackPan(gesture.from, host)

    // Every remaining gesture works in document space; the pan is the only one that does not,
    // and an idle hover — the common case — must not pay for the conversion at all.
    const point = toDocument(this.view.viewport, host)
    if (gesture.kind === 'pen' || gesture.kind === 'slice')
      return this.trackVector(gesture, point, event)
    this.trackDocumentGesture(gesture, point, event.shiftKey)
  }

  private trackDocumentGesture(
    gesture: Exclude<typeof this.gesture, { kind: 'none' | 'pan' | 'pen' | 'slice' }>,
    point: Point,
    constrained: boolean,
  ): void {
    switch (gesture.kind) {
      case 'guide':
        return this.trackGuide(gesture, point)
      case 'move':
        return this.trackMove(gesture, point)
      case 'select':
        return this.trackSelection(gesture, point, constrained)
      case 'selectMove':
        return this.trackSelectionMove(gesture, point)
      case 'paint':
        return this.trackPaint(gesture, point)
      case 'quickSelect':
        this.quickAlong(gesture.from, point)
        this.gesture = { kind: 'quickSelect', from: point }
        return
      case 'handle':
        return this.trackHandle(gesture, point, constrained)
      default:
        return this.trackDrawingGesture(gesture, point, constrained)
    }
  }

  private trackDrawingGesture(
    gesture: Extract<
      typeof this.gesture,
      { kind: 'rotate' | 'crop' | 'cropHandle' | 'shape' | 'gradient' | 'text' | 'textBox' }
    >,
    point: Point,
    constrained: boolean,
  ): void {
    switch (gesture.kind) {
      case 'rotate':
        return this.trackRotate(gesture, point, constrained)
      case 'crop':
        return this.trackCrop(gesture, point, constrained)
      case 'cropHandle':
        return this.trackCropHandle(gesture, point, constrained)
      case 'shape':
        return this.trackShape(gesture, point, constrained)
      case 'gradient':
        return this.trackGradient(gesture, point, constrained)
      case 'text':
        return this.trackText(gesture, point)
      case 'textBox':
        return this.trackTextBox(gesture, point, constrained)
    }
  }

  private trackPan(from: Point, host: Point): void {
    const viewport = this.view.viewport
    this.moveTo({ ...viewport, x: viewport.x + host.x - from.x, y: viewport.y + host.y - from.y })
    this.gesture = { kind: 'pan', from: host }
  }

  private trackGuide(gesture: Extract<typeof this.gesture, { kind: 'guide' }>, point: Point): void {
    const raw = gesture.axis === 'x' ? point.x : point.y
    this.options.guides.move(gesture.id, this.snapped(raw, gesture.axis))
  }

  private trackMove(gesture: Extract<typeof this.gesture, { kind: 'move' }>, point: Point): void {
    const to = this.snappedMove(gesture.origin, gesture.from, point, gesture.level)
    if (to) this.options.layers.translate(gesture.id, to.x, to.y)
  }

  /** One move of a stroke: the screen drawn again once for its dabs, when they wrote. */
  private trackPaint(gesture: Extract<typeof this.gesture, { kind: 'paint' }>, point: Point): void {
    if (this.stroke(gesture.from, point)) this.render()
    this.gesture = { kind: 'paint', from: point }
  }

  /**
   * The angle swept about the frame's middle, read in the layer's own level: a group mirrored
   * turns it the other way, and the layer's angle is written under the group's.
   */
  private trackRotate(
    gesture: Extract<typeof this.gesture, { kind: 'rotate' }>,
    point: Point,
    constrained: boolean,
  ): void {
    const back = invert(gesture.level)
    if (!back) return
    const next = rotateBy(
      gesture.origin,
      applyTo(back, gesture.center),
      applyTo(back, gesture.from),
      applyTo(back, point),
      constrained,
    )
    this.options.layers.transform(gesture.id, next)
  }

  private trackText(gesture: Extract<typeof this.gesture, { kind: 'text' }>, point: Point): void {
    gesture.to = point
    this.textBox = box(gesture.from, point, false)
    this.overlay.invalidate()
  }

  /**
   * The region under the hand: published as the selection when it replaces it, drawn beside it
   * when the release will combine the two. Shift squares the box unless it chose the mode.
   */
  private trackSelection(
    gesture: Extract<typeof this.gesture, { kind: 'select' }>,
    point: Point,
    shift: boolean,
  ): void {
    const replacing = gesture.mode === 'replace'
    const square = shift && gesture.squares
    const carved = this.carve(
      replacing ? this.selection : this.marquee,
      gesture.from,
      point,
      square,
    )
    if (replacing) return this.publishSelection(carved)
    this.marquee = carved
    this.overlay.invalidate()
  }

  /** A lasso grows from what it drew so far; a box or an oval is drawn afresh between corners. */
  private carve(drawn: CanvasSelection, from: Point, to: Point, square: boolean): CanvasSelection {
    if (this.selectionShape === 'lasso') return extendLasso(drawn, to)
    return dragSelection(this.selectionShape, from, to, square)
  }

  /**
   * The selection dragged by the hand, absolute from where it stood. Its corner lands on whole
   * pixels, as a moved layer's does, or every edge it cuts
   * would fall between two pixels and the brush would fade along it.
   */
  private trackSelectionMove(
    gesture: Extract<typeof this.gesture, { kind: 'selectMove' }>,
    point: Point,
  ): void {
    const corner = selectionBounds(gesture.origin) ?? gesture.from
    const landed = onWholePixels({
      x: corner.x + point.x - gesture.from.x,
      y: corner.y + point.y - gesture.from.y,
    })
    const dx = landed.x - corner.x
    const dy = landed.y - corner.y
    if (dx === 0 && dy === 0 && !gesture.moved) return
    gesture.moved = true
    this.publishSelection(translateSelection(gesture.origin, dx, dy))
  }

  private trackCrop(
    gesture: Extract<typeof this.gesture, { kind: 'crop' }>,
    point: Point,
    constrained: boolean,
  ): void {
    this.setCropping(cropRect(gesture.from, point, this.documentSize(), constrained))
    this.overlay.invalidate()
  }

  /**
   * The grip follows the hand through the layer's groups: the pointer is taken back into the
   * level its transform is written in, where the box is solved — in a turned group, a pull along
   * the edge on screen is a pull along the edge there too.
   */
  private trackHandle(
    gesture: Extract<typeof this.gesture, { kind: 'handle' }>,
    point: Point,
    constrained: boolean,
  ): void {
    const held = this.state && layerById(this.state, gesture.id)
    const back = invert(gesture.level)
    if (!held || !back) return
    const next = resizeBy(
      gesture.origin,
      gesture.handle,
      this.documentSize(),
      applyTo(back, point),
      constrained,
      this.frameOf(held),
    )
    this.options.layers.transform(gesture.id, next)
  }

  private trackCropHandle(
    gesture: Extract<typeof this.gesture, { kind: 'cropHandle' }>,
    point: Point,
    constrained: boolean,
  ): void {
    const next = resizeCrop(gesture.origin, gesture.handle, point, this.documentSize(), constrained)
    if (next) this.setCropping(next)
    this.overlay.invalidate()
  }

  private trackShape(
    gesture: Extract<typeof this.gesture, { kind: 'shape' }>,
    point: Point,
    constrained: boolean,
  ): void {
    gesture.from = gesture.origin
    gesture.to = constrainedTo(this.shapeKind, gesture.origin, point, constrained)
    this.pending = shapeGeometry(this.shapeKind, gesture.from, gesture.to, {
      sides: this.shapeSides,
      constrain: false,
    })
    this.overlay.invalidate()
  }

  /** Shift holds the line to 45° steps, as it holds a drawn line. */
  private trackGradient(
    gesture: Extract<typeof this.gesture, { kind: 'gradient' }>,
    point: Point,
    constrained: boolean,
  ): void {
    gesture.to = constrainedTo('line', gesture.from, point, constrained)
    this.overlay.invalidate()
  }

  private trackTextBox(
    gesture: Extract<typeof this.gesture, { kind: 'textBox' }>,
    point: Point,
    constrained: boolean,
  ): void {
    const own = layerMatrix(gesture.origin, this.documentSize())
    const back = invert(compose(gesture.level, own))
    if (!back) return
    const next = resizedBox(gesture.handle, gesture.box, applyTo(back, point), constrained)
    // In the caption's level, where its `x`/`y` are written: its own turn, not its groups'.
    const shifted = vectorBy(own, next)
    this.options.onTextBox(
      gesture.id,
      { width: next.width, height: next.height },
      { x: gesture.origin.x + shifted.x, y: gesture.origin.y + shifted.y },
    )
  }

  protected readonly onPointerUp = (event: PointerEvent): void => {
    // Whatever is still held down keeps the gesture open: a right button let go during a drag
    // used to close it, and a guide let go over the canvas was thrown away by the ruler test.
    if (event.buttons !== 0) return

    const host = this.toHost(event)
    // The corner counts: a guide dropped anywhere on the chrome is a guide thrown away.
    const onChrome = this.inRuler(host) !== null
    this.forgetHover()
    this.endGesture(onChrome)
  }

  /**
   * Makes the panel the one thing this pointer talks to, so a drag that leaves it goes on being
   * followed. Without it the moves stop at the edge and the gesture commits wherever it was last
   * seen INSIDE — dragging a layer, a marquee or a crop grip to the border was impossible.
   *
   * Only a real pointer: a synthesised event names an id no browser is tracking, and asking to
   * capture it throws. The gesture runs either way, it just stops following the hand.
   */
  protected capture(event: PointerEvent): void {
    if (!event.isTrusted) return

    this.host?.setPointerCapture(event.pointerId)
    this.captured = event.pointerId
  }

  protected release(): void {
    if (this.captured !== null) this.host?.releasePointerCapture(this.captured)
    this.captured = null
  }
}
