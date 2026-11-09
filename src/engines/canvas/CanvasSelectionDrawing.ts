import { Container } from 'pixi.js'
import { type Rect } from './canvasState'
import { selectionStencil } from './selectionStencil'
import { coveredBy } from './tiles'
import { type BrushTarget } from './canvasEngineSupport1'
import { CanvasSoftCut } from './CanvasSoftCut'

export abstract class CanvasSelectionDrawing extends CanvasSoftCut {
  /**
   * `sheet`, drawn in the document's space and cut to the selection, laid over `covered` — already
   * in SURFACE space, which is where a filter's padding is counted and where antialiasing spills —
   * as one pass onto the surface, the undo's tiles there photographed first. Nobody is told: the
   * caller tells once. Whether anything was written: a sheet off the surface writes nothing.
   */
  protected layDown(target: BrushTarget, covered: Rect, sheet: Container): boolean {
    // The whole pixels the write can reach, rounded out once: the undo's tiles cannot cover less
    // than the pass rewrites.
    const region = coveredBy(covered, target.surface.texture)
    return this.writeOn(target, [region], () =>
      this.inSurfaceSpace(target.toSurface, this.clipped(sheet)),
    )
  }

  /**
   * The pass `build` makes — already in the surface's own pixels — written over `regions`, whole
   * pixels of the surface: the undo's tiles under each photographed first, then the pass, built
   * only then — a stroke lays itself over those very photographs. Under a soft selection the write
   * fades along its edge (`CanvasSoftCut`), from what the surface holds now — or, where `under`
   * lays it back, what it held at the press: a stroke's passes each lay it again from there.
   * Whether anything was written.
   */
  protected writeOn(
    target: BrushTarget,
    regions: readonly Rect[],
    build: () => Container | null,
    under?: () => Container | null,
  ): boolean {
    const renderer = this.app?.renderer
    const written = regions.filter(region => region.width > 0 && region.height > 0)
    if (!renderer || written.length === 0) return false

    // Before a single pixel is written: what the tiles hold now is what an undo will put back.
    // Mapped onto the surface by the caller — tiles index the texture, and a stroke on a turned
    // layer covers a different set of them than its document-space box suggests.
    for (const region of written) this.patches?.touch(region)
    const softened = this.softBefore(renderer, target, written, under)
    const pass = build()
    if (!pass) return false
    // `clear: false`, or every write would wipe the one before it. And `target`, not the
    // `renderTexture` option, which v8 deprecated.
    renderer.render({ container: pass, target: target.surface.texture, clear: false })
    if (softened) this.softAfter(renderer, target, softened)
    return true
  }

  /**
   * What to render so a stroke stops at the selection's edge. Cut on the GPU rather than tested
   * per dab: the shape is a stencil, and the same one serves the brush, the eraser and the
   * bucket. Handed back unchanged when nothing is selected, which is the common case.
   */
  protected clipped(container: Container): Container {
    if (!this.selection) {
      this.dropClipping()
      return container
    }

    // Kept while the selection is the same OBJECT, and it is replaced wholesale by
    // `setSelection` — so this cache cannot drift. Rebuilt per dab it re-ran the trigonometry of
    // an ellipse and re-tessellated a thousand-point lasso on every frame of a stroke, which is
    // the hottest gesture there is.
    const held = this.clipping
    if (held?.of === this.selection) {
      // Only the stencil stays between passes — index 0, put there first below. What follows it
      // is whatever the LAST pass was drawing, and it belongs to its owner, not to this holder.
      held.holder.removeChildren(1)
      held.holder.addChild(container)
      return held.holder
    }

    const stencil = selectionStencil(this.selection)
    if (!stencil) {
      this.dropClipping()
      return container
    }

    const holder = new Container()
    holder.addChild(stencil)
    holder.addChild(container)
    holder.mask = stencil
    this.dropClipping()
    this.clipping = { of: this.selection, holder, stencil }
    return holder
  }

  /**
   * Frees the pass, and only the pass. Its borrowed children leave first: they are its owner's — a
   * stroke's stamps, a fill's sheet, a retouch's sample — and a holder freed with its subtree would
   * take them with it, a stroke under way left stamping nodes that no longer exist.
   */
  protected dropClipping(): void {
    const clipping = this.clipping
    this.clipping = null
    if (!clipping) return

    clipping.holder.removeChildren()
    clipping.stencil.destroy()
    clipping.holder.destroy()
  }

  /**
   * The one place the frame changes, so that nothing can move it without the session hearing —
   * once a frame, as the selection is told: this runs on every pointer move of a crop drag.
   */
  protected setCropping(rect: Rect | null): void {
    if (rect === this.cropping) return
    this.cropping = rect
    this.tellCrop(rect)
  }

  /** Tells the session the frame on the next animation frame, the last one asked winning. */
  protected tellCrop(frame: Rect | null): void {
    this.publishingCrop = { frame }
    if (this.cropFrame === 0) this.cropFrame = requestAnimationFrame(this.publishCrop)
  }

  private readonly publishCrop = (): void => {
    this.cropFrame = 0
    const pending = this.publishingCrop
    this.publishingCrop = null
    if (pending) this.options.onCropFrame(pending.frame)
  }
}
