import { ColorMatrixFilter, Container, Graphics, Sprite, type Texture } from 'pixi.js'
import type { Point } from '../core/geometry'
import { layerById, type Rect, WHITE } from './canvasState'
import { isMaskKey, maskKey, maskWearer } from './compositor'
import type { LayerSurface, MaskFill } from './canvasEngineSupport1'
import type { CanvasView } from './viewport'
import { matrixOf } from './CanvasDocument'
import { CanvasStructure } from './CanvasStructure'
import { copyOf, pour } from './canvasEngineSupport2'
import type { MaskShift } from './commands'
import { TextureSpares } from './textureSpares'

/** A move of a mask waiting for its pixels (`shiftMask`): by how much, for which entry. */
type WaitingShift = Pick<MaskShift, 'by' | 'owner'>

/**
 * The editor's addition to ADS's masks, which only took a selection: a mask filled as it is given
 * (everything shown, everything hidden, a region), inverted as one undo step, applied to the
 * layer's own pixels, and shown alone in greys — the way every image editor lets a mask be read.
 */
export abstract class CanvasMasks extends CanvasStructure {
  /** The view of the active layer's mask alone, over the picture, while the view asks for it. */
  private maskAlone: Container | null = null

  /** The token of the mask pixels each history entry kept before it first moved one (`shiftMask`). */
  private readonly shiftKeeps = new Map<string, string>()

  /** The moves asked of each mask, by its key, whose saved pixels are still on their way. */
  private readonly waitingShifts = new Map<string, readonly WaitingShift[]>()

  /** The texture a mask is moved into, and the one it left, swapped at each move (`shiftPixels`). */
  private readonly shiftSpares = new TextureSpares()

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
   * Moves layer `layerId`'s mask by `by`, whole pixels of its surface, inside that surface, for the
   * history entry `owner` — or, `undo`, gives it back as that entry kept it: what keeps a linked
   * mask where it lies on the page while its shape is laid from a corner further out
   * (`setShapeOutline`). What comes in past the surface's edge is white, as a mask is born — shown:
   * the shape grown there shows as Photoshop's endless mask lets it. What goes out past the far
   * edge is kept with the rest by the entry, the first time it moves the mask (`keepSurfaces`):
   * its undo pours the mask back as it was, pixel for pixel, and its redo moves that again. Asked
   * while the mask's saved pixels are still on their way, the move waits for them to land
   * (`pixelsLanded`): moved now, it moved a blank mask, which they then covered.
   */
  shiftMask(layerId: string, { by, owner, undo }: MaskShift): void {
    if (by.x === 0 && by.y === 0) return
    const key = maskKey(layerId)
    const waiting = this.waitingShifts.get(key) ?? []
    if (undo) {
      // Never done: the pixels it waits for have not landed, and there is nothing to give back.
      const left = waiting.filter(shift => shift.owner !== owner)
      if (left.length < waiting.length) return this.waitFor(key, left)
      const token = this.shiftKeeps.get(owner)
      this.shiftKeeps.delete(owner)
      if (token !== undefined && this.restoreSurfaces(token)) return
      // Nothing kept — no renderer — or let go past the card's budget: moved back, what went past
      // the far edge coming back white.
      return this.shiftPixels(key, by)
    }
    if (!this.surfaces.has(key) || this.incomingBytes.has(key)) {
      // A drag's steps move it outwards only: one move by their sum is theirs.
      const last = waiting.at(-1)
      const merged = last?.owner === owner && {
        owner,
        by: { x: last.by.x + by.x, y: last.by.y + by.y },
      }
      return this.waitFor(
        key,
        merged ? [...waiting.slice(0, -1), merged] : [...waiting, { owner, by }],
      )
    }
    this.shiftKept(key, { owner, by })
  }

  /** Lets go, besides, of the mask pixels kept for the entries `ids` (`shiftMask`). */
  releaseSteps(ids: readonly string[]): void {
    super.releaseSteps(ids)
    for (const id of ids) this.shiftKeeps.delete(id)
  }

  dispose(): void {
    this.waitingShifts.clear()
    this.shiftKeeps.clear()
    this.letGo.delete(this.dropShiftSpares)
    this.shiftSpares.release()
    super.dispose()
  }

  /** The moves asked of a mask whose pixels were on their way, done in order once they are in. */
  protected pixelsLanded(key: string): void {
    super.pixelsLanded(key)
    const waiting = this.waitingShifts.get(key)
    if (!waiting || !this.surfaces.has(key) || this.incomingBytes.has(key)) return
    this.waitingShifts.delete(key)
    for (const shift of waiting) this.shiftKept(key, shift)
    this.render()
  }

  /** `shifts` as what waits for mask `key`'s pixels, none forgotten. */
  private waitFor(key: string, shifts: readonly WaitingShift[]): void {
    if (shifts.length > 0) this.waitingShifts.set(key, shifts)
    else this.waitingShifts.delete(key)
  }

  /**
   * Moves mask `key` by `by` for the entry `owner`, its pixels kept for that entry first — once:
   * the steps of a drag merge into one entry, whose undo gives back the mask as the drag found it.
   */
  private shiftKept(key: string, { owner, by }: WaitingShift): void {
    const kept = this.shiftKeeps.get(owner)
    if (kept === undefined || !this.holdsSurfaces(kept)) {
      const token = this.keepSurfaces([key], owner)
      if (token !== null) this.shiftKeeps.set(owner, token)
    }
    this.shiftPixels(key, by)
  }

  /**
   * Mask `key`'s pixels moved by `by` inside its surface, the strips that come in white. Through a
   * spare texture, kept for the next move of the hand's drag and let go once the hand is: a texture
   * a drag, not one a move.
   */
  private shiftPixels(key: string, by: Point): void {
    const mask = this.surfaces.get(key)
    if (!mask) return
    const { width, height } = mask.texture
    const carry = (carried: Sprite) => carried.position.set(by.x, by.y)
    this.retexture(key, mask, { width, height }, carry, this.shiftSpares)
    const strips: Rect[] = []
    if (by.x !== 0)
      strips.push({ x: by.x > 0 ? 0 : width + by.x, y: 0, width: Math.abs(by.x), height })
    if (by.y !== 0)
      strips.push({ x: 0, y: by.y > 0 ? 0 : height + by.y, width, height: Math.abs(by.y) })
    this.fill(mask, WHITE, strips)
    if (this.gesture.kind === 'none') this.shiftSpares.release()
    else this.letGo.add(this.dropShiftSpares)
  }

  /** Lets go of the shift's spare once the hand's drag is over: told as a gesture closes. */
  private readonly dropShiftSpares = (): void => {
    this.letGo.delete(this.dropShiftSpares)
    this.shiftSpares.release()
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
