import { settledWithin } from '@/helpers/settledWithin'
import type { Point } from '../core/geometry'
import type { BrushSettings } from './brush'
import type { CanvasTool } from './canvasTool'
import { CanvasPictures } from './CanvasPictures'
import type { PaintRefusal } from './paintRule'

export { BLEND_BY_MODE } from './canvasEngineSupport1'
export { OVERLAY_TOKENS } from './canvasEngineSupport2'
export { FALLBACK_COLORS } from './canvasEngineSupport2'
export type { GuidePort } from './canvasEngineSupport1'
export type { LayerPort } from './canvasEngineSupport1'
export type { LayerPixels } from './canvasEngineSupport1'

/** The tools a stroke can be laid with by call: the three that lay a disc where the hand goes. */
export type StrokeTool = Extract<CanvasTool, 'brush' | 'pencil' | 'eraser'>

export class CanvasEngine extends CanvasPictures {
  /**
   * Moves the engine's surface — its canvas, its overlay, what the pointer and the wheel tell it —
   * into another element, its textures untouched. The editor's addition: a picture's tab is laid
   * down again when its file moves, and the strokes held on the GPU must go with it. Nothing
   * before the engine is mounted, nor for the element it already fills.
   */
  rehost(host: HTMLElement): void {
    const from = this.host
    if (!this.app || !from || from === host) return
    this.detachHost(from)
    this.attachHost(host)
  }

  /**
   * Whether the hand let go of the tab: true once no gesture is under way — at once when none is
   * — or false after `ms` with one still going. A stroke or a fill asked by call waits on it
   * rather than being refused: it lands once the drag ends, a step of its own after it.
   */
  handsFree(ms: number): Promise<boolean> {
    return settledWithin(
      ms,
      heard => {
        this.letGo.add(heard)
        return () => this.letGo.delete(heard)
      },
      () => (this.gesture.kind === 'none' ? true : undefined),
      () => false,
    )
  }

  /**
   * A stroke laid by call rather than by hand — what an agent asks for: the dabs a drag along
   * `points` (document pixels) lays, with the tool and the brush it names, on the armed layer, as
   * ONE history entry. The editor's own addition: ADS's agents only ever painted cells.
   *
   * The tool and the brush the hand holds are put back after: a call must not re-arm the bar.
   * Why nothing was painted — a gesture in flight (`handsFree` waits it out), a layer that refuses
   * the paint — or null.
   */
  strokeAlong(
    points: readonly Point[],
    tool: StrokeTool,
    brush: BrushSettings,
  ): PaintRefusal | null {
    const [first, ...rest] = points
    if (!first) return null
    if (this.gesture.kind !== 'none') return 'paintBusy'

    const held = { tool: this.tool, brush: this.brush }
    // The tool before the brush: `setBrush` tunes the softener for the tool it finds armed.
    this.tool = tool
    this.setBrush(brush)
    try {
      const target = this.aim()
      if (typeof target === 'string') return target
      this.beginPixels(target)
      this.dab(target, [first])
      let from = first
      for (const point of rest) {
        this.stroke(target, from, point)
        from = point
      }
      this.endPixels()
      this.render()
      return null
    } finally {
      this.tool = held.tool
      this.setBrush(held.brush)
    }
  }
}
