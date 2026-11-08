import { settledWithin } from '@/helpers/settledWithin'
import type { Point } from '../core/geometry'
import type { BrushSettings } from './brush'
import type { CanvasTool } from './canvasTool'
import type { BrushTarget } from './canvasEngineSupport1'
import { samplesSurface, type RetouchEffect } from './retouch'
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
    return this.layAlong(points, tool, brush, null)
  }

  /**
   * A clone stroke laid by call: along `points` (document pixels), with `brush`, a layer's own
   * pixels (null: the armed layer, where the brush aims) copied from `source` — the first point
   * lays what stands at `source`, each other what stands as far from it — as ONE history entry.
   * The hand's source and alignment are left as they were, as its tool and brush are. Why nothing
   * was painted, or null.
   */
  cloneAlong(
    points: readonly Point[],
    source: Point,
    brush: BrushSettings,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong(points, 'clone', brush, layerId, (target, first) =>
      this.beginSampling(target, { x: source.x - first.x, y: source.y - first.y }, first),
    )
  }

  /**
   * A blur or sharpen stroke laid by call: along `points` (document pixels), with `brush` and
   * `strength` (0 to 1), on a layer's own pixels (null: the armed layer, where the brush aims) —
   * read as they were before the stroke — as ONE history entry. The hand's tool, brush and
   * strength are left as they were. Why nothing was reworked, or null.
   */
  retouchAlong(
    points: readonly Point[],
    effect: RetouchEffect,
    brush: BrushSettings,
    strength: number,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong(points, effect, brush, layerId, (target, first) =>
      this.beginSampling(target, { x: 0, y: 0 }, first, strength),
    )
  }

  /**
   * What a stroke by call is: armed with `tool` and `brush`, aimed at `layerId`'s pixels (null:
   * where the brush aims), opened by `begin` — false when it cannot be — then the dabs, one entry.
   */
  private layAlong(
    points: readonly Point[],
    tool: CanvasTool,
    brush: BrushSettings,
    layerId: string | null,
    begin: (target: BrushTarget, first: Point) => boolean = () => true,
  ): PaintRefusal | null {
    const [first, ...rest] = points
    if (!first) return null
    if (this.gesture.kind !== 'none') return 'paintBusy'

    const held = { tool: this.tool, brush: this.brush }
    // The tool before the brush: `setBrush` tunes the softener for the tool it finds armed.
    this.tool = tool
    this.setBrush(brush)
    let recording = false
    try {
      const target = this.aimedAt(layerId, 'pixels', () => this.aim())
      if (typeof target === 'string') return target
      if (!begin(target, first)) return 'paintBusy'
      this.beginPixels(target)
      recording = true
      this.dab(target, [first])
      let from = first
      for (const point of rest) {
        this.stroke(target, from, point)
        from = point
      }
      this.render()
      return null
    } finally {
      // Closed even when a dab throws: left open, the next stroke's opening would throw away what
      // this one had already written, and the undo of it.
      if (recording) this.endPixels()
      this.dropSampling()
      // The copy of the whole surface is kept for the hand's next stroke only: under a tool that
      // never reads it, it held 256 MB at 8192² until the tool changed.
      if (!samplesSurface(held.tool)) this.dropSampleCopy()
      this.tool = held.tool
      this.setBrush(held.brush)
    }
  }
}
