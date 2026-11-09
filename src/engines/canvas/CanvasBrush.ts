import { RenderTexture, type Renderer } from 'pixi.js'
import type { CanvasState } from './canvasState'
import { type CanvasSelection } from './canvasSelection'
import { type BrushMark } from './CanvasOverlay'
import type { BrushSettings } from './brush'
import type { LayerSurface } from './canvasEngineSupport1'
import { isRinged } from './canvasEngineSupport2'
import type { PaintRefusal } from './paintRule'
import { CanvasViewport } from './CanvasViewport'

export abstract class CanvasBrush extends CanvasViewport {
  protected abstract setCursor(cursor: string): void

  protected abstract paintMask(
    layerId: string,
    mask: LayerSurface,
    selection: CanvasSelection,
  ): void

  protected abstract dropPending(layerId: string): void

  /**
   * `draw` run over the document alone, as a file holds it — what a save, an export and a
   * flatten take — rather than over what the tab lays on it (`CanvasMasks`).
   */
  protected abstract asDocument<T>(draw: () => T): T

  /**
   * Drops what the pointer was over, and repaints without it.
   *
   * Called wherever the box may have moved out from under a still hand — a tool change, the end
   * of a drag, a zoom, a fresh state. The hover is recomputed on the next move rather than
   * guessed at from before: a lit grip that no longer sits under the pointer is worse than none.
   */
  protected forgetHover(): void {
    // The refusal is dropped alongside the grip: a refusing tool holds no chrome, so a guard on
    // the grip alone left `not-allowed` on screen after arming a tool that refuses nothing.
    if (!this.hover && !this.refused && !this.overSelection && !this.penLit && !this.vectorCursor)
      return
    this.hover = null
    this.refused = false
    this.overSelection = false
    this.penLit = null
    this.vectorCursor = null
    // Never over a cursor something else owns: a gesture holds its own for as long as it runs —
    // a pan keeps `grabbing` across every frame it moves the view by — and space held is a pan
    // in waiting that `releaseSpace` will give back.
    if (this.gesture.kind === 'none' && !this.spacing) this.setCursor('')
    this.overlay.invalidate()
  }

  /**
   * The brush the hand paints with. A stroke under way follows it from its next dab — its opacity,
   * its size, its edge — as a slider moved mid-stroke does in every editor: the stroke under way is
   * the hand's, a call's opening and closing within the call.
   */
  setBrush(settings: BrushSettings): void {
    this.brush = settings
    if (this.stroking) this.stroking.settings.brush = settings
    // The ring is drawn from this size: without a repaint it would keep the old footprint until
    // the hand next moved, and a size slider would look disconnected from what it sets.
    if (isRinged(this.tool)) this.overlay.invalidate()
  }

  /**
   * The tab's background colour, pushed in as the brush is: the far end of a gradient, and what
   * the eraser and a clear lay where a hole would be wrong — on a mask, on locked transparency.
   */
  setBackground(color: number): void {
    this.background = color
  }

  /** What the next dab covers: the disc the size names. */
  protected brushMark(): BrushMark {
    return { radius: this.brush.size / 2 }
  }

  /** What the picture is composed with, or why it cannot be now: nothing drawn yet (`readBusy`). */
  private flattenPlan(): { renderer: Renderer; state: CanvasState } | PaintRefusal {
    const renderer = this.app?.renderer
    return renderer && this.state ? { renderer, state: this.state } : 'readBusy'
  }

  /** Why the picture cannot be composed now (`flattenPlan`), or null. */
  flattenReady(): PaintRefusal | null {
    const plan = this.flattenPlan()
    return typeof plan === 'string' ? plan : null
  }

  /**
   * `draw` with the world at the picture's corner, scaled by `scaleX`, `scaleY` rather than panned
   * and zoomed as the view has it — then put back, whatever `draw` did.
   */
  protected unpanned<T>(scaleX: number, scaleY: number, draw: () => T): T {
    const { x, y } = this.world.position
    const { x: wasX, y: wasY } = this.world.scale
    this.world.position.set(0, 0)
    this.world.scale.set(scaleX, scaleY)
    try {
      return draw()
    } finally {
      this.world.position.set(x, y)
      this.world.scale.set(wasX, wasY)
    }
  }

  /**
   * Composes the whole stack into one picture and holds it for the layer that is about to replace
   * it. Called BEFORE `flatten` runs: once the command has run the stack is gone, and with it
   * every texture the picture is made of.
   *
   * The layer it is held for does not exist yet — the command that creates it runs on the React
   * side, and its surface follows on the next `apply`. Same shape as `fillMask`. Refused only
   * before the engine is up (`flattenReady`); the rules of the edit are the stack's
   * (`composedRule`).
   */
  flattenInto(layerId: string): PaintRefusal | null {
    const plan = this.flattenPlan()
    if (typeof plan === 'string') return plan
    const { renderer, state } = plan

    const picture = RenderTexture.create({
      width: state.width,
      height: state.height,
      resolution: 1,
    })

    // The world carries pan and zoom, which are session state and have no business in a picture:
    // flattening at 40 % would otherwise bake a document four fifths empty.
    this.unpanned(1, 1, () =>
      this.asDocument(() =>
        renderer.render({ container: this.world, target: picture, clear: true }),
      ),
    )

    this.dropPending(layerId)
    this.pendingPictures.set(layerId, picture)
    return null
  }
}
