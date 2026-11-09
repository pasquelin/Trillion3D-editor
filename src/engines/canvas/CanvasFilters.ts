import { RenderTexture, type Renderer, Sprite, Texture } from 'pixi.js'
import { sameSize } from '../core/geometry'
import type { Rect } from './canvasState'
import {
  greyOf,
  type BrushTarget,
  type LayerSurface,
  type PaintSurface,
} from './canvasEngineSupport1'
import { pour } from './canvasEngineSupport2'
import { selectionBounds } from './canvasSelection'
import { filterPlan } from './filterPlan'
import { FilterKit } from './filterPasses'
import { mapRect, type Affine } from './layerSpace'
import type { PaintRefusal } from './paintRule'
import { readsHeight, type PictureFilter } from './pictureFilter'
import { KEEPING_ALPHA, REPLACING } from './strokeBlends'
import { coveredBy, grownBy } from './tiles'
import { isMaskKey, maskWearer } from './compositor'
import { matrixOf } from './CanvasDocument'
import { CanvasRegions } from './CanvasRegions'

/**
 * Where a filter lands and what runs there: the surface aimed at, the way back to the document, the
 * part it changes, the filter as it runs on that surface, and the renderer it runs on.
 */
type Filtering = {
  target: BrushTarget
  toDocument: Affine
  region: Rect
  filter: PictureFilter
  renderer: Renderer
}

/**
 * A filter shown on a layer before it is applied: whose sprite wears it, the texture it wears —
 * the filtered surface itself, or `copy` — and `copy`, the layer with the filter laid over it,
 * made only where some of the old pixels stay: outside a selection, or under a locked alpha.
 */
type Preview = {
  /** The layer the surface is drawn for: its look, should it be styled, wears the preview too. */
  layerId: string
  surface: LayerSurface
  shown: Texture | null
  copy: RenderTexture | null
}

/**
 * The Filter menu's half in the engine: a filter run over a layer's pixels — or its mask — on the
 * GPU (`filterPlan.ts`, `filterPasses.ts`), written back as ONE history entry, cut to the
 * selection; and the same, shown on the layer before it is applied, without writing a pixel.
 */
export abstract class CanvasFilters extends CanvasRegions {
  private kit: FilterKit | null = null
  private preview: Preview | null = null
  /**
   * What lays a filtered surface IN PLACE of the old one: the filtered pixels, replacing what is
   * there (`REPLACING`) — or, on locked transparency, their colour at each pixel's own alpha
   * (`KEEPING_ALPHA`) — under the selection's stencil, faded along a soft one (`CanvasSoftCut`), as
   * every write is. Placed in the surface's own pixels, carried back through the document.
   */
  private sheet: Sprite | null = null

  /**
   * Runs `filter` over the layer `layerId` names — its pixels unless `surface` names its mask;
   * null, the armed one where the brush aims — and lays the result in place of what was there:
   * within the selection when there is one, else over the whole layer. One history entry, the
   * tiles under the selection's box kept for the undo. On a layer whose transparency is locked,
   * every pixel keeps its alpha — the same write every tool goes through (`layDown`). A layer's
   * adjustments stay out of it: its own pixels are filtered, never its graded look. Why nothing was
   * filtered, or null.
   */
  filterLayer(
    layerId: string | null,
    filter: PictureFilter,
    surface: PaintSurface = 'pixels',
  ): PaintRefusal | null {
    // Shown over the very surface this writes: it would hide the write, and go stale.
    this.endFilterPreview()
    const aimed = this.aiming(layerId, filter, surface)
    if (aimed === null || typeof aimed === 'string') return aimed
    const filtered = this.filtered(aimed)
    // Nothing drawn: laid in place of the layer, it would have emptied it.
    if (!filtered) return 'filterBroken'
    const { target, region } = aimed
    this.beginPixels(target)
    // Closed even when the pass throws, as a fill is: left open, the next gesture's opening would
    // throw away what this one had already written, and the undo of it.
    try {
      if (!this.layDown(target, region, this.filterSheet(aimed, filtered))) return null
      this.wrote(target.key)
      this.render()
    } finally {
      this.endPixels()
      this.releaseRuns()
    }
    return null
  }

  /**
   * Shows `filter` on the layer as `filterLayer` would apply it — cut to the selection, the alpha
   * kept where it is locked — in a texture its sprite wears in place of its own: nothing is
   * written, no history entry is made, a save draws the layer as it is (`asDocument`). Called again,
   * it shows the new settings; `endFilterPreview` takes it off. Why it cannot be shown, or null.
   */
  previewFilter(
    layerId: string | null,
    filter: PictureFilter,
    surface: PaintSurface = 'pixels',
  ): PaintRefusal | null {
    const aimed = this.aiming(layerId, filter, surface)
    if (aimed === null || typeof aimed === 'string') {
      this.endFilterPreview()
      return aimed
    }
    const { target, renderer } = aimed
    // Before the run: a preview of another surface ends here, and the textures of its runs with it.
    const preview = this.previewOf(target)
    const filtered = this.filtered(aimed)
    if (!filtered) {
      this.endFilterPreview()
      return 'filterBroken'
    }
    // With nothing of the old pixels kept, what OK writes is the filtered surface itself.
    if (!this.selection && !target.keepsAlpha) return this.show(preview, filtered)
    const { width, height } = target.surface.texture
    const copy = preview.copy ?? RenderTexture.create({ width, height, resolution: 1 })
    preview.copy = copy
    pour(renderer, target.surface.texture, copy)
    // Through the one write every tool takes, aimed at the copy: what OK writes, to the pixel.
    // No recording is open, so no tile is kept.
    const onCopy = { ...target, surface: { ...target.surface, texture: copy } }
    this.layDown(onCopy, aimed.region, this.filterSheet(aimed, filtered))
    return this.show(preview, copy)
  }

  /** Takes the preview off: the layer shows its own pixels again, and the GPU lets go of it. */
  endFilterPreview(): void {
    const preview = this.preview
    this.preview = null
    if (preview) {
      const { sprite } = preview.surface
      // The surface may have been swapped (a crop), or its layer let go, while it showed.
      if (!sprite.destroyed && sprite.texture === preview.shown)
        sprite.texture = preview.surface.texture
      preview.copy?.destroy(true)
      this.showsChanged(preview)
      // Its write under a soft selection kept what it fades with: no gesture is open to need it.
      if (this.gesture.kind === 'none') this.dropSoftScratch()
    }
    this.releaseRuns()
    if (preview) this.render()
  }

  /** A file holds the layer's own pixels, never the filter shown over them. */
  protected asDocument<T>(draw: () => T): T {
    const preview = this.preview
    const shown = preview?.shown
    if (!preview || !shown || preview.surface.sprite.texture !== shown)
      return super.asDocument(draw)
    const { surface } = preview
    surface.sprite.texture = surface.texture
    // A styled layer's look is drawn again from its own pixels, then from the preview again.
    this.styler?.stale(preview.layerId)
    this.refreshClips()
    try {
      return super.asDocument(draw)
    } finally {
      surface.sprite.texture = shown
      this.styler?.stale(preview.layerId)
      this.refreshClips()
    }
  }

  dispose(): void {
    this.endFilterPreview()
    this.sheet?.destroy({ texture: false, textureSource: false })
    this.sheet = null
    this.kit?.destroy()
    this.kit = null
    super.dispose()
  }

  /**
   * Where `filter` lands, as it runs there — or why it cannot (the rule a stroke is held to,
   * `paintNoWebGL` among it; a normal map, which reads colour as height, never on a mask's greys),
   * or null where a selection leaves it nothing of the layer to change.
   */
  private aiming(
    layerId: string | null,
    filter: PictureFilter,
    surface: PaintSurface,
  ): Filtering | PaintRefusal | null {
    const renderer = this.app?.renderer
    if (!renderer || this.gesture.kind !== 'none') return 'paintBusy'
    const target = this.aimedAt(layerId, surface, () => this.aim())
    if (typeof target === 'string') return target
    const onMask = target.paints === 'mask'
    if (onMask && readsHeight(filter.filter)) return 'filterMask'
    const { toDocument } = target
    const region = this.filterRegion(target)
    if (!region) return null
    return { target, toDocument, region, filter: onMask ? inGreys(filter) : filter, renderer }
  }

  /**
   * The surface `aimed` lands on, run through its filter on the GPU: the kit's, until its next run
   * — or null when the filter's shaders do not compile on this GPU.
   */
  private filtered({ target, filter, renderer }: Filtering): RenderTexture | null {
    const { texture } = target.surface
    this.kit ??= new FilterKit(renderer)
    const context = { size: texture, axes: target.toSurface, opaque: target.keepsAlpha }
    return this.kit.run(texture, filterPlan(filter, context))
  }

  /**
   * The part of the surface a filter may change, in its pixels: the selection's box, a pixel of
   * slack round it, or the whole surface without one; null when the selection misses the layer.
   */
  private filterRegion(target: BrushTarget): Rect | null {
    const { texture } = target.surface
    const box = selectionBounds(this.selection)
    const region = box
      ? coveredBy(grownBy(mapRect(target.toSurface, box), 1), texture)
      : { x: 0, y: 0, width: texture.width, height: texture.height }
    return region.width > 0 && region.height > 0 ? region : null
  }

  /** The sheet that lays `filtered` in place of the surface's pixels — see `sheet`. */
  private filterSheet({ target, toDocument }: Filtering, filtered: RenderTexture): Sprite {
    const sheet = (this.sheet ??= new Sprite())
    // The whole surface: the selection's stencil, which the write puts round it, does the cutting.
    sheet.texture = filtered
    sheet.blendMode = target.keepsAlpha ? KEEPING_ALPHA : REPLACING
    sheet.setFromMatrix(matrixOf(toDocument))
    return sheet
  }

  /**
   * The preview of the surface `target` aims at: the one shown already — on the same surface, at
   * its size: a layer back from an undo has a surface of its own — or a new one.
   */
  private previewOf(target: BrushTarget): Preview {
    const held = this.preview
    const { surface } = target
    if (held?.surface === surface && (!held.copy || sameSize(held.copy, surface.texture)))
      return held
    this.endFilterPreview()
    const layerId = isMaskKey(target.key) ? maskWearer(target.key) : target.key
    const made = { layerId, surface, shown: null, copy: null }
    this.preview = made
    return made
  }

  /** Lets go of what the runs kept, the sheet first: nothing still draws a texture freed. */
  private releaseRuns(): void {
    if (this.sheet) this.sheet.texture = Texture.EMPTY
    this.kit?.release()
  }

  /** `preview` wearing `texture` on screen, where its layer shows, and drawn. */
  private show(preview: Preview, texture: Texture): null {
    preview.shown = texture
    preview.surface.sprite.texture = texture
    this.showsChanged(preview)
    this.render()
    return null
  }

  /**
   * What draws a surface beside its own sprite follows it: the clipped layers' stencils, the mask
   * alone, and the look of a styled layer, drawn from what its sprites show (`refreshLook`).
   */
  private showsChanged(preview: Preview): void {
    this.refreshClips()
    this.showMaskAlone()
    this.styler?.stale(preview.layerId)
  }
}

/**
 * A filter as it runs on a mask, which holds greys: clouds between the greys of its colours, as a
 * brush paints one (`greyOf`), and grain the same on every channel.
 */
function inGreys(filter: PictureFilter): PictureFilter {
  if (filter.filter === 'clouds')
    return {
      ...filter,
      foreground: greyOf(filter.foreground),
      background: greyOf(filter.background),
    }
  if (filter.filter === 'addNoise') return { ...filter, monochromatic: true }
  return filter
}
