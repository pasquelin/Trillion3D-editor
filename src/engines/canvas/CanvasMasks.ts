import {
  ColorMatrixFilter,
  Container,
  Graphics,
  type Renderer,
  Sprite,
  type Texture,
} from 'pixi.js'
import type { Point } from '../core/geometry'
import { layerById, WHITE, type CanvasState } from './canvasState'
import { maskKey, surfaceLayer } from './compositor'
import type { AwaitingPixels, LayerSurface, MaskFill } from './canvasEngineSupport1'
import type { CanvasView } from './viewport'
import { matrixOf } from './CanvasDocument'
import { CanvasStructure } from './CanvasStructure'
import { copyOf, pour } from './canvasEngineSupport2'
import type { MaskShift } from './commands'
import { holding } from '@/core/history'
import { stepOrder } from './cardBudget'

/** A mask's move (`shiftMask`), and the place of the step that asked it among the card's steps. */
type WaitingMove = MaskShift & { order: number }

/**
 * The editor's addition to ADS's masks, which only took a selection: a mask filled as it is given
 * (everything shown, everything hidden, a region), inverted as one undo step, applied to the
 * layer's own pixels, and shown alone in greys — the way every image editor lets a mask be read.
 */
export abstract class CanvasMasks extends CanvasStructure {
  /** The view of the active layer's mask alone, over the picture, while the view asks for it. */
  private maskAlone: Container | null = null

  /** The move each mask's last waiting request is, followed by the drag's later moves in place. */
  private readonly movesWaiting = new WeakMap<AwaitingPixels, WaitingMove>()

  /**
   * Fills a layer's mask whole or with a region: the pixel half of giving a layer its mask, run
   * again on a redo. Held until its pixels are in (`afterPixels`) — the command that gives the mask
   * runs on the React side, and the surface follows on the next `apply`.
   */
  fillMask(layerId: string, fill: MaskFill): void {
    const key = maskKey(layerId)
    this.afterPixels(key, () => {
      const mask = this.surfaces.get(key)
      if (mask) this.paintMaskFill(layerId, mask, fill)
    })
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
   * Lays layer `layerId`'s mask as the history entry `owner` found it, moved from `from` to `to`,
   * whole pixels of its surface: what keeps a linked mask where it lies on the page while its shape
   * is laid from a corner further out (`setShapeOutline`), and back on the undo — `to` nought. The
   * entry keeps the mask as it found it, the first time (`keptBy`): each move lays that copy
   * again, what a move pushed past the far edge included, and the undo lays it unmoved. What comes
   * in past the near edge is white, as a mask is born — shown: the shape grown there shows as
   * Photoshop's endless mask lets it. Done once the mask's pixels are in (`afterPixels`): the moves
   * of a drag made meanwhile are one, followed to where the last one goes, its copy then weighed in
   * the place of the step that asked (`order`). On the engine brought to `state` first — the stack
   * the step starts from, which a redo or a jump reaches before the store hands it over —, a step of
   * its own for the card's budget: never the command's `hold`, which keeps a drag's steps apart.
   */
  shiftMask(state: CanvasState, layerId: string, { owner, from, to }: MaskShift): void {
    holding(
      () => this.holdStep(),
      () => {
        this.stepTo(state)
        const key = maskKey(layerId)
        const last = this.awaitingPixels.get(key)?.at(-1)
        const waiting = last && this.movesWaiting.get(last)
        if (waiting?.owner === owner) {
          waiting.to = to
          return
        }
        const move = { owner, from, to, order: stepOrder() }
        const asked = this.afterPixels(key, live => this.moveMask(key, live, move), owner)
        if (asked) this.movesWaiting.set(asked, move)
      },
    )
  }

  /**
   * Whether the history entry `owner` can lay layer `layerId`'s mask back as it found it
   * (`shiftMask`): the copy it kept is held, or the move it asked still waits for the mask's pixels
   * — an undo then joins it there. What an outline's undo asks first (`MaskShiftPort.follow`): its
   * copy let go past the card's budget, the history stops at its step. Laid back from where it
   * lies, the pixels a move pushed past the far edge came back white.
   */
  holdsMask(layerId: string, owner: string): boolean {
    const key = maskKey(layerId)
    const waiting = this.awaitingPixels.get(key) ?? []
    return (
      waiting.some(asked => this.movesWaiting.get(asked)?.owner === owner) ||
      this.keptBy(owner, key) !== null
    )
  }

  /**
   * `shiftMask` on pixels in: from the copy the entry `owner` keeps — taken now if it has none and
   * the mask lies as it found it —, else from the mask as it lies, what goes past the far edge
   * lost. Never on a drag's moves, nor on an undo: the copy is the newest step's while the drag
   * lasts, which the card's budget spares, and an undo without it stops (`holdsMask`). Only once
   * the entry has left the history while a step of it still runs — a move that waited for the
   * pixels, a drag going on after its history was discarded —, never kept again from a moved
   * mask, whose undo would lay that.
   */
  private moveMask(key: string, owner: string | null, { from, to, order }: WaitingMove): void {
    const mask = this.surfaces.get(key)
    const renderer = this.app?.renderer
    // A drag's moves made while the pixels came, back where they started: nothing to lay.
    if (!mask || !renderer || (from.x === to.x && from.y === to.y)) return
    const found =
      owner === null
        ? null
        : this.keptBy(owner, key, from.x === 0 && from.y === 0 ? order : undefined)
    if (found) this.layMask(renderer, mask, found, to)
    else {
      const copy = copyOf(renderer, mask.texture)
      this.layMask(renderer, mask, copy, { x: to.x - from.x, y: to.y - from.y })
      copy.destroy(true)
    }
    this.wrote(key)
  }

  /** `picture` laid into `mask` at `at`, the strips it leaves white: one render. */
  private layMask(renderer: Renderer, mask: LayerSurface, picture: Texture, at: Point): void {
    const { width, height } = mask.texture
    const strips = this.fillSheet.clear()
    if (at.x !== 0) strips.rect(at.x > 0 ? 0 : width + at.x, 0, Math.abs(at.x), height)
    if (at.y !== 0) strips.rect(0, at.y > 0 ? 0 : height + at.y, width, Math.abs(at.y))
    strips.fill({ color: WHITE })
    const carried = new Sprite(picture)
    carried.position.set(at.x, at.y)
    const laid = new Container()
    laid.addChild(carried, strips)
    renderer.render({ container: laid, target: mask.texture, clear: true })
    laid.removeChildren()
    laid.destroy()
    carried.destroy({ texture: false, textureSource: false })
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

  protected syncStage(): void {
    super.syncStage()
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
    this.styler?.stale(surfaceLayer(key))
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
