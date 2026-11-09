import { settledWithin } from '@/helpers/settledWithin'
import type { Point } from '../core/geometry'
import type { BrushSettings } from './brush'
import type { CanvasTool } from './canvasTool'
import type { DabTool } from './canvasEngineSupport2'
import type { RetouchEffect } from './retouch'
import { CanvasVectors } from './CanvasVectors'
import type { PaintRefusal } from './paintRule'

export { BLEND_BY_MODE } from './canvasEngineSupport1'
export { OVERLAY_TOKENS } from './canvasEngineSupport2'
export { FALLBACK_COLORS } from './canvasEngineSupport2'
export type { GuidePort } from './canvasEngineSupport1'
export type { LayerPort } from './canvasEngineSupport1'
export type { PathPort } from './canvasEngineSupport1'
export type { SlicePort } from './canvasEngineSupport1'
export type { LayerPixels } from './canvasEngineSupport1'

/** The tools a stroke can be laid with by call: the three that lay a disc where the hand goes. */
export type StrokeTool = Extract<CanvasTool, 'brush' | 'pencil' | 'eraser'>

/**
 * How many dabs of a stroke by call one pass lays: a few hundred, so a stroke of thousands of
 * points takes tens of passes rather than two a point, and no pass piles more dabs than a frame.
 */
const DABS_A_PASS = 256

export class CanvasEngine extends CanvasVectors {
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
   * ONE history entry. The editor's own addition: ADS's agents only ever painted cells. The eraser
   * lays the tab's background where a hole would be wrong (`laidOn`). Why nothing was painted — a
   * gesture in flight (`handsFree` waits it out), a layer that refuses the paint — or null.
   */
  strokeAlong(
    points: readonly Point[],
    tool: StrokeTool,
    brush: BrushSettings,
  ): PaintRefusal | null {
    return this.layAlong([points], tool, brush, null)
  }

  /**
   * Several strokes laid by call as ONE history entry — a path's subpaths, stroked as Photoshop's
   * Stroke Path strokes them: each run of `runs` (document pixels) a drag of `tool` with `brush`,
   * on a layer's own pixels (null: where the brush aims). Why nothing was painted, or null.
   */
  strokeRuns(
    runs: readonly (readonly Point[])[],
    tool: StrokeTool,
    brush: BrushSettings,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong(runs, tool, brush, layerId)
  }

  /**
   * A clone stroke laid by call: along `points` (document pixels), with `brush`, a layer's own
   * pixels (null: the armed layer, where the brush aims) copied from `source` — the first point
   * lays what stands at `source`, each other what stands as far from it — as ONE history entry.
   * The hand's source and alignment are left as they were. Why nothing was painted, or null.
   */
  cloneAlong(
    points: readonly Point[],
    source: Point,
    brush: BrushSettings,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong([points], 'clone', brush, layerId, { source })
  }

  /**
   * A healing stroke laid by call: along `points` (document pixels), with `brush`, a layer's own
   * pixels (null: the armed layer, where the brush aims) healed from `source` — the first point's
   * dab takes its detail from what stands at `source`, each other from what stands as far from it,
   * and its tone from the ring around it — as ONE history entry. The hand's source and alignment
   * are left as they were. Why nothing was healed, or null.
   */
  healAlong(
    points: readonly Point[],
    source: Point,
    brush: BrushSettings,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong([points], 'heal', brush, layerId, { source })
  }

  /**
   * A spot healing stroke laid by call: along `points` (document pixels), with `brush`, on a
   * layer's own pixels (null: the armed layer, where the brush aims) — each dab filling what it
   * covers from its surroundings — as ONE history entry. Why nothing was healed, or null.
   */
  spotHealAlong(
    points: readonly Point[],
    brush: BrushSettings,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong([points], 'spotHeal', brush, layerId)
  }

  /**
   * A blur or sharpen stroke laid by call: along `points` (document pixels), with `brush` and
   * `strength` (0 to 1), on a layer's own pixels (null: the armed layer, where the brush aims) —
   * each dab reworking what the one before left — as ONE history entry. Why nothing was reworked,
   * or null.
   */
  retouchAlong(
    points: readonly Point[],
    effect: RetouchEffect,
    brush: BrushSettings,
    strength: number,
    layerId: string | null = null,
  ): PaintRefusal | null {
    return this.layAlong([points], effect, brush, layerId, { strength })
  }

  /**
   * What a stroke by call is: aimed at `layerId`'s pixels (null: where the brush aims), opened with
   * `tool`, `brush` and what `given` adds — the clone stamp's and the healing brush's source, the
   * retouch's strength — then the dabs of each run, spaced as a hand's are, all of them one entry.
   * The stroke holds what it lays with: the hand's tool, brush and strength are never touched, so a
   * call cannot re-arm the bar.
   */
  private layAlong(
    runs: readonly (readonly Point[])[],
    tool: DabTool,
    brush: BrushSettings,
    layerId: string | null,
    given: { source?: Point; strength?: number } = {},
  ): PaintRefusal | null {
    const first = runs.find(run => run.length > 0)?.[0]
    if (!first) return null
    if (this.gesture.kind !== 'none') return 'paintBusy'
    const target = this.aimedAt(layerId, 'pixels', () => this.aim())
    if (typeof target === 'string') return target
    const { source } = given
    const settings = { brush, strength: given.strength ?? this.strength }
    const offset = source ? { x: source.x - first.x, y: source.y - first.y } : null
    const refused = this.openStroke(target, first, tool, settings, offset)
    if (refused) return refused
    // Ended even when a dab throws: left open, the next stroke's opening would find it in the way,
    // and its recording would never close — but not finished then (`finishStroke`), so the dab's
    // error is the one told. The screen is drawn once, for the whole stroke, whatever happens.
    try {
      for (const [start, ...rest] of runs) {
        if (!start) continue
        // Each run a drag of its own: a dab where it starts, the spacing counted from there.
        this.restartRun()
        this.dab([start])
        // The clone stamp reads its source a move at a time, so what it lays can be cloned in
        // turn: laid all at once, no dab would read what the dabs before it laid. The others lay
        // the same pixels whatever the order, their coverage piled in `max` — in a few passes —
        // or, the blur, the sharpen and the healing brushes, read what lies under each dab as
        // they come to it.
        if (tool === 'clone') {
          let from = start
          for (const point of rest) {
            this.stroke(from, point)
            from = point
          }
          continue
        }
        const dabs = this.dabsThrough([start, ...rest])
        for (let at = 0; at < dabs.length; at += DABS_A_PASS)
          this.dab(dabs.slice(at, at + DABS_A_PASS))
      }
      this.finishStroke()
      return null
    } finally {
      try {
        this.endStroke()
      } finally {
        this.render()
      }
    }
  }
}
