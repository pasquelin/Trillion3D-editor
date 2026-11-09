import {
  type Application,
  Container,
  Rectangle,
  RenderTexture,
  Sprite,
  type Texture,
} from 'pixi.js'
import {
  allLayers,
  holdsPixels,
  layerById,
  type CanvasState,
  type Layer,
  type Rect,
} from './canvasState'
import type { RasterSelection } from './canvasSelection'
import type { RgbaImage } from '@shared/domain/png'
import type { LayerSurface, LayerThumbnails } from './canvasEngineSupport1'
import { pour } from './canvasEngineSupport2'
import { maskKey } from './compositor'
import { compose, mapRect, NO_MAP, type Affine } from './layerSpace'
import { styleReach } from './layerStyles'
import { readRefusal, type PaintRefusal } from './paintRule'
import { cellsOver, selectionOfCells } from './selectionOps'
import { wandMask } from './wand'
import type { Point } from '../core/geometry'
import { matrixOf } from './CanvasDocument'
import { CanvasMasks } from './CanvasMasks'
import { coveredBy, grownBy } from './tiles'

/**
 * One layer as an export takes it: its pixels over the part of the picture it covers, straight,
 * that part's corner at `left`, `top` — a `.psd` layer record holds its own bounds, and reading
 * every layer over the whole picture held ten 4096² layers at once. `styled`: its look, its styles
 * drawn into it with its fill, as far as they reach — what a file that cannot carry them gets.
 */
type LayerPicture = {
  layerId: string
  left: number
  top: number
  image: RgbaImage
  styled: boolean
}

/** The renderer the engine draws and reads back with. */
type Renderer = Application['renderer']

const NOTHING: RgbaImage = { width: 0, height: 0, pixels: new Uint8ClampedArray(0) }

/**
 * What `pixels` shows over `frame` of the picture, let go once read — read as pixels, never
 * through a PNG: encoding each layer to decode it again cost a `.psd` of ten 4096² layers some
 * 700 MB at its peak. Held in a container: Pixi reads a texture handed alone whole, its frame
 * ignored.
 */
function framedPixels(pixels: Sprite, renderer: Renderer, frame: Rect): Uint8ClampedArray {
  const holder = new Container()
  holder.addChild(pixels)
  const read = renderer.extract.pixels({
    target: holder,
    frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
    resolution: 1,
  })
  holder.destroy({ children: true, texture: false, textureSource: false })
  return read.pixels
}

/**
 * Each layer drawn alone — placed, turned and scaled as it shows under its groups, its mask
 * applied, its opacity and blend left to the file that receives it: what a layered export (a
 * `.psd`) carries, where the `.ora` keeps the surfaces themselves. And the thumbnails of the
 * Layers rows, drawn again for the surfaces written since they were last drawn.
 */
export class CanvasPictures extends CanvasMasks {
  /**
   * Every layer with pixels of its own (a group and an adjustment have none), bottom first, each
   * read back only as it is taken: a caller that packs one before asking for the next holds one
   * layer's pixels at a time, never the whole stack's. Null before the engine is up.
   */
  layerPictures(): Iterable<LayerPicture> | null {
    const state = this.state
    const renderer = this.app?.renderer
    if (!state || !renderer) return null
    return this.readLayers(state, renderer)
  }

  private *readLayers(state: CanvasState, renderer: Renderer): Generator<LayerPicture> {
    for (const layer of allLayers(state.layers)) {
      if (!holdsPixels(layer)) continue
      const surface = this.surfaces.get(layer.id)
      if (surface) yield this.pictureOf(layer, surface, state, renderer)
    }
  }

  private pictureOf(
    layer: Layer,
    surface: LayerSurface,
    state: CanvasState,
    renderer: Renderer,
  ): LayerPicture {
    const placement = this.surfaceMatrix(layer, false, surface)
    const { width, height } = surface.texture
    const look = this.lookOf(layer)
    // What it covers of the picture, in whole pixels — its look, as far as its effects reach.
    const reach = look ? styleReach(layer.styles) : 0
    const covered = coveredBy(
      grownBy(mapRect(placement, { x: 0, y: 0, width, height }), reach),
      state,
    )
    const styled = look !== null
    if (covered.width === 0 || covered.height === 0)
      return { layerId: layer.id, left: 0, top: 0, image: NOTHING, styled }

    const pixels = look
      ? framedPixels(new Sprite(look), renderer, covered)
      : this.placedPixels(layer, surface, renderer, covered)
    return {
      layerId: layer.id,
      left: covered.x,
      top: covered.y,
      image: { width: covered.width, height: covered.height, pixels },
      styled,
    }
  }

  /**
   * One layer's pixels over `frame` of the picture, as it shows there — placed, turned and scaled
   * under its groups, its mask cut in — premultiplied as the GPU hands them back. `view` maps the
   * picture into the space `frame` is read in: a shrink, for a picture read at fewer pixels.
   */
  private placedPixels(
    layer: Layer,
    surface: LayerSurface,
    renderer: Renderer,
    frame: Rect,
    view: Affine = NO_MAP,
  ): Uint8ClampedArray {
    // The mask cut in where the layer's own pixels are, as a merge draws it, then the whole
    // placed as the screen shows it.
    const cut = layer.mask?.enabled ? this.maskedPixels(layer, surface) : null
    const pixels = new Sprite(cut ?? surface.texture)
    pixels.setFromMatrix(matrixOf(compose(view, this.surfaceMatrix(layer, false, surface))))
    const read = framedPixels(pixels, renderer, frame)
    cut?.destroy(true)
    return read
  }

  /**
   * The magic wand: the part of a layer (null: the armed one) whose colour, as the layer shows in
   * the picture, is within `tolerance` of the one at `point` on each channel — only what touches
   * it through such colours when `contiguous`, else every such pixel. Beyond the layer is
   * transparent, so a click on the empty around it spreads there too. Decided on the cells a
   * whole-picture selection is laid on: one per pixel up to a cap, past which the picture is read
   * shrunk — the read-back stalls the GPU, and an 8K picture is 64 M pixels of it. Only what the
   * layer covers is read back, as `readLayer` reads it; the rest is the transparent it is.
   *
   * The region, null where it holds nothing (a point off the picture), or why the layer cannot be
   * read (`readRefusal`; `readBusy` while its pixels are not up yet).
   */
  wandRegion(
    layerId: string | null,
    point: Point,
    tolerance: number,
    contiguous: boolean,
  ): RasterSelection | PaintRefusal | null {
    const state = this.state
    const layer = state && layerById(state, layerId ?? state.activeLayerId)
    if (!state || !layer) return 'noLayer'
    const refused = readRefusal(state, layer)
    if (refused) return refused
    const renderer = this.app?.renderer
    const surface = this.surfaces.get(layer.id)
    if (!renderer || !surface) return 'readBusy'
    const cells = cellsOver(state)
    const inside = point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height
    if (!cells || !inside) return null

    const across = cells.width / state.width
    const down = cells.height / state.height
    const shrink = { ...NO_MAP, a: across, d: down }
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
    const seed = { x: Math.floor(point.x * across), y: Math.floor(point.y * down) }
    return selectionOfCells(wandMask({ ...cells, pixels }, seed, tolerance, contiguous), state)
  }

  /** The longest side of a thumbnail, in pixels: twice a row's picture, for sharp screens. */
  private static readonly THUMBNAIL = 48

  /** How long a change must have settled before the thumbnails are drawn again. */
  private static readonly SETTLE_MS = 200

  private thumbnailTimer: ReturnType<typeof setTimeout> | null = null

  /** What was last published, by layer: an entry nothing wrote on is handed back as it was. */
  private thumbnails: Readonly<Record<string, LayerThumbnails>> = {}

  /** `writes` when the thumbnails were last drawn: a surface written past it is drawn again. */
  private thumbnailed = 0

  /** A stroke writes on every dab: its thumbnail waits for its end (`endPixels`). */
  protected pixelsWritten(key: string): void {
    super.pixelsWritten(key)
    if (this.gesture.kind !== 'paint') this.scheduleThumbnails()
  }

  protected endPixels(): void {
    super.endPixels()
    this.scheduleThumbnails()
  }

  /** A layer back from an undo shows its row again, its thumbnail drawn if it lost it. */
  protected surfaceReturned(key: string): void {
    super.surfaceReturned(key)
    this.scheduleThumbnails()
  }

  dispose(): void {
    if (this.thumbnailTimer) clearTimeout(this.thumbnailTimer)
    super.dispose()
  }

  /** Once the writes stop: a drag of a layer's grips redraws a caption every frame. */
  private scheduleThumbnails(): void {
    if (!this.options.onThumbnails) return
    if (this.thumbnailTimer) clearTimeout(this.thumbnailTimer)
    this.thumbnailTimer = setTimeout(() => {
      this.thumbnailTimer = null
      this.publishThumbnails()
    }, CanvasPictures.SETTLE_MS)
  }

  /**
   * The layers whose pixels or mask were written since the last time, drawn again; every other
   * entry is the same object as before, so its row in Layers neither renders nor reloads.
   */
  private publishThumbnails(): void {
    const state = this.state
    if (!state || !this.app) return
    const since = this.thumbnailed
    this.thumbnailed = this.writes

    let changed = false
    const next: Record<string, LayerThumbnails> = {}
    for (const layer of allLayers(state.layers)) {
      if (!holdsPixels(layer)) continue
      const held = this.thumbnails[layer.id]
      const pixels = this.thumbnailOf(layer.id, since, held?.pixels)
      const mask = this.thumbnailOf(maskKey(layer.id), since, held?.mask)
      const same = held !== undefined && pixels === held.pixels && mask === held.mask
      next[layer.id] =
        same && held
          ? held
          : {
              ...(pixels === undefined ? {} : { pixels }),
              ...(mask === undefined ? {} : { mask }),
            }
      if (!same) changed = true
    }
    if (!changed && Object.keys(next).length === Object.keys(this.thumbnails).length) return
    this.thumbnails = next
    this.options.onThumbnails?.(next)
  }

  /**
   * A surface's thumbnail: `held` while nothing wrote on it since `since`, else drawn again;
   * undefined for a surface that is not there.
   */
  private thumbnailOf(key: string, since: number, held: string | undefined): string | undefined {
    const surface = this.surfaces.get(key)
    if (!surface) return undefined
    if (held !== undefined && (this.versions.get(key) ?? 0) <= since) return held
    return this.shrunk(surface.texture)
  }

  /** A texture shrunk into a small picture of its own proportions, as a data URL. */
  private shrunk(texture: Texture): string {
    const renderer = this.app?.renderer
    if (!renderer) return ''
    const scale = CanvasPictures.THUMBNAIL / Math.max(texture.width, texture.height)
    const width = Math.max(1, Math.round(texture.width * scale))
    const height = Math.max(1, Math.round(texture.height * scale))
    const small = RenderTexture.create({ width, height, resolution: 1 })
    pour(renderer, texture, small, shrunk => shrunk.scale.set(scale))
    const canvas = renderer.extract.canvas({ target: small, resolution: 1 })
    small.destroy(true)
    return canvas.toDataURL?.() ?? ''
  }
}
