import {
  Container,
  Graphics,
  Rectangle,
  type Renderer,
  type RenderTexture,
  Sprite,
  Texture,
} from 'pixi.js'
import { isSoftSelection, type CanvasSelection, type RasterSelection } from './canvasSelection'
import { compose, shiftBy } from './layerSpace'
import {
  createSoftCut,
  dropSelectionSprite,
  selectionSprite,
  type SoftCutPass,
} from './selectionMask'
import { coveredBy, enclosing } from './tiles'
import type { Rect } from './canvasState'
import type { BrushTarget } from './canvasEngineSupport1'
import { grownTo, readInto } from './canvasEngineSupport2'
import { CanvasInput } from './CanvasInput'

/** What a soft selection's writes are faded with, built at the gesture's first and reused. */
type SoftScratch = {
  reader: Sprite
  before: RenderTexture | null
  after: RenderTexture | null
  /** `after` cut to the region, which `laid` draws: the scratch is seldom the region's size. */
  shown: Texture | null
  cut: RenderTexture | null
  pass: SoftCutPass | null
  hole: Graphics
  laid: Sprite
  sheet: Container
}

/**
 * How a write fades along a soft selection — feathered, anti-aliased — where a hard one cuts it
 * with a stencil, all or nothing. Every write passes through `layDown`, which asks here first
 * (`softBefore`) and after (`softAfter`): the region it can change read before, the write let
 * through the stencil of everything the selection takes at all, the region read again, then laid
 * back as `before × (1 − m) + after × m` (`SOFT_CUT`). One rule for every tool, whatever its
 * blend: a brush, an eraser, a bucket, a gradient, a clone, a blur, a clear.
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
   * cut to the surface — read into `before`. That region, or null where nothing fades: no soft
   * selection, or a write that misses the surface.
   */
  protected softBefore(renderer: Renderer, target: BrushTarget, covered: readonly Rect[]) {
    if (!isSoftSelection(this.selection)) {
      // A hard selection is cut by its stencil: the cells of a soft one gone are not kept.
      this.dropSoftMask()
      return null
    }
    if (covered.length === 0) return null
    const region = coveredBy(enclosing(covered), target.surface.texture)
    if (region.width === 0 || region.height === 0) return null
    const scratch = this.softScratchOf(target)
    scratch.before = grownTo(scratch.before, region)
    readInto(renderer, scratch.reader, region, scratch.before)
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
    const shown = this.afterOf(scratch, region)
    if (!scratch.after) return
    readInto(renderer, scratch.reader, region, scratch.after)
    scratch.cut = grownTo(scratch.cut, region)
    const intoCut = compose(shiftBy(-region.x, -region.y), target.toSurface)
    renderer.render({
      container: this.inSurfaceSpace(intoCut, this.softMaskOf(selection)),
      target: scratch.cut,
      clear: true,
    })

    const pass = scratch.pass ?? createSoftCut(scratch.before, scratch.cut)
    pass.aim(scratch.before, scratch.cut)
    if (!scratch.pass) {
      scratch.pass = pass
      scratch.laid.filters = [pass.filter]
    }
    scratch.laid.texture = shown
    scratch.laid.position.set(region.x, region.y)
    scratch.hole.clear()
    scratch.hole.rect(region.x, region.y, region.width, region.height)
    this.ink(scratch.hole, null, 1)
    renderer.render({ container: scratch.sheet, target: target.surface.texture, clear: false })
  }

  /**
   * `after`, grown to hold `region`, and the texture showing the region of it — cut again only
   * when the scratch is replaced, its frame moved otherwise, as `readRegion` moves its own.
   */
  private afterOf(scratch: SoftScratch, region: Rect): Texture {
    const after = grownTo(scratch.after, region)
    let shown = scratch.shown
    if (!shown || after !== scratch.after) {
      shown?.destroy()
      // `dynamic`, so the sprite drawing it hears its frame change.
      const frame = new Rectangle(0, 0, region.width, region.height)
      shown = new Texture({ source: after.source, frame, dynamic: true })
      scratch.after = after
      scratch.shown = shown
    }
    shown.frame.width = region.width
    shown.frame.height = region.height
    shown.update()
    return shown
  }

  /** The gesture's scratch, its reader aimed at `target`'s surface. */
  private softScratchOf(target: BrushTarget): SoftScratch {
    const held = this.softScratch
    if (held) {
      held.reader.texture = target.surface.texture
      return held
    }
    const hole = new Graphics()
    const laid = new Sprite()
    const sheet = new Container()
    sheet.addChild(hole, laid)
    const scratch: SoftScratch = {
      reader: new Sprite(target.surface.texture),
      before: null,
      after: null,
      shown: null,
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

  private dropSoftScratch(): void {
    const scratch = this.softScratch
    this.softScratch = null
    if (!scratch) return
    scratch.shown?.destroy()
    for (const texture of [scratch.before, scratch.after, scratch.cut]) texture?.destroy(true)
    scratch.pass?.filter.destroy()
    scratch.sheet.destroy({ children: true, texture: false, textureSource: false })
    scratch.reader.destroy({ texture: false, textureSource: false })
  }
}
