import { Container, Graphics, type Renderer, Sprite } from 'pixi.js'
import { isSoftSelection, type CanvasSelection, type RasterSelection } from './canvasSelection'
import { WHITE, type Rect } from './canvasState'
import { compose, shiftBy } from './layerSpace'
import {
  createSoftCut,
  dropSelectionSprite,
  selectionSprite,
  type SoftCutPass,
} from './selectionMask'
import { coveredBy, enclosing } from './tiles'
import { dropReader, readerOf, type BrushTarget, type Reader } from './canvasEngineSupport1'
import { dropWorking, readInto, type Working, workingFor } from './canvasEngineSupport2'
import { CanvasInput } from './CanvasInput'
import { drawAimed } from './unbind'

/** What a soft selection's writes are faded with, built at the gesture's first and reused. */
type SoftScratch = {
  /** Reads the surface written on; what `under` lays back is hung after it, moved with it. */
  reader: Reader
  shifted: Container
  before: Working | null
  after: Working | null
  cut: Working | null
  pass: SoftCutPass | null
  hole: Graphics
  laid: Sprite
  sheet: Container
}

/**
 * How a write fades along a soft selection — feathered, anti-aliased — where a hard one cuts it
 * with a stencil, all or nothing. Every write passes through `writeOn`, which asks here first
 * (`softBefore`) and after (`softAfter`): the region it can change read before, the write let
 * through the stencil of everything the selection takes at all, the region read again, then laid
 * back as `before × (1 − m) + after × m` (`SOFT_CUT`). One rule for every tool, whatever its
 * blend: a brush, an eraser, a bucket, a gradient, a clone, a blur, a clear.
 *
 * A stroke's passes each lay what the surface held at the press again, its coverage over it
 * (`StrokeBuffer`): their `before` is that — read through `under` — and never what the last pass
 * left, faded already, which a slow hand would fade again and again into a hard edge.
 *
 * A hard selection — the marquees, the lasso, the wand without anti-aliasing — never comes here:
 * its stencil is exact, and costs one pass where this costs four.
 */
export abstract class CanvasSoftCut extends CanvasInput {
  /** The selection's cells as a texture, kept while the selection is the same object. */
  private softMask: { of: RasterSelection; sprite: Sprite } | null = null

  /** The scratch of the gesture under way; `endPixels` lets it go. */
  private softScratch: SoftScratch | null = null

  /**
   * Ahead of a write under a soft selection: the region it can change — the tiles an undo keeps,
   * cut to the surface — read into `before`, what `under` makes laid over it. That region, or null
   * where nothing fades: no soft selection, or a write that misses the surface.
   */
  protected softBefore(
    renderer: Renderer,
    target: BrushTarget,
    covered: readonly Rect[],
    under?: () => Container | null,
  ): Rect | null {
    if (!isSoftSelection(this.selection)) {
      // A hard selection is cut by its stencil: the cells of a soft one gone are not kept.
      this.dropSoftMask()
      return null
    }
    if (covered.length === 0) return null
    const region = coveredBy(enclosing(covered), target.surface.texture)
    if (region.width === 0 || region.height === 0) return null
    const scratch = this.softScratchOf(target)
    scratch.before = workingFor(scratch.before, region, target.surface.texture)
    const beneath = under?.()
    if (beneath) {
      scratch.shifted.position.set(-region.x, -region.y)
      scratch.shifted.addChild(beneath)
      scratch.reader.holder.addChild(scratch.shifted)
    }
    readInto(renderer, scratch.reader, region, scratch.before.view)
    // The pass `under` made is its owner's, and laid next by the write itself.
    scratch.reader.holder.removeChild(scratch.shifted)
    scratch.shifted.removeChildren()
    return region
  }

  /**
   * Behind that write: the region read again into `after`, the selection laid over it into `cut`
   * in the surface's own pixels — a moved or turned layer is cut where the marquee was drawn —
   * then the region emptied and the fade of the two laid in its place.
   */
  protected softAfter(renderer: Renderer, target: BrushTarget, region: Rect): void {
    const scratch = this.softScratch
    const selection = this.selection
    if (!scratch?.before || !isSoftSelection(selection)) return
    const after = (scratch.after = workingFor(scratch.after, region, target.surface.texture))
    readInto(renderer, scratch.reader, region, after.view)
    const cut = (scratch.cut = workingFor(scratch.cut, region))
    const intoCut = compose(shiftBy(-region.x, -region.y), target.toSurface)
    renderer.render({
      container: this.inSurfaceSpace(intoCut, this.softMaskOf(selection)),
      target: cut.view,
      clear: true,
    })

    const { before } = scratch
    const pass = scratch.pass ?? createSoftCut(before.texture, cut.texture)
    if (!scratch.pass) {
      scratch.pass = pass
      scratch.laid.filters = [pass.filter]
    }
    scratch.laid.texture = after.view
    scratch.laid.position.set(region.x, region.y)
    scratch.hole.clear()
    scratch.hole.rect(region.x, region.y, region.width, region.height).fill({ color: WHITE })
    drawAimed(
      () => pass.aim(before.texture, cut.texture),
      () =>
        renderer.render({ container: scratch.sheet, target: target.surface.texture, clear: false }),
      pass.release,
    )
  }

  /** The gesture's scratch, its reader aimed at `target`'s surface. */
  private softScratchOf(target: BrushTarget): SoftScratch {
    const held = this.softScratch
    if (held) {
      held.reader.sprite.texture = target.surface.texture
      return held
    }
    // Emptied, then the fade laid into the hole: laid over what was there, it would be laid twice.
    const hole = new Graphics()
    hole.blendMode = 'erase'
    const laid = new Sprite()
    const sheet = new Container()
    sheet.addChild(hole, laid)
    const scratch: SoftScratch = {
      reader: readerOf(target.surface.texture),
      shifted: new Container(),
      before: null,
      after: null,
      cut: null,
      pass: null,
      hole,
      laid,
      sheet,
    }
    this.softScratch = scratch
    return scratch
  }

  /** The selection's sprite, built again only when the selection is another object. */
  private softMaskOf(selection: RasterSelection): Sprite {
    const held = this.softMask
    if (held?.of === selection) return held.sprite
    if (held) dropSelectionSprite(held.sprite)
    const sprite = selectionSprite(selection)
    this.softMask = { of: selection, sprite }
    return sprite
  }

  protected endPixels(): void {
    this.dropSoftScratch()
    super.endPixels()
  }

  /** Another selection: the cells of the one before are let go at once, not at the next write. */
  setSelection(selection: CanvasSelection): void {
    if (this.softMask?.of !== selection) this.dropSoftMask()
    super.setSelection(selection)
  }

  dispose(): void {
    this.dropSoftScratch()
    this.dropSoftMask()
    super.dispose()
  }

  private dropSoftMask(): void {
    if (this.softMask) dropSelectionSprite(this.softMask.sprite)
    this.softMask = null
  }

  protected dropSoftScratch(): void {
    const scratch = this.softScratch
    this.softScratch = null
    if (!scratch) return
    // The pass first: a texture freed while the pass still holds it is torn out of its bindings.
    scratch.pass?.filter.destroy()
    // The sprite shows a view of `after`, which goes with it below.
    scratch.sheet.destroy({ children: true, texture: false, textureSource: false })
    scratch.shifted.destroy()
    dropReader(scratch.reader)
    for (const working of [scratch.before, scratch.after, scratch.cut]) dropWorking(working)
  }
}
