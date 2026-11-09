import {
  Container,
  Graphics,
  Rectangle,
  RenderTexture,
  Sprite,
  type ICanvas,
  type Texture,
} from 'pixi.js'
import { layerById, type CanvasState, type Layer, type Rect, WHITE } from './canvasState'
import { drawSelectionStencil } from './selectionStencil'
import type { CanvasSelection } from './canvasSelection'
import { compose, invert, NO_MAP, type Affine } from './layerSpace'
import { hasStyles } from './layerStyles'
import { maskKey } from './compositor'
import { BLEND_BY_MODE, blobOf, PNG, type PictureEncoding } from './canvasEngineSupport1'
import { pour } from './canvasEngineSupport2'
import type { RgbaImage } from '@shared/domain/png'
import type { LayerSurface, MaskFill } from './canvasEngineSupport1'
import { CanvasBrush } from './CanvasBrush'
import { matrixOf } from './CanvasDocument'

export abstract class CanvasPixels extends CanvasBrush {
  protected abstract surfaceMatrix(layer: Layer, mask: boolean, surface: LayerSurface): Affine

  protected abstract inSurfaceSpace(toSurface: Affine, content: Container): Container

  protected abstract render(): void

  protected abstract documentRect(): Rect | null

  protected abstract refreshStyles(only?: string): void

  /**
   * What `drawMasked` lays its pixels and their stencil in, built at its first use and kept: a
   * styled layer's source is drawn again at every dab of a stroke on it.
   */
  protected cutting: { holder: Container; pixels: Sprite; stencil: Sprite } | null = null

  /**
   * Draws one layer's pixels into the one below it, before `mergeDown` drops it from the stack.
   * The lower layer keeps its own texture — that is what the command records — so this is the
   * only moment the upper one's pixels can be saved.
   *
   * Both surfaces already exist, so nothing is held back: the picture is composed straight away.
   * The upper layer is carried through the document and back into the lower layer's own pixels,
   * which is what makes a merge right when either of them has been moved or turned.
   */
  mergeInto(belowId: string, aboveId: string): void {
    const renderer = this.app?.renderer
    const state = this.state
    const below = this.surfaces.get(belowId)
    const above = this.surfaces.get(aboveId)
    if (!renderer || !state || !below || !above) return

    const aboveLayer = layerById(state, aboveId)
    const belowLayer = layerById(state, belowId)
    if (!aboveLayer || !belowLayer) return

    const toBelow = invert(this.surfaceMatrix(belowLayer, false, below))
    if (!toBelow) return

    // What the eye saw of the upper layer, which is what a merge promises to keep: its mask cut
    // in, its opacity, its blend — and its styles, its look holding them with its fill, drawn in
    // the picture's own space.
    const look = this.lookOf(aboveLayer)
    const cut = !look && aboveLayer.mask?.enabled ? this.maskedPixels(aboveLayer, above) : null
    const carried = new Sprite(look ?? cut ?? above.texture)
    carried.alpha = aboveLayer.opacity * (look ? 1 : aboveLayer.fillOpacity)
    carried.blendMode = BLEND_BY_MODE[aboveLayer.blend]

    const placement = compose(toBelow, look ? NO_MAP : this.surfaceMatrix(aboveLayer, false, above))
    renderer.render({
      container: this.inSurfaceSpace(placement, carried),
      target: below.texture,
      clear: false,
    })
    carried.destroy({ texture: false, textureSource: false })
    cut?.destroy(true)
    this.wrote(belowId)
    this.render()
  }

  /**
   * A styled layer's look, composed now — what a merge, a `.psd` and a save read of it — or null
   * for a layer that draws no style, or whose styles do not compile here.
   */
  protected lookOf(layer: Layer): RenderTexture | null {
    if (!hasStyles(layer)) return null
    this.refreshStyles(layer.id)
    return this.styler?.picture(layer.id) ?? null
  }

  /**
   * A layer's pixels with its mask cut into them, in a texture of their own — what a merge draws,
   * and what applying the mask keeps. Null without a mask to cut by.
   */
  protected maskedPixels(layer: Layer, surface: LayerSurface): RenderTexture | null {
    const mask = this.surfaces.get(maskKey(layer.id))
    const toLayer = invert(this.surfaceMatrix(layer, false, surface))
    if (!this.app || !mask || !toLayer) return null

    const { width, height } = surface.texture
    const cut = RenderTexture.create({ width, height, resolution: 1 })
    // The mask laid where it sits over the layer's own pixels, which may have moved since.
    this.drawMasked(
      cut,
      { texture: surface.texture, at: NO_MAP },
      { texture: mask.texture, at: compose(toLayer, this.surfaceMatrix(layer, true, mask)) },
    )
    return cut
  }

  /**
   * `pixels` drawn into `target`, cleared first, cut by `mask` on its red channel as the tree cuts
   * a layer by its mask — each placed by its map into the target's space.
   */
  protected drawMasked(
    target: RenderTexture,
    pixels: { texture: Texture; at: Affine },
    mask: { texture: Texture; at: Affine } | null,
  ): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    const kept = (this.cutting ??= {
      holder: new Container(),
      pixels: new Sprite(),
      stencil: new Sprite(),
    })
    kept.holder.removeChildren()
    kept.pixels.texture = pixels.texture
    kept.pixels.setFromMatrix(matrixOf(pixels.at))
    if (mask) {
      kept.stencil.texture = mask.texture
      kept.stencil.setFromMatrix(matrixOf(mask.at))
      kept.holder.addChild(kept.stencil)
    }
    kept.pixels.mask = mask ? kept.stencil : null
    kept.holder.addChild(kept.pixels)
    renderer.render({ container: kept.holder, target, clear: true })
  }

  /** A picture held for a layer that never arrived, or that is being replaced by a newer one. */
  protected dropPending(layerId: string): void {
    const held = this.pendingPictures.get(layerId)
    if (!held) return
    this.pendingPictures.delete(layerId)
    held.destroy(true)
  }

  /** Pours the picture held for a surface into it, once it exists. */
  protected drainPendingPicture(key: string, surface: LayerSurface): void {
    if (this.pourPending(key, surface)) this.render()
  }

  /** The picture held for `key` poured into `surface` and let go: whether one was held. */
  protected pourPending(key: string, surface: LayerSurface): boolean {
    const renderer = this.app?.renderer
    const picture = this.pendingPictures.get(key)
    if (!renderer || !picture) return false

    this.pendingPictures.delete(key)
    pour(renderer, picture, surface.texture)
    picture.destroy(true)
    this.wrote(key)
    return true
  }

  protected paintMask(layerId: string, mask: LayerSurface, selection: CanvasSelection): void {
    const renderer = this.app?.renderer
    const layer = this.state && layerById(this.state, layerId)
    if (!renderer || !selection || !layer || !this.state) return

    // The outline is where the marquee was drawn, in the document; the mask's pixels are its own.
    // Without the way back, a mask made from a selection on a moved layer hides the wrong region.
    const toSurface = invert(this.surfaceMatrix(layer, true, mask))
    if (!toSurface) return

    const sheet = new Graphics()
    // Black over the whole document, then the region in white: the mask reads its red channel,
    // so black hides and white reveals, exactly as painting into it by hand does.
    sheet.rect(0, 0, this.state.width, this.state.height)
    sheet.fill({ color: 0x000000 })
    drawSelectionStencil(sheet, selection, WHITE)

    renderer.render({
      container: this.inSurfaceSpace(toSurface, sheet),
      target: mask.texture,
      clear: true,
    })
    sheet.destroy()
    this.wrote(maskKey(layerId))
    this.render()
  }

  /**
   * A mask that has just come into existence takes the fill it was asked for. A region is kept as
   * the outline rather than as "the current selection": what a click meant must not change
   * because the pointer moved between the command and the frame that built the surface.
   */
  protected drainPendingMask(layerId: string, mask: LayerSurface): void {
    const fill = this.pendingMaskFills.get(layerId)
    if (!fill) return

    this.pendingMaskFills.delete(layerId)
    this.paintMaskFill(layerId, mask, fill)
  }

  /** A mask filled whole — white shows the layer, black hides it — or with a region. */
  protected paintMaskFill(layerId: string, mask: LayerSurface, fill: MaskFill): void {
    if (fill !== 'reveal' && fill !== 'hide') return this.paintMask(layerId, mask, fill)
    this.fill(mask, fill === 'reveal' ? WHITE : 0x000000)
    this.wrote(maskKey(layerId))
    this.render()
  }

  /**
   * A surface filled edge to edge in its own space, whatever its layer's transform — never cut to
   * the selection: a mask born white inside a marquee and transparent outside would hide its layer
   * everywhere else the moment it appeared. The bucket is `fillLayer`.
   */
  protected fill(surface: LayerSurface, color: number): void {
    const renderer = this.app?.renderer
    if (!renderer) return

    const sheet = new Graphics()
    sheet.rect(0, 0, surface.texture.width, surface.texture.height)
    sheet.fill({ color })
    renderer.render({ container: sheet, target: surface.texture, clear: false })
    sheet.destroy()
  }

  /**
   * The whole document as one picture — the flatten `mergedimage.png` holds, and what every
   * other application draws of a `.ora`.
   *
   * Extracted rather than composited by hand: the world IS the composited tree, and the GPU has
   * it. Through a canvas and a blob rather than a data URL, so the bytes are never a string.
   * Keyed and extracted in one turn: a stroke landing while the bytes are encoded leaves them
   * older than their key, and the next save makes them again.
   */
  async flatten(encoding: PictureEncoding = PNG): Promise<Uint8Array<ArrayBuffer> | null> {
    const frame = this.documentRect()
    const state = this.state
    if (!frame || !state) return null

    // Kept for a PNG alone — what ⌘S and Export PNG both make, byte for byte, whatever quality an
    // export passes, which a PNG does not read: a JPEG between two saves would push it out.
    const kept = encoding.type === PNG.type
    const taken = this.asDocument(() => {
      const key = kept ? this.flattenKey(state) : null
      if (key !== null && this.flattened?.key === key) return this.flattened
      const canvas = this.extracted(this.world, encoding, rectangleOf(frame))
      return canvas && { key, canvas }
    })
    if (!taken || 'data' in taken) return taken?.data ?? null
    const data = await this.encode(taken.canvas, encoding)
    if (taken.key !== null) this.flattened = { key: taken.key, data }
    return data
  }

  /** The PNG `flatten` made last, and what it was made of (`flattenKey`). */
  private flattened: { key: string; data: Uint8Array<ArrayBuffer> } | null = null

  /**
   * What a flatten is made of: the stack as it draws, every pixel written since, and the size. A
   * name, a lock, a fold or a guide draws nothing: ⌘S after changing only those hands back the
   * bytes it made last time rather than encoding the whole picture again.
   */
  private flattenKey(state: CanvasState): string {
    const drawn = JSON.stringify(state.layers, (key, value: unknown) =>
      UNDRAWN.has(key) ? undefined : value,
    )
    return `${this.writes}|${state.width}x${state.height}|${drawn}`
  }

  /** The picture as its tab shows it, as straight pixels: what a `.psd` lays under its layers. */
  flattenedPixels(): RgbaImage | null {
    const frame = this.documentRect()
    const renderer = this.app?.renderer
    if (!frame || !renderer) return null
    const read = this.asDocument(() =>
      renderer.extract.pixels({ target: this.world, frame: rectangleOf(frame), resolution: 1 }),
    )
    return { width: read.width, height: read.height, pixels: read.pixels }
  }

  /** A surface's pixels as the bytes of a PNG — what a `.ora` keeps of each. */
  protected async encodedOf(texture: Texture): Promise<Uint8Array<ArrayBuffer> | null> {
    const canvas = this.extracted(texture, PNG)
    return canvas && (await this.encode(canvas, PNG))
  }

  /**
   * A target drawn into a canvas the browser encodes, never through a PNG first. `null` for an
   * engine that is not up yet, which every caller already treats as "not ready".
   *
   * `resolution: 1` and never the renderer's, which is the display scale: the same document
   * would otherwise be extracted at 1024² from one screen and 2048² from another.
   */
  private extracted(
    target: Container | Texture,
    encoding: PictureEncoding,
    frame?: Rectangle,
  ): ICanvas | null {
    const renderer = this.app?.renderer
    if (!renderer) return null

    const canvas = renderer.extract.canvas({ target, ...(frame ? { frame } : {}), resolution: 1 })
    // A JPEG holds no transparency: what had none lands on white, as every editor exports it.
    if (encoding.type === 'image/jpeg') {
      const context = canvas.getContext('2d')
      if (context) {
        context.globalCompositeOperation = 'destination-over'
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
    }
    return canvas
  }

  private async encode(
    canvas: ICanvas,
    encoding: PictureEncoding,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const blob = await blobOf(canvas, encoding)
    /**
     * THROWS rather than answering nothing, and the difference is a document.
     *
     * `extract.base64` rejected here, so a surface that would not encode failed the whole ⌘S and
     * left the tab dirty. Answering `null` instead, the save wrote the container WITHOUT that
     * surface — the container is replaced whole — and then marked the document clean. A layer
     * gone, silently, on a save that looked like it worked.
     */
    if (!blob) throw new Error(`The picture could not be encoded as ${encoding.type}`)
    return new Uint8Array(await blob.arrayBuffer())
  }
}

/** What a layer holds that changes nothing drawn: how it is called, locked, folded in Layers. */
const UNDRAWN = new Set(['name', 'locked', 'collapsed'])

const rectangleOf = ({ x, y, width, height }: Rect): Rectangle => new Rectangle(x, y, width, height)
