import { takesKey } from '@/helpers/typing'
import { isEmptySelection } from './canvasSelection'
import { combineSelections, type SelectionMode } from './selectionOps'
import { maskKey } from './compositor'
import { cornersOfRect, hitTest, HANDLE_GRAB, ROTATE_REACH, type HandleHit } from './handles'
import { facingOf, UPRIGHT } from './cursors'
import type { Point } from '../core/geometry'
import { toDocument, WHEEL_PER_DOUBLING, zoomCanvasAt } from './viewport'
import type { LayerSurface } from './canvasEngineSupport1'
import { NO_GESTURE, LAYER_DRAGS, sameHit, cursorFor } from './canvasEngineSupport2'
import type { HoverBox } from './canvasEngineSupport2'
import { CanvasPointerTracking } from './CanvasPointerTracking'

export abstract class CanvasInput extends CanvasPointerTracking {
  protected abstract commitShape(from: Point, to: Point): void

  protected abstract commitText(from: Point, to: Point): void

  protected abstract commitGradient(from: Point, to: Point): void

  protected abstract endQuick(): void

  protected abstract finishStroke(): void

  /** The end of a press of the pen or the slice tool and its drag. */
  protected abstract endVector(
    gesture: Extract<typeof this.gesture, { kind: 'pen' | 'slice' }>,
  ): void

  /**
   * What the pen or the slice tool says of where the hand rests — the cursor, and what it lights —
   * in place of the grips a transform box offers. False with another tool.
   */
  protected abstract hoverVector(
    point: Point,
    keys: { shiftKey: boolean; altKey: boolean; metaKey: boolean },
  ): boolean

  /** Who waits for the hand to let go (`handsFree`): told each time a gesture closes. */
  protected readonly letGo = new Set<() => void>()

  /** Closes whatever gesture is open, exactly once, whether it ended or was taken over. */
  protected endGesture(dropped = false): void {
    const gesture = this.gesture
    this.letGoOf()

    if (gesture.kind === 'guide') {
      if (dropped) this.options.guides.remove(gesture.id)
      this.options.guides.endDrag()
      this.overlay.invalidate()
      return
    }

    // One history entry per gesture: a command per dab, or per pointer move, would make ⌘Z useless.
    if (LAYER_DRAGS.has(gesture.kind)) this.options.layers.endDrag()
    if (gesture.kind === 'paint') this.endPaint()
    if (gesture.kind === 'shape') this.commitShape(gesture.from, gesture.to)
    if (gesture.kind === 'text') this.commitText(gesture.from, gesture.to)
    if (gesture.kind === 'gradient') this.commitGradient(gesture.from, gesture.to)
    if (gesture.kind === 'pen' || gesture.kind === 'slice') this.endVector(gesture)
    if (gesture.kind === 'select') this.endSelection(gesture.mode)
    if (gesture.kind === 'quickSelect') this.endQuick()
    // A click on the selection that never became a drag deselects, as a click anywhere else does.
    if (gesture.kind === 'selectMove' && !gesture.moved) this.publishSelection(null)
  }

  /**
   * A stroke by hand let go: finished as its kind finishes (`finishStroke`), ended whatever that
   * throws — left open, it would refuse every stroke after it — and shown.
   */
  private endPaint(): void {
    try {
      this.finishStroke()
    } finally {
      this.endStroke()
    }
    this.render()
  }

  /** No gesture any more: the pointer given back, and whoever waits on the hand told. */
  private letGoOf(): void {
    this.gesture = NO_GESTURE
    this.release()
    // Each waiter goes on after this returns: a promise's continuation is a microtask.
    for (const heard of this.letGo) heard()
  }

  /** The region drawn becomes the selection, or is combined with it — once, at the release. */
  private endSelection(mode: SelectionMode): void {
    if (mode === 'replace') {
      // A click that carved nothing out is how every editor deselects. Left standing, a zero-area
      // selection is a stencil nothing gets through, and the document stops taking paint at all.
      if (isEmptySelection(this.selection)) this.publishSelection(null)
      return
    }

    const drawn = this.marquee
    this.marquee = null
    this.overlay.invalidate()
    const combined = combineSelections(this.selection, drawn, mode, this.documentSize())
    if (combined !== this.selection) this.publishSelection(combined)
  }

  /**
   * What an idle pointer is over, and what the cursor says about it. Repaints only when the
   * answer changed: a hand resting on the canvas must not buy a frame of overlay per event.
   *
   * Space held wins over everything — it is a pan in waiting, and `releaseSpace` gives the
   * cursor back.
   */
  protected hovering(
    host: Point,
    keys: { shiftKey: boolean; altKey: boolean; metaKey: boolean },
  ): void {
    const point = toDocument(this.view.viewport, host)
    if (!this.spacing && this.hoverVector(point, keys)) return
    const box = this.spacing ? null : this.hoverBox()
    const next = box && this.chromeAt(box, point)
    // Weighed alongside the grip, never behind it: a refusing tool holds no chrome, so both
    // hits compare equal on every move and a test on the grip alone would return before the
    // refusal was ever read. The selection under the hand is weighed the same way.
    const refused = !this.spacing && this.refuses()
    const overSelection = !this.spacing && this.movesSelection(point, keys)
    if (
      sameHit(next, this.hover) &&
      refused === this.refused &&
      overSelection === this.overSelection
    ) {
      return
    }

    this.hover = next
    this.refused = refused
    this.overSelection = overSelection
    if (!this.spacing) this.setCursor(this.hoverCursor(box, next))
    this.overlay.invalidate()
  }

  /**
   * The refusal wins over a grip: a padlocked layer still draws its box, and an arrow over one
   * would promise a pull the press declines. A grip and a selection never compete — the select
   * tool draws no grips.
   */
  private hoverCursor(box: HoverBox | null, grip: HandleHit | null): string {
    if (this.refused) return 'not-allowed'
    if (box && grip) return cursorFor(grip, box.facing)
    return this.overSelection ? 'move' : ''
  }

  /**
   * The chrome a press or a hover may take hold of — the armed layer's box, or the crop frame.
   * Never both: the two tools that draw grips are mutually exclusive.
   *
   * A crop does not turn the document, so its rotation ring has no reach at all. Spelling that as
   * a zero rather than as a second code path is what keeps the frame's grips and the layer's
   * answering to one hit test.
   */
  protected hoverBox(): HoverBox | null {
    if (this.tool === 'crop') {
      return this.cropping
        ? { corners: cornersOfRect(this.cropping), reach: 0, facing: UPRIGHT }
        : null
    }

    const corners = this.activeCorners()
    return corners && { corners, reach: ROTATE_REACH, facing: facingOf(corners) }
  }

  /** Both tolerances are screen pixels, so a grip stays as easy to take at 5% as at 800%. */
  protected chromeAt(box: HoverBox, point: Point): HandleHit | null {
    const scale = this.view.viewport.scale
    return hitTest(box.corners, point, HANDLE_GRAB / scale, box.reach / scale)
  }

  protected readonly onPointerLeave = (): void => {
    this.pointer = null
    this.forgetHover()
  }

  protected readonly onKeyDown = (event: KeyboardEvent): void => {
    // A space typed into a prompt is a space, and one on a button presses it: not a pan.
    if (event.code !== 'Space' || event.repeat || takesKey(event)) return
    this.spacing = true
    this.setCursor('grab')
  }

  protected readonly onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') this.releaseSpace()
  }

  /**
   * ⌘Tab while space is held: the key up never arrives, and the hand cursor would stay for good.
   * Nor does the release of a stroke under way, which would stay open — its tiles and its recording
   * held, its entry missing — until the next press.
   */
  protected readonly onBlur = (): void => {
    this.releaseSpace()
    this.closeStroke()
  }

  /**
   * Closes a stroke under way, as the release does — one history entry for what it laid — and
   * drops a gradient's line: the tool changed, or the window lost the hand. The line is laid only
   * at its release, which would then land it under another tool.
   */
  protected closeStroke(): void {
    if (this.gesture.kind === 'paint' || this.gesture.kind === 'quickSelect') this.endGesture()
    if (this.gesture.kind === 'gradient') {
      this.letGoOf()
      this.overlay.invalidate()
    }
  }

  protected releaseSpace(): void {
    this.spacing = false
    if (this.gesture.kind === 'pan') return

    this.setCursor('')
    // What the pointer was over was left standing while space held the cursor. Dropped rather
    // than kept: the hover is only recomputed when it *changes*, so a grip the hand never left
    // would compare equal on the next move and its arrow would never come back. Same for the
    // refusal and the selection under the hand, which are weighed the same way.
    this.hover = null
    this.refused = false
    this.overSelection = false
    this.overlay.invalidate()
  }

  protected setCursor(cursor: string): void {
    // On Pixi's canvas rather than the host: React owns the host's cursor, and the canvas fills
    // it, so this wins for as long as the gesture lasts and gives it back on release.
    if (this.app) this.app.canvas.style.cursor = cursor
  }

  /**
   * Trackpads send a pinch as a wheel with `ctrlKey`, which is also how ⌘/Ctrl + wheel arrives:
   * both mean zoom. A bare wheel scrolls, as it does in Figma — the document moves under a still
   * pointer instead of jumping a zoom step per notch.
   */
  protected readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const viewport = this.view.viewport

    if (event.ctrlKey || event.metaKey) {
      // Once per wheel event rather than once per gesture: a zoom has no pointer down to refresh
      // the rectangle, and a panel moved without resizing would anchor it next to the cursor.
      this.bounds = this.host?.getBoundingClientRect() ?? this.bounds
      const host = this.toHost(event)

      // Exponential, so a notch feels the same at 5% and at 800%.
      this.moveTo(
        zoomCanvasAt(viewport, viewport.scale * Math.exp(-event.deltaY / WHEEL_PER_DOUBLING), host),
      )
      return
    }

    this.moveTo({ ...viewport, x: viewport.x - event.deltaX, y: viewport.y - event.deltaY })
  }

  /** Where the brush writes on the active layer: its own pixels, or the mask that hides them. */
  protected activeSurface(): LayerSurface | null {
    const id = this.state?.activeLayerId
    return id ? (this.surfaces.get(this.paintKey(id)) ?? null) : null
  }

  protected paintKey(layerId: string): string {
    return this.painting === 'mask' ? maskKey(layerId) : layerId
  }
}
