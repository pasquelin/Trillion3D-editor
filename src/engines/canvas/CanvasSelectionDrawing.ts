import { Container, type Graphics } from 'pixi.js'
import { type Rect, WHITE } from './canvasState'
import { selectionStencil } from './selectionStencil'
import { mapRect } from './layerSpace'
import type { Point } from '../core/geometry'
import { dabSpacing } from './brush'
import { brushRect, grownBy } from './tiles'
import { greyOf, type BrushTarget } from './canvasEngineSupport1'
import { CanvasInput } from './CanvasInput'

export abstract class CanvasSelectionDrawing extends CanvasInput {
  /**
   * A fast drag delivers a handful of `pointermove` for a long distance; drawing only at those
   * points leaves a dotted line. One dab every quarter-radius closes it.
   */
  protected stroke(target: BrushTarget, from: Point, to: Point): void {
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    const step = dabSpacing(this.brush.size)
    const count = Math.ceil(distance / step)

    const points: Point[] = []
    for (let index = 1; index <= count; index += 1) {
      const ratio = index / count
      points.push({
        x: from.x + (to.x - from.x) * ratio,
        y: from.y + (to.y - from.y) * ratio,
      })
    }
    this.dab(target, points)
  }

  /**
   * Every point of the segment in ONE render pass. A pass per point meant a framebuffer bind and
   * a draw call per interpolated dab — up to several hundred inside a single `pointermove`.
   *
   * It is also the only way the opacity comes out right: separate passes composite the dabs onto
   * each other, so a half-opaque stroke darkened at every joint.
   */
  protected dab(target: BrushTarget, points: readonly Point[]): void {
    if (points.length === 0) return

    const radius = this.brush.size / 2
    this.paint(target, [brushRect(points, radius)], () => {
      for (const point of points) this.stamp.circle(point.x, point.y, radius)
    })
  }

  /** What a disc and a run share: the tiles they cost, the one pass, the blend. */
  protected paint(target: BrushTarget, covered: readonly Rect[], trace: () => void): void {
    this.stamp.clear()
    trace()
    this.ink(this.stamp, this.strokeInk(), this.brush.opacity)
    // The fringe is added AFTER the mapping, and it has to be: a filter is applied once the
    // container's transform has run, so its padding counts SURFACE pixels while the brush's
    // radius counts document ones. Added before, a layer scaled 2× recorded half its stroke.
    this.commit(
      target,
      covered.map(box => grownBy(mapRect(target.toSurface, box), this.fringe())),
      this.stamp,
    )
  }

  /**
   * What a stroke lays down: the brush's colour, or `null` for the eraser. On a mask, the brush's
   * grey and, for the eraser, white — a mask reads one channel, and a hole rubbed into it would
   * hide as black does rather than give the layer back.
   */
  protected strokeInk(): number | null {
    if (this.painting === 'mask') return this.tool === 'eraser' ? WHITE : greyOf(this.brush.color)
    return this.tool === 'eraser' ? null : this.brush.color
  }

  /** The colour a sheet lays down, and `null` for the pass that takes colour away. */
  protected ink(sheet: Graphics, color: number | null, alpha: number): void {
    sheet.fill({ color: color ?? 0xffffff, alpha })
    // Erasing is the same pass in `erase` blend: on a transparent layer, painting white would
    // just paint white.
    sheet.blendMode = color === null ? 'erase' : 'normal'
  }

  /**
   * The tiles an undo will put back, then ONE pass onto the surface. `covered` is already in
   * SURFACE space, which is where a filter's padding is counted and where antialiasing spills.
   */
  protected commit(target: BrushTarget, covered: readonly Rect[], sheet: Graphics): void {
    const renderer = this.app?.renderer
    if (!renderer) return

    // Before a single pixel is written: what the tiles hold now is what an undo will put back.
    // Mapped onto the surface by the caller — tiles index the texture, and a stroke on a turned
    // layer covers a different set of them than its document-space box suggests.
    for (const box of covered) this.patches?.touch(box)

    // `clear: false`, or every dab would wipe the stroke that came before it. And `target`,
    // not the `renderTexture` option, which v8 deprecated.
    renderer.render({
      container: this.inSurfaceSpace(target.toSurface, this.clipped(sheet)),
      target: target.surface.texture,
      clear: false,
    })
    this.wrote(target.key)
    this.render()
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
   * Frees the pass, and only the pass. Its borrowed children leave first: a holder freed with
   * its subtree took the brush's stamp with it, and the stamp is built once with the engine —
   * so the first stroke after a marquee was dropped killed the brush for the whole session.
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
