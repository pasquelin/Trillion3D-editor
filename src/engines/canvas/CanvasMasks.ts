import { ColorMatrixFilter, Container, Graphics, Sprite, type Texture } from 'pixi.js'
import type { Point } from '../core/geometry'
import { layerById, WHITE } from './canvasState'
import { isMaskKey, maskKey, maskWearer } from './compositor'
import type { LayerSurface, MaskFill } from './canvasEngineSupport1'
import type { CanvasView } from './viewport'
import { matrixOf } from './CanvasDocument'
import { CanvasStructure } from './CanvasStructure'
import { copyOf, pour } from './canvasEngineSupport2'

/**
 * The editor's addition to ADS's masks, which only took a selection: a mask filled as it is given
 * (everything shown, everything hidden, a region), inverted as one undo step, applied to the
 * layer's own pixels, and shown alone in greys — the way every image editor lets a mask be read.
 */
export abstract class CanvasMasks extends CanvasStructure {
  /** The view of the active layer's mask alone, over the picture, while the view asks for it. */
  private maskAlone: Container | null = null

  /**
   * Fills a layer's mask whole or with a region: the pixel half of giving a layer its mask, run
   * again on a redo. Held until the surface exists — the command that gives the mask runs on the
   * React side, and the surface follows on the next `apply`.
   */
  fillMask(layerId: string, fill: MaskFill): void {
    const mask = this.surfaces.get(maskKey(layerId))
    if (!mask) {
      this.pendingMaskFills.set(layerId, fill)
      return
    }
    this.paintMaskFill(layerId, mask, fill)
  }

  /**
   * The layer's pixels cut by its mask, for good: where the mask is black they are gone, where it
   * is grey they fade. The pixel half of applying a mask, before the command takes the mask away.
   */
  applyMask(layerId: string): void {
    const renderer = this.app?.renderer
    const layer = this.state && layerById(this.state, layerId)
    const surface = this.surfaces.get(layerId)
    const cut = renderer && layer && surface ? this.maskedPixels(layer, surface) : null
    if (!renderer || !surface || !cut) return

    pour(renderer, cut, surface.texture)
    cut.destroy(true)
    this.wrote(layerId)
  }

  /**
   * Swaps what a mask shows and hides. Its own undo: the history runs it again rather than keeping
   * the mask before and after (`invertMaskStep`), which at 2048² was 32 MiB an invert. `false`
   * when the layer has no mask to reach.
   */
  invertMask(layerId: string): boolean {
    const renderer = this.app?.renderer
    const target = renderer ? this.paintTargetOf(layerId, 'mask') : null
    if (!renderer || !target) return false
    const { texture } = target.surface
    const copy = copyOf(renderer, texture)
    const negative = new ColorMatrixFilter()
    negative.negative(false)
    pour(renderer, copy, texture, flipped => {
      flipped.filters = [negative]
    })
    negative.destroy()
    copy.destroy(true)
    this.wrote(target.key)
    this.render()
    return true
  }

  /**
   * Moves layer `layerId`'s mask by `by`, whole pixels of its surface, inside that surface: what
   * keeps a linked mask where it lies on the page while its shape is laid from a corner further out
   * (`setShapeOutline`), and back on the undo. What comes in past the surface's edge is white, as a
   * mask is born — shown: the shape grown there shows as Photoshop's endless mask lets it; what
   * goes out past the far edge, beyond the shape, is lost.
   */
  shiftMask(layerId: string, by: Point): void {
    const key = maskKey(layerId)
    const mask = this.surfaces.get(key)
    const renderer = this.app?.renderer
    if (!renderer || !mask || (by.x === 0 && by.y === 0)) return
    const { width, height } = mask.texture
    this.retexture(key, mask, { width, height }, carried => carried.position.set(by.x, by.y))
    const strips = new Graphics()
    if (by.x !== 0) strips.rect(by.x > 0 ? 0 : width + by.x, 0, Math.abs(by.x), height)
    if (by.y !== 0) strips.rect(0, by.y > 0 ? 0 : height + by.y, width, Math.abs(by.y))
    strips.fill({ color: WHITE })
    renderer.render({ container: strips, target: mask.texture, clear: false })
    strips.destroy()
  }

  setView(view: CanvasView): void {
    // A pan or a zoom moves the world, the view of the mask with it: redrawn only when toggled.
    const toggled = view.maskAlone !== this.view.maskAlone
    super.setView(view)
    if (!toggled) return
    this.showMaskAlone()
    this.render()
  }

  /**
   * `draw` over the document as a file holds it, then the tab put back as it was: the view of a
   * mask alone set aside — saved, it wrote the grey mask as the picture — and the caption being
   * typed drawn in: its field shows it on screen, and ⌘S while typing saves it too.
   */
  protected asDocument<T>(draw: () => T): T {
    const typed = this.editing && this.state ? layerById(this.state, this.editing) : null
    const shown = this.maskAlone?.visible ? this.maskAlone : null
    if (typed) {
      this.editing = null
      this.syncLayer(typed)
    }
    if (shown) shown.visible = false
    // Composed now, the caption typed included: the picture is read straight off the tree.
    this.refreshStyles()
    try {
      return draw()
    } finally {
      if (shown) shown.visible = true
      if (typed) {
        this.editing = typed.id
        this.syncLayer(typed)
      }
    }
  }

  protected reconcile(): void {
    super.reconcile()
    // After the tree: restacking the world takes every child off, the view of the mask included.
    // Drawn by whoever reconciled.
    this.showMaskAlone()
  }

  /**
   * What `surface` — `key`'s, a layer's or its mask's — shows: `texture` in place of its own pixels,
   * a filter's preview, or its own again (null). What draws from what a sprite shows follows it:
   * the clipped layers' stencils, the mask shown alone, a styled layer's look (`refreshLook`).
   */
  protected showOnSurface(surface: LayerSurface, key: string, texture: Texture | null): void {
    if (!surface.sprite.destroyed) surface.sprite.texture = texture ?? surface.texture
    this.refreshClips()
    this.showMaskAlone()
    this.styler?.stale(isMaskKey(key) ? maskWearer(key) : key)
  }

  /**
   * The active layer's mask, in greys over a black page, on top of the whole picture — or
   * nothing, when the view does not ask for it or the layer has no mask. A sprite of its own over
   * the mask's texture: the one the layer wears is a stencil, which Pixi never draws. Built once
   * and moved along: a drag reconciles every frame.
   */
  protected showMaskAlone(): void {
    const state = this.state
    const layer = state && state.activeLayerId ? layerById(state, state.activeLayerId) : null
    const mask = layer?.mask ? this.surfaces.get(maskKey(layer.id)) : undefined
    if (!this.view.maskAlone || !state || !layer || !mask) {
      this.maskAlone?.destroy({ children: true, texture: false, textureSource: false })
      this.maskAlone = null
      this.viewScreen(true)
      return
    }

    const shown = this.maskAlone ?? new Container()
    if (!this.maskAlone) shown.addChild(new Graphics(), new Sprite())
    const [page, greys] = shown.children
    // The page redrawn only when the picture changed size: a drag reconciles every frame.
    const size = `${state.width}x${state.height}`
    if (page instanceof Graphics && page.label !== size) {
      page.label = size
      page.clear()
      page.rect(0, 0, state.width, state.height)
      page.fill({ color: 0x000000 })
    }
    if (greys instanceof Sprite) {
      // What the mask shows: its own pixels, or a filter's preview over them.
      greys.texture = mask.sprite.texture
      // Under its groups, as the stencil it reads is: a layer of a moved or turned group wears
      // its mask there, not where its own transform alone would put it.
      greys.setFromMatrix(matrixOf(this.surfaceMatrix(layer, true, mask)))
    }
    this.maskAlone = shown
    // A coverage in greys, shown as it is held: no light for the view to expose.
    this.viewScreen(false)
    // Last, so on top of the picture whatever was restacked under it.
    this.world.addChild(shown)
  }
}
