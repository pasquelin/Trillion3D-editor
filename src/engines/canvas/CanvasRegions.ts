import { Rectangle, type Renderer, RenderTexture } from 'pixi.js'
import { layerById, type CanvasState } from './canvasState'
import type { CanvasSelection, RasterSelection } from './canvasSelection'
import type { Point, Size } from '../core/geometry'
import { dabSpacing } from './brush'
import type { CanvasTool } from './canvasTool'
import { compose, mapRect, NO_MAP } from './layerSpace'
import { composedRule, gradeRefusal, readRefusal, type PaintRefusal } from './paintRule'
import {
  quickDab,
  quickPicture,
  type QuickMode,
  type QuickPicture,
  type QuickStroke,
} from './quickSelect'
import { cellsOfSelection, cellsOver, selectionOfCells } from './selectionOps'
import { coveredBy } from './tiles'
import { antiAliased, likeTaken, wandMask, type WandOptions, type WandPicture } from './wand'
import { CanvasPictures } from './CanvasPictures'

/** A picture read on the whole picture's cells, and what it was read from — the cache's key. */
type Read<P> = {
  state: CanvasState
  writes: number
  layerId: string
  sampleAll: boolean
  cells: Size
  picture: P
}

/**
 * A quick selection stroke: its growth, its cells, the picture's size, the frame it shows on, and
 * whether it changed anything not shown yet — a stroke over what is already taken leaves the
 * selection as it was, and a release after the last frame showed it publishes nothing again.
 */
type QuickHold = {
  stroke: QuickStroke
  cells: Size
  size: Size
  frame: number
  changed: boolean
}

/**
 * The selections read off colours: the magic wand's click, Select › Grow and Similar, and the
 * quick selection brush — each on the cells a whole-picture selection is laid on (`cellsOver`):
 * one per pixel up to a cap, past which the picture is read shrunk. A read-back stalls the GPU,
 * and an 8K picture is 64 M pixels of it.
 */
export abstract class CanvasRegions extends CanvasPictures {
  /** The last picture the quick selection read, kept while nothing it was read from changed. */
  private quickRead: Read<QuickPicture> | null = null

  /** The quick selection stroke under way by hand, if any. */
  private quick: QuickHold | null = null

  /**
   * The magic wand: the part of a layer (null: the armed one) — or, with `sampleAll`, of the
   * picture as it is seen — whose colour, as it shows in the picture, is within `tolerance` of
   * the one at `point` on each channel: only what touches it through such colours when
   * `contiguous`, else every such pixel; its edge softened a pixel wide with `antiAlias`. Beyond
   * the layer is transparent, so a click on the empty around it spreads there too.
   *
   * The region, null where it holds nothing (a point off the picture), or why the layer cannot be
   * read (`readRefusal`; `readBusy` while its pixels are not up yet).
   */
  wandRegion(
    layerId: string | null,
    point: Point,
    options: WandOptions,
  ): RasterSelection | PaintRefusal | null {
    const state = this.state
    const inside =
      !!state && point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height
    // A click off the picture is refused as one on it would be, and reads nothing.
    const read = this.readCells(layerId, options.sampleAll, inside)
    if (typeof read === 'string') return read
    if (!read || !state) return null
    const { cells, picture } = read
    const seed = {
      x: Math.floor((point.x * cells.width) / state.width),
      y: Math.floor((point.y * cells.height) / state.height),
    }
    const mask = wandMask(picture, seed, options.tolerance, options.contiguous)
    const laid = options.antiAlias ? antiAliased(mask, cells.width, cells.height) : mask
    return selectionOfCells(laid, state)
  }

  /**
   * Select › Grow (`contiguous`) and Similar: `selection` with the pixels of like colour — within
   * `tolerance` of the range its own span, on the layer (null: the armed one) or the picture as
   * seen with `sampleAll` — that touch it, or every such pixel of the picture. Null when nothing
   * is left, or why the layer cannot be read.
   */
  grownRegion(
    layerId: string | null,
    selection: CanvasSelection,
    options: WandOptions,
  ): CanvasSelection | PaintRefusal {
    const state = this.state
    const read = this.readCells(layerId, options.sampleAll)
    if (typeof read === 'string') return read
    const taken = state && cellsOfSelection(selection, state)
    if (!read || !state || !taken) return selection
    const grown = likeTaken(read.picture, taken, options.tolerance, options.contiguous)
    return selectionOfCells(grown, state)
  }

  /**
   * A quick selection stroke by call: along `points` (document pixels) with a brush of `size`,
   * the regions of like colour under it added to `base` — or taken from it — read on the layer
   * (null: the armed one), or the picture as seen with `sampleAll`. What is left, or why the
   * layer cannot be read.
   */
  quickRegion(
    layerId: string | null,
    base: CanvasSelection,
    points: readonly Point[],
    stroke: { size: number; mode: QuickMode; sampleAll: boolean },
  ): CanvasSelection | PaintRefusal {
    const state = this.state
    const read = this.readQuick(layerId, stroke.sampleAll)
    if (typeof read === 'string') return read
    const mask = state && cellsOfSelection(base, state)
    if (!read || !state || !mask) return base
    const growth = { picture: read.picture, mask, mode: stroke.mode, stack: [] }
    const hold = { stroke: growth, cells: read.cells, size: state, frame: 0, changed: false }
    let from = points[0]
    for (const point of points) {
      if (from && dabAlong(hold, from, point, stroke.size)) hold.changed = true
      from = point
    }
    return hold.changed ? selectionOfCells(mask, state) : base
  }

  /**
   * The press of a quick selection stroke by hand, in `mode`: the picture read — or the one held
   * since the last stroke, while nothing changed — and the first dab. False when it cannot be.
   */
  protected beginQuick(point: Point, mode: QuickMode): boolean {
    const state = this.state
    const read = this.readQuick(null, this.wand.sampleAll)
    const mask = state && cellsOfSelection(this.selection, state)
    if (typeof read === 'string' || !read || !state || !mask) return false
    this.dropQuick()
    const stroke = { picture: read.picture, mask, mode, stack: [] }
    this.quick = { stroke, cells: read.cells, size: state, frame: 0, changed: false }
    this.quickAlong(point, point)
    return true
  }

  /** The stroke moved from `from` to `to`: the dabs between, the selection shown at the next frame. */
  protected quickAlong(from: Point, to: Point): void {
    const quick = this.quick
    if (!quick || !dabAlong(quick, from, to, this.brush.size)) return
    quick.changed = true
    if (quick.frame === 0) quick.frame = requestAnimationFrame(this.showQuick)
  }

  /** The stroke let go: what it left becomes the selection, at once. */
  protected endQuick(): void {
    const quick = this.quick
    if (!quick) return
    if (quick.frame !== 0) cancelAnimationFrame(quick.frame)
    quick.frame = 0
    if (quick.changed) this.showQuick()
    this.quick = null
  }

  /**
   * The stroke's cells as the selection, once a frame: cutting four million cells down to their
   * box and walking their outline is the cost of a move, and a frame holds several.
   */
  private readonly showQuick = (): void => {
    const quick = this.quick
    if (!quick) return
    quick.frame = 0
    quick.changed = false
    this.publishSelection(selectionOfCells(quick.stroke.mask, quick.size))
  }

  private dropQuick(): void {
    if (this.quick?.frame) cancelAnimationFrame(this.quick.frame)
    this.quick = null
  }

  /** Another tool: the picture the brush read, held for its next stroke, is let go. */
  setTool(tool: CanvasTool): void {
    if (tool !== 'quickSelect') this.quickRead = null
    super.setTool(tool)
  }

  dispose(): void {
    this.dropQuick()
    this.quickRead = null
    super.dispose()
  }

  /** The quick selection's read, softened once and kept while its picture is unchanged. */
  private readQuick(
    layerId: string | null,
    sampleAll: boolean,
  ): Read<QuickPicture> | PaintRefusal | null {
    const state = this.state
    const id = layerId ?? state?.activeLayerId ?? ''
    const held = this.quickRead
    if (
      held &&
      state === held.state &&
      this.writes === held.writes &&
      id === held.layerId &&
      sampleAll === held.sampleAll
    )
      return held
    const read = this.readCells(layerId, sampleAll)
    if (typeof read === 'string' || !read) return read
    if (!state) return 'noLayer'
    this.quickRead = {
      state,
      writes: this.writes,
      layerId: id,
      sampleAll,
      cells: read.cells,
      picture: quickPicture(read.picture),
    }
    return this.quickRead
  }

  /**
   * A layer (null: the armed one) as it shows in the picture — placed, turned and scaled under its
   * groups, its mask cut in — or with `sampleAll` the picture as it is seen, read on the whole
   * picture's cells. Only what the layer covers is read back; the rest is the transparent it is.
   * Null with no picture, or nothing `wanted` once the layer is known readable; why the layer
   * cannot be read (`readBusy` while its pixels are not up) — read through its gradings, which
   * compile on WebGL 2 alone, as the picture seen is through every one.
   */
  private readCells(
    layerId: string | null,
    sampleAll: boolean,
    wanted = true,
  ): { cells: Size; picture: WandPicture } | PaintRefusal | null {
    const state = this.state
    const renderer = this.app?.renderer
    const cells = state && cellsOver(state)
    if (!state) return 'noLayer'
    if (sampleAll) {
      const ungraded = composedRule(state, this.gradesPixels())
      if (ungraded) return ungraded
      // A picture still pouring into its layers would be read blank, and kept so.
      const pouring = this.pendingSnapshots.size > 0 || this.pendingPictures.size > 0
      if (!renderer || pouring) return 'readBusy'
      if (!cells || !wanted) return null
      return { cells, picture: { ...cells, pixels: this.seenPixels(renderer, state, cells) } }
    }
    const layer = layerById(state, layerId ?? state.activeLayerId)
    if (!layer) return 'noLayer'
    const refused = readRefusal(state, layer) ?? gradeRefusal([layer], this.gradesPixels())
    if (refused) return refused
    const surface = this.surfaces.get(layer.id)
    if (!renderer || !surface) return 'readBusy'
    if (!cells || !wanted) return null
    const shrink = { ...NO_MAP, a: cells.width / state.width, d: cells.height / state.height }
    const { width, height } = surface.texture
    const placed = compose(shrink, this.surfaceMatrix(layer, false, surface))
    // What the layer covers of the cells, in whole cells.
    const covered = coveredBy(mapRect(placed, { x: 0, y: 0, width, height }), cells)
    const pixels = new Uint8ClampedArray(cells.width * cells.height * 4)
    if (covered.width > 0 && covered.height > 0) {
      const read = this.placedPixels(layer, surface, renderer, covered, shrink)
      const row = covered.width * 4
      for (let line = 0; line < covered.height; line += 1) {
        const into = ((covered.y + line) * cells.width + covered.x) * 4
        pixels.set(read.subarray(line * row, (line + 1) * row), into)
      }
    }
    return { cells, picture: { ...cells, pixels } }
  }

  /**
   * The picture as its tab shows it — every layer, every adjustment, the view of a mask alone set
   * aside, a float picture's light through the view's exposure and tone map — shrunk onto `cells`,
   * straight. The world carries pan and zoom, which a read has no business with: it is drawn at the
   * cells' scale and put back.
   */
  private seenPixels(renderer: Renderer, state: CanvasState, cells: Size): Uint8ClampedArray {
    const picture = RenderTexture.create({
      width: cells.width,
      height: cells.height,
      resolution: 1,
    })
    this.unpanned(cells.width / state.width, cells.height / state.height, () =>
      this.asDocument(() => {
        // The world alone carries no view: the screen's is hung for this read only.
        this.throughView(this.world, () =>
          renderer.render({ container: this.world, target: picture, clear: true }),
        )
      }),
    )
    try {
      const frame = new Rectangle(0, 0, cells.width, cells.height)
      return this.readStraight(renderer, { target: picture, frame, resolution: 1 }).pixels
    } finally {
      picture.destroy(true)
    }
  }
}

/**
 * The dabs a stroke lays from `from` to `to` (document pixels) — every quarter of the size, as the
 * brush lays its own; `to` alone for a press — grown on `hold`'s cells. Whether any changed.
 */
function dabAlong(hold: QuickHold, from: Point, to: Point, size: number): boolean {
  const across = hold.cells.width / hold.size.width
  const down = hold.cells.height / hold.size.height
  const radius = (size / 2) * across
  const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / dabSpacing(size)))
  const start = from.x === to.x && from.y === to.y ? count : 1
  let changed = false
  for (let index = start; index <= count; index += 1) {
    const ratio = index / count
    const at = {
      x: (from.x + (to.x - from.x) * ratio) * across,
      y: (from.y + (to.y - from.y) * ratio) * down,
    }
    if (quickDab(hold.stroke, at, radius)) changed = true
  }
  return changed
}
