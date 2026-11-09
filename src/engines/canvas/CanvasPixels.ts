import {
  Container,
  type Filter,
  Graphics,
  Rectangle,
  RenderTexture,
  Sprite,
  type ICanvas,
  type Renderer,
  Texture,
} from 'pixi.js'
import { layerById, type CanvasState, type Layer, type Rect, WHITE } from './canvasState'
import { drawSelectionStencil } from './selectionStencil'
import { isSoftSelection, type CanvasSelection } from './canvasSelection'
import { dropSelectionSprite, selectionSprite } from './selectionMask'
import { compose, invert, NO_MAP, type Affine } from './layerSpace'
import { hasStyles } from './layerStyles'
import { clipBases, maskKey } from './compositor'
import { BLEND_BY_MODE, blobOf, PNG, type PictureEncoding } from './canvasEngineSupport1'
import { copyOf, pour } from './canvasEngineSupport2'
import { textureLike } from './surfaceFormat'
import type { PaintRefusal } from './paintRule'
import type { FloatFile, FloatFormat, FloatImage } from '@shared/domain/floatPicture'
import type { RgbaImage } from '@shared/domain/png'
import type { LayerSurface, MaskFill } from './canvasEngineSupport1'
import { CanvasBrush } from './CanvasBrush'
import { matrixOf } from './CanvasDocument'
import { encodeOffThread } from './floatWorker'

/** A layer's pixels as they show, and what lets go of what was made for them (`shownPixels`). */
type ShownPixels = { texture: Texture; free: () => void }

/** What layers clipped on a merge's lower one are cut to, and what each is drawn alone in. */
type Clip = { stencil: RenderTexture; alone: RenderTexture }

/** What a merge draws with, read once (`mergePlan`). */
type MergePlan = {
  renderer: Renderer
  below: LayerSurface
  belowLayer: Layer
  toBelow: Affine
  /** Each upper layer, its surface, and whether it is clipped on the lower one (`clipBases`). */
  above: { layer: Layer; surface: LayerSurface; clippedOnBelow: boolean }[]
}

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
   * What a merge of `aboveIds` into `belowId` draws with, read once: the renderer, the lower
   * surface and the map back into its pixels, each upper layer and its surface — or why the
   * engine cannot: a surface not up (`readBusy`), the lower layer crushed onto a line. The rules
   * of the edit are the stack's (`mergeRule`); this is the engine's own readiness.
   */
  private mergePlan(belowId: string, aboveIds: readonly string[]): MergePlan | PaintRefusal {
    const renderer = this.app?.renderer
    const state = this.state
    const below = this.surfaces.get(belowId)
    const belowLayer = state && layerById(state, belowId)
    if (!renderer || !state || !below || !belowLayer) return 'readBusy'
    const toBelow = invert(this.surfaceMatrix(belowLayer, false, below))
    if (!toBelow) return 'paintCrushed'
    const bases = clipBases(state.layers)
    const above: MergePlan['above'] = []
    for (const id of aboveIds) {
      const layer = layerById(state, id)
      const surface = this.surfaces.get(id)
      if (!layer || !surface) return 'readBusy'
      above.push({ layer, surface, clippedOnBelow: bases.get(id) === belowId })
    }
    return { renderer, below, belowLayer, toBelow, above }
  }

  /** Why the engine cannot draw `aboveIds` into `belowId` now (`mergePlan`), or null. */
  mergeReady(belowId: string, aboveIds: readonly string[]): PaintRefusal | null {
    const plan = this.mergePlan(belowId, aboveIds)
    return typeof plan === 'string' ? plan : null
  }

  /**
   * Draws layers' pixels into the one below them, bottom up, before `mergeDown` or `mergeLayers`
   * drops them from the stack. The lower layer keeps its own texture — that is what the command
   * records — so this is the only moment the upper ones' pixels can be saved.
   *
   * Every surface already exists, so nothing is held back: the picture is composed straight away.
   * Each upper layer is carried through the document and back into the lower layer's own pixels,
   * which is what makes a merge right when any of them has been moved or turned; one clipped on
   * the lower layer is cut to it as the stage cuts it. Refused as `mergePlan` says, nothing
   * written.
   */
  mergeInto(belowId: string, aboveIds: readonly string[]): PaintRefusal | null {
    const plan = this.mergePlan(belowId, aboveIds)
    if (typeof plan === 'string') return plan
    const { renderer, below, belowLayer, toBelow, above } = plan

    const clip = above.some(one => one.clippedOnBelow)
      ? this.clipOf(renderer, belowLayer, below)
      : null
    this.bakeLook(renderer, belowLayer, below)
    for (const { layer, surface, clippedOnBelow } of above) {
      // What the eye saw of it, which is what a merge promises to keep: its mask cut in, its
      // adjustments, its opacity, its blend — the adjustments in its pixels before it is laid, so
      // the blend reads it graded — and its styles: its look holds them all with its fill, drawn
      // in the picture's own space. One at a time: ten graded layers of 4096² held at once are
      // 640 MiB of the card.
      const look = this.lookOf(layer)
      const shown = look ? null : this.shownPixels(layer, surface)
      const carried = new Sprite(look ?? shown?.texture)
      carried.alpha = layer.opacity * (look ? 1 : layer.fillOpacity)
      const at = look ? NO_MAP : this.surfaceMatrix(layer, false, surface)
      const placement = compose(toBelow, at)
      if (clip && clippedOnBelow) this.layClipped(renderer, placement, carried, clip, layer, below)
      else {
        carried.blendMode = BLEND_BY_MODE[layer.blend]
        renderer.render({
          container: this.inSurfaceSpace(placement, carried),
          target: below.texture,
          clear: false,
        })
      }
      carried.destroy({ texture: false, textureSource: false })
      shown?.free()
    }
    clip?.stencil.destroy(true)
    clip?.alone.destroy(true)
    this.wrote(belowId)
    return null
  }

  /**
   * The lower layer's own look drawn into its pixels — its mask cut in, its adjustments graded,
   * its opacity and fill in their alpha, its styles drawn round them —, so that kept at full
   * opacity, unmasked and unstyled (`keptByMerge`) it looks as it did, and nothing laid over it is
   * cut or faded by it. Nothing is drawn when it already looks as its pixels do. A styled one's
   * look is in the picture's space, which its pixels map one to one (`mergeRule`): laid in their
   * place as it is.
   */
  private bakeLook(renderer: Renderer, layer: Layer, surface: LayerSurface): void {
    const look = this.lookOf(layer)
    if (look) {
      pour(renderer, look, surface.texture, carried => {
        carried.alpha = layer.opacity
      })
      this.wrote(layer.id)
      return
    }
    const fade = layer.opacity * layer.fillOpacity
    const shown = this.shownPixels(layer, surface)
    if (shown.texture === surface.texture && fade === 1) return
    // A texture is never read while it is written: its own pixels are copied first.
    const source = shown.texture === surface.texture ? copyOf(renderer, surface.texture) : null
    pour(renderer, source ?? shown.texture, surface.texture, carried => {
      carried.alpha = fade
    })
    source?.destroy(true)
    shown.free()
    this.wrote(layer.id)
  }

  /**
   * What the layers clipped on the lower one are cut to, as the stage's stencil cuts them: the
   * lower layer's own pixels — before its mask and its adjustments, which the stencil does not
   * read — faded by its opacity and fill, as the stencil is (`refreshClips`); taken before its
   * look goes into them. With the one texture each clipped layer is drawn alone in.
   */
  private clipOf(renderer: Renderer, layer: Layer, surface: LayerSurface): Clip {
    const stencil = copyOf(renderer, surface.texture, carried => {
      carried.alpha = layer.opacity * layer.fillOpacity
    })
    return { stencil, alone: textureLike(surface.texture) }
  }

  /**
   * An upper layer clipped on the lower one, laid as the stage shows it: drawn alone where it is
   * placed, cut on the alpha of `clip`'s stencil as the stage's stencil cuts it — the same mask —,
   * then laid in its blend.
   */
  private layClipped(
    renderer: Renderer,
    placement: Affine,
    carried: Sprite,
    clip: Clip,
    layer: Layer,
    below: LayerSurface,
  ): void {
    const stencil = new Sprite(clip.stencil)
    const cut = new Container()
    cut.setMask({ mask: stencil, channel: 'alpha' })
    // The paint space is shared: taken back before what holds it goes.
    const placed = this.inSurfaceSpace(placement, carried)
    cut.addChild(stencil, placed)
    const holder = new Container()
    holder.addChild(cut)
    renderer.render({ container: holder, target: clip.alone, clear: true })
    cut.removeChild(placed)
    // Cleared first: `destroy` drops the effect without handing it back to Pixi's pool.
    cut.mask = null
    holder.destroy({ children: true, texture: false, textureSource: false })
    const clipped = new Sprite(clip.alone)
    clipped.blendMode = BLEND_BY_MODE[layer.blend]
    const laying = new Container()
    laying.addChild(clipped)
    renderer.render({ container: laying, target: below.texture, clear: false })
    laying.destroy({ children: true, texture: false, textureSource: false })
  }

  /**
   * A layer's pixels as they show before they are placed: its mask cut in, then its adjustments
   * graded in — what a merge lays, and what a `.psd` and the wand read. `free` lets go of what
   * was made for it, never of the layer's own texture.
   */
  protected shownPixels(layer: Layer, surface: LayerSurface): ShownPixels {
    const cut = layer.mask?.enabled ? this.maskedPixels(layer, surface) : null
    const graded = this.gradedPixels(layer, cut ?? surface.texture)
    // Graded, what was cut is read already: let go at once rather than held beside it.
    if (graded) cut?.destroy(true)
    const made = graded ?? cut
    return { texture: made ?? surface.texture, free: () => made?.destroy(true) }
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

    const cut = textureLike(surface.texture)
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
   * a layer by its mask — each placed by its map into the target's space — and graded through
   * `passes`, a layer's adjustments: each reads a pixel alone and keeps its alpha, so before or
   * after the cut comes to the same.
   */
  protected drawMasked(
    target: RenderTexture,
    pixels: { texture: Texture; at: Affine },
    mask: { texture: Texture; at: Affine } | null,
    passes: readonly Filter[] = [],
  ): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    const kept = (this.cutting ??= {
      holder: new Container(),
      pixels: new Sprite(),
      stencil: new Sprite(),
    })
    kept.pixels.texture = pixels.texture
    kept.pixels.setFromMatrix(matrixOf(pixels.at))
    if (mask) {
      kept.stencil.texture = mask.texture
      kept.stencil.setFromMatrix(matrixOf(mask.at))
      kept.holder.addChild(kept.stencil)
    }
    kept.pixels.mask = mask ? kept.stencil : null
    kept.pixels.filters = [...passes]
    kept.holder.addChild(kept.pixels)
    renderer.render({ container: kept.holder, target, clear: true })
    // Let go of what was drawn: a pass is its layer's, and a surface or a mask may be destroyed
    // before the next draw — held here, it would still be bound.
    kept.holder.removeChildren()
    kept.pixels.filters = []
    kept.pixels.mask = null
    kept.pixels.texture = Texture.EMPTY
    kept.stencil.texture = Texture.EMPTY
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
    // so black hides and white reveals, exactly as painting into it by hand does. A soft
    // selection is laid as its cells, white as far as each is taken: its edge hides by degrees.
    sheet.rect(0, 0, this.state.width, this.state.height)
    sheet.fill({ color: 0x000000 })
    const soft = isSoftSelection(selection) ? selectionSprite(selection) : null
    if (!soft) drawSelectionStencil(sheet, selection, WHITE)
    const laid = new Container()
    laid.addChild(sheet, ...(soft ? [soft] : []))

    renderer.render({
      container: this.inSurfaceSpace(toSurface, laid),
      target: mask.texture,
      clear: true,
    })
    if (soft) dropSelectionSprite(soft)
    laid.destroy()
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

  /**
   * A rectangle of the picture as its tab shows it — a slice of a sprite sheet — as the bytes of a
   * PNG of that size, extracted as `flatten` extracts the whole: no PNG of the whole decoded.
   */
  async flattenRegion(rect: Rect): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!this.state || rect.width < 1 || rect.height < 1) return null
    const canvas = this.asDocument(() => this.extracted(this.world, PNG, rectangleOf(rect)))
    return canvas && (await this.encode(canvas, PNG))
  }

  /**
   * A float picture's light whole, as its tab draws it: the world drawn in its floats and read
   * back straight (`readLight`), past 1 kept, never through the view's exposure and tone map —
   * reduced on the GPU on the way to `width` at most: what a sky hanging the unsaved picture shows
   * (`livePublisher`), as wide as its widest dome. Kept while nothing drawn changes, and the very
   * object handed back then: a step that draws nothing — a name, a lock, a guide — reads nothing,
   * and tells the sky nothing moved. Null for a picture of bytes, and for one the page holds in
   * bytes.
   */
  lightPicture(width = Number.POSITIVE_INFINITY): FloatImage | null {
    const state = this.state
    const frame = this.documentRect()
    if (!state || !frame) return null
    const resolution = Math.min(1, width / frame.width)
    const key = `${resolution}|${this.flattenKey(state)}`
    if (this.lit?.key === key) return this.lit.light
    const light = this.lightRead(resolution)
    this.lit = light && { key, light }
    return light
  }

  /** The light `lightPicture` handed out last, and what it was made of. */
  private lit: { key: string; light: FloatImage } | null = null

  /** The world's light read back now, at `resolution` pixels a pixel (`lightPicture`). */
  private lightRead(resolution: number): FloatImage | null {
    const frame = this.documentRect()
    const renderer = this.app?.renderer
    if (!frame || !renderer || !this.linear) return null
    return this.asDocument(() =>
      this.readLight(renderer, { target: this.world, frame: rectangleOf(frame), resolution }),
    )
  }

  /**
   * A float picture whole, as its file (`encodeFloatPicture`): its light read whole, then written
   * off the page's thread (`encodeOffThread`) as its depth and the layout of the `.exr` it was read
   * from say — and whether some of it was less than opaque, which a save says. Kept as the PNG is,
   * while nothing drawn changes. Refused when the page holds it in bytes: its light is cut at 1
   * there, and would be lost in its file.
   */
  async flattenFloat(format: FloatFormat): Promise<FloatFile | null> {
    const state = this.state
    if (!state) return null
    if (!this.floatsHeld)
      throw new Error(
        'This browser cannot draw float pictures (WebGL 2 with EXT_color_buffer_float): the picture is shown cut at 1, and saving it would lose its light past 1',
      )
    const key = `${format}|${this.flattenKey(state)}`
    if (this.flattenedFloat?.key === key) return this.flattenedFloat.file
    // Read afresh: its pixels are handed to the worker.
    const light = this.lightRead(1)
    if (!light) return null
    const { depth = 'float', exr } = state
    const file = await encodeOffThread(format, { ...light, depth, exr })
    this.flattenedFloat = { key, file }
    return file
  }

  /** The PNG `flatten` made last, and what it was made of (`flattenKey`). */
  private flattened: { key: string; data: Uint8Array<ArrayBuffer> } | null = null

  /** The float picture's file `flattenFloat` made last, and what it was made of. */
  private flattenedFloat: { key: string; file: FloatFile } | null = null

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
    return this.asDocument(() =>
      this.readStraight(renderer, { target: this.world, frame: rectangleOf(frame), resolution: 1 }),
    )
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

    const canvas = this.canvasStraight(renderer, {
      target,
      ...(frame ? { frame } : {}),
      resolution: 1,
    })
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

/**
 * What a layer holds that changes nothing drawn: how it is called, locked, folded in Layers — a
 * group, or the adjustments under a layer.
 */
const UNDRAWN = new Set(['name', 'locked', 'collapsed', 'adjustmentsFolded'])

const rectangleOf = ({ x, y, width, height }: Rect): Rectangle => new Rectangle(x, y, width, height)
