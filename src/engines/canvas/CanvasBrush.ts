import { RenderTexture } from 'pixi.js'
import { type CanvasSelection } from './canvasSelection'
import { type BrushMark } from './CanvasOverlay'
import { blurRadius, BRUSH_SETTINGS_BY_TOOL, type BrushSettings } from './brush'
import type { LayerSurface } from './canvasEngineSupport1'
import { RINGED_TOOLS } from './canvasEngineSupport2'
import { CanvasViewport } from './CanvasViewport'
import { tuneGaussian } from './gaussian'

/**
 * How far past the disc a softened dab is drawn, in the pixels the softener works in: twice the
 * spread, rounded up — a fractional padding would lose its last pixel of fringe. Zero for none.
 */
const softPadding = (spread: number): number => Math.ceil(spread * 2)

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
    if (!this.hover && !this.refused && !this.overSelection) return
    this.hover = null
    this.refused = false
    this.overSelection = false
    // Never over a cursor something else owns: a gesture holds its own for as long as it runs —
    // a pan keeps `grabbing` across every frame it moves the view by — and space held is a pan
    // in waiting that `releaseSpace` will give back.
    if (this.gesture.kind === 'none' && !this.spacing) this.setCursor('')
    this.overlay.invalidate()
  }

  setBrush(settings: BrushSettings): void {
    this.brush = settings
    this.tuneSoftener()
    // The ring is drawn from this size: without a repaint it would keep the old footprint until
    // the hand next moved, and a size slider would look disconnected from what it sets.
    if (this.ringed()) this.overlay.invalidate()
  }

  /**
   * The tab's background colour, pushed in as the brush is: the far end of a gradient, and what
   * the eraser and a clear lay where a hole would be wrong — on a mask, on locked transparency.
   */
  setBackground(color: number): void {
    this.background = color
  }

  /**
   * How far the edge of a dab is spread, in document pixels — zero for every tool that does not
   * feather.
   *
   * Asked of `BRUSH_SETTINGS_BY_TOOL`, which the bar reads too, so slider and softener cannot
   * drift.
   *
   * The pencil is hard by definition, and that is the whole of what tells it from the brush. The
   * eraser is hard for a reason of Pixi's: a filtered container is drawn into a texture of its
   * own, cleared to nothing, and composed back with the FILTER's blend mode rather than the
   * stamp's — so an `erase` stamp under a filter rubs out against an empty texture and takes
   * nothing away. Softening it would mean moving the blend onto the filter, which no test here
   * can check: there is no GPU under vitest, and this is the one path where being wrong means
   * the eraser silently stops erasing.
   */
  protected softness(): number {
    const feathers = BRUSH_SETTINGS_BY_TOOL[this.tool].includes('hardness')
    return feathers ? blurRadius(this.brush) : 0
  }

  /**
   * How far the softened edge reaches past the disc, in SURFACE pixels — which is the space a
   * filter works in. Zero when nothing is hung, so a hard brush records the box it always did.
   */
  protected fringe(): number {
    return softPadding(this.spread)
  }

  /**
   * The filter is hung on the stamp only while it has something to do. Left in place at zero
   * strength it would still cost a render pass and a framebuffer bind on every dab of a hard
   * brush, which is the common case.
   */
  protected tuneSoftener(): void {
    const spread = this.softness()
    if (spread === this.spread) return

    this.spread = spread
    if (spread === 0) {
      this.stamp.filters = []
      return
    }

    // Half the spread a deviation: three of them reach a spread and a half, inside the padding.
    tuneGaussian(this.softener, spread / 2)
    // On the first pass alone: Pixi adds up the padding of every pass it chains.
    const [across, down] = this.softener
    if (across) across.padding = softPadding(spread)
    if (down) down.padding = 0
    this.stamp.filters = this.softener
  }

  /** What the next dab covers: the disc the size names. */
  protected brushMark(): BrushMark {
    return { radius: this.brush.size / 2 }
  }

  /** Whether the armed tool stamps a disc, and so whether the ring stands for anything. */
  protected ringed(): boolean {
    return RINGED_TOOLS.has(this.tool)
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
   * side, and its surface follows on the next `apply`. Same shape as `fillMask`.
   */
  flattenInto(layerId: string): void {
    const renderer = this.app?.renderer
    if (!renderer || !this.state) return

    const picture = RenderTexture.create({
      width: this.state.width,
      height: this.state.height,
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
  }
}
