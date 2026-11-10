import { type Container } from 'pixi.js'
import { newId } from '@/helpers/ids'
import { type Layer, type Rect } from './canvasState'
import { layerMatrix, placementOf, surfaceTransform, type Affine } from './layerSpace'
import { guideNear, GUIDE_GRAB, type Axis } from './guides'
import type { Point } from '../core/geometry'
import type { LayerSurface, BrushTarget } from './canvasEngineSupport1'
import { matrixOf } from './CanvasDocument'
import { CanvasInteraction } from './CanvasInteraction'

export abstract class CanvasPainting extends CanvasInteraction {
  /**
   * Where a surface's pixels land in the document, as the engine draws them (`placementOf`): under
   * the groups that hold the layer, against the box `place` was given — the texture rather than
   * the document. Without the groups, a brush on a layer of a moved group painted beside the hand.
   */
  protected surfaceMatrix(layer: Layer, mask: boolean, surface: LayerSurface): Affine {
    return this.state
      ? placementOf(this.state, layer, mask, surface.texture)
      : layerMatrix(surfaceTransform(layer, mask), surface.texture)
  }

  /**
   * Wraps document-space artwork so it lands on the surface's own pixels. One container, reused:
   * a dab runs per `pointermove`, and a fresh node per dab is an allocation per frame of a drag.
   */
  protected inSurfaceSpace(toSurface: Affine, content: Container): Container {
    this.paintSpace.removeChildren()
    this.paintSpace.addChild(content)
    this.paintSpace.setFromMatrix(matrixOf(toSurface, this.paintMatrix))
    return this.paintSpace
  }

  protected documentRect(): Rect | null {
    const state = this.state
    return state ? { x: 0, y: 0, width: state.width, height: state.height } : null
  }

  /**
   * Opens a recording on `target`'s surface, its grid counted against the texture rather than the
   * document: tiles index the surface being written to, and the two only happen to share a size.
   */
  protected beginPixels(target: BrushTarget): void {
    // A new recording throws the open one away, and with it what a stroke under way lays back.
    this.abandonStroke()
    const { width, height } = target.surface.texture
    this.patches?.begin(newId(), target.key, target.surface.texture, { width, height })
  }

  /** Closes the recording `beginPixels` opened: one history entry for what it wrote, if any. */
  protected endPixels(): void {
    const patchId = this.patches?.end() ?? null
    if (patchId) this.options.onPixels(patchId)
    // What a stroke wrote moved its layer's box: drawn again at its end, not at each dab.
    this.boxChanged()
  }

  /**
   * Ends the stroke under way — the paint gesture let go, or a stroke by call laid: what it laid
   * with let go, and its recording closed. The one end a stroke has, the engine's going aside.
   */
  protected endStroke(): void {
    this.dropStroke()
    this.endPixels()
  }

  /** The guide under the pointer, tested in screen pixels so it stays grabbable at any zoom. */
  protected grabGuide(point: Point): { id: string; axis: Axis } | null {
    if (!this.state || !this.view.guides) return null

    const tolerance = GUIDE_GRAB / this.view.viewport.scale
    const vertical = guideNear(this.state.guides, 'x', point.x, tolerance)
    if (vertical) return { id: vertical.id, axis: 'x' }

    const horizontal = guideNear(this.state.guides, 'y', point.y, tolerance)
    return horizontal ? { id: horizontal.id, axis: 'y' } : null
  }
}
