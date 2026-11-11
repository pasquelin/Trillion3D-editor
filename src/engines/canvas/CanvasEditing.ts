import type { FloatImage } from '@shared/domain/floatPicture'
import { isPng, type RgbaImage } from '@shared/domain/png'
import { type RenderTexture } from 'pixi.js'
import { allLayers, isRedrawn, layerById, type PixelLayer, type ShapeKind } from './canvasState'
import { type CanvasSelection, type SelectionShape } from './canvasSelection'
import { type SelectionMode } from './selectionOps'
import type { WandOptions } from './wand'
import type { GradientStyle } from './gradient'
import { isMaskKey, maskKey, maskWearer } from './compositor'
import type {
  AwaitingPixels,
  LayerSurface,
  PaintSurface,
  LayerPixels,
} from './canvasEngineSupport1'
import { copyOf } from './canvasEngineSupport2'
import { CanvasPixels } from './CanvasPixels'
import { decodeOffThread } from './floatWorker'
import { textureOfPixels } from './surfaceFormat'

/**
 * A surface as a save took it (`pixelSnapshots`): the bytes it already has, or a copy of its
 * pixels to encode, with the version they are of.
 */
type Snapshot = Omit<LayerPixels, 'data'> & { key: string; version: number } & (
    { data: Uint8Array<ArrayBuffer>; copy?: undefined } | { data: null; copy: RenderTexture }
  )

/** A decoded picture let go unused. */
const close = (bitmap: ImageBitmap): void => bitmap.close()

export abstract class CanvasEditing extends CanvasPixels {
  protected abstract render(): void

  /**
   * Each surface's PNG as last written or read — at a save, or the PNG a saved layer was loaded
   * from — and the version of the pixels it holds (`versions`). Encoding a 2048² layer costs about
   * a second, and ⌘S after one stroke paid it for every layer and mask of the picture. Let go as
   * soon as the surface is written: they would only be encoded again.
   */
  private readonly encoded = new Map<string, { version: number; data: Uint8Array<ArrayBuffer> }>()

  /**
   * Every surface's pixels, for saving the document, as they stand at the call: taken in its one
   * turn, with the stack and the flatten a save takes beside them, so a stroke landing while the
   * bytes are made is in none of them. Those painted on since they were last read or saved are
   * copied on the card then — a blit each, held only until its turn to be encoded, one at a time —
   * the others are the bytes they already have. The textures rather than the sprites: a surface is
   * document-sized and the transform lives in the state, so extracting a placed sprite would bake
   * in a move `place` applies again on the way back. A caption's and a shape's are left out — they
   * are drawn again from the state, and a reading drops them (`drawnPixels`) — but not their
   * masks, which are painted.
   *
   * Keyed by layer rather than by file name — what these are called on disk is the document
   * layer's business, not the engine's.
   */
  pixelSnapshots(): Promise<LayerPixels[]> {
    const renderer = this.app?.renderer
    if (!renderer || !this.state) return Promise.resolve([])

    const taken: Snapshot[] = []
    for (const layer of allLayers(this.state.layers)) {
      for (const mask of [false, true]) {
        if (!mask && isRedrawn(layer)) continue
        const key = mask ? maskKey(layer.id) : layer.id
        const surface = this.surfaces.get(key)
        if (!surface) continue
        const version = this.versions.get(key) ?? 0
        const held = this.encoded.get(key)
        const one = { layerId: layer.id, mask, key, version }
        taken.push(
          held?.version === version
            ? { ...one, data: held.data }
            : { ...one, data: null, copy: copyOf(renderer, surface.texture) },
        )
      }
    }
    const kept = new Set(taken.map(one => one.key))
    for (const key of this.encoded.keys()) if (!kept.has(key)) this.encoded.delete(key)
    return this.encodedSnapshots(taken)
  }

  /** The copies taken encoded in turn, each let go once read — the rest at once, on a failure. */
  private async encodedSnapshots(taken: readonly Snapshot[]): Promise<LayerPixels[]> {
    const pixels: LayerPixels[] = []
    let at = 0
    try {
      for (; at < taken.length; at += 1) {
        const one = taken[at]
        if (!one) continue
        const data = one.copy ? await this.encodedOf(one.copy) : one.data
        // A surface the engine HAS and cannot hand over is a loss, not an absence — the engine
        // going down mid-loop is the ordinary way here. Skipping it wrote the container without
        // that layer and called the save a success.
        if (!data) throw new Error(`The pixels of layer ${one.layerId} could not be read`)
        one.copy?.destroy(true)
        // Kept only while they are the surface's: bytes a stroke overtook would only be made again.
        const { key, version } = one
        if ((this.versions.get(key) ?? 0) === version) this.encoded.set(key, { version, data })
        pixels.push({ layerId: one.layerId, mask: one.mask, data })
      }
      return pixels
    } finally {
      for (const { copy } of taken.slice(at)) copy?.destroy(true)
    }
  }

  /**
   * Draws saved pixels back into a layer's surface, decoded by the page and laid at its corner
   * (`loadPixelsInto`), or, a float picture's, poured texel for texel (`loadFloatInto`).
   */
  async restoreSnapshot(pixels: LayerPixels): Promise<void> {
    const key = pixels.mask ? maskKey(pixels.layerId) : pixels.layerId
    const surface = this.surfaces.get(key)

    // Held rather than dropped when the surface is not there yet: a draw returns in silence on a
    // missing one (`drawTexture`), and a document would reopen with its stack and none of its
    // pixels. The claim below is then made by the drain, which runs before the surface can reload
    // `source`.
    if (!surface) {
      this.incomingBytes.set(key, { bytes: pixels.data, loading: false })
      return
    }
    // Marked before the await, so a reload of `source` in flight cannot slip in front of it.
    surface.fromDocument = true
    try {
      await this.loadPixelsInto(key, pixels.data)
    } catch (error) {
      // Given back, and the asset drawn in its place — see `fallBackToSource`.
      this.fallBackToSource(key, surface)
      throw error
    }
  }

  protected pixelsWritten(key: string): void {
    this.encoded.delete(key)
    super.pixelsWritten(key)
  }

  /**
   * Saved pixels into a surface, decoded by the page as a layer's `source` is (`drawBitmap`): no
   * loader's cache, keyed on a URL, holds them — nor any URL made for them. Throws when they will
   * not decode; dropped when the surface is no longer theirs once decoded (`afterDecode`).
   *
   * Cleared, unlike a placed picture: the surface was born filled — white, for the base layer —
   * and compositing over that would bring a hole the user erased back as white rather than as
   * the transparency the file holds.
   */
  protected async loadPixelsInto(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    this.incomingBytes.set(key, { bytes, loading: true })
    try {
      // A float picture's pixels are its file's light (`CanvasState.depth`).
      if (this.state?.depth) return await this.loadFloatInto(key, bytes)
      const decoding = createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const bitmap = await this.afterDecode(key, decoding, close)
      if (!bitmap) return
      // Laid pixel for pixel, a PNG IS the surface until it is painted on: a save keeps it. Only a
      // PNG: a photo's JPEG bytes kept here went into the `.ora` as `data/….png`, which Krita and
      // GIMP cannot read.
      const version = this.drawBitmap(key, bitmap, { clear: true })
      if (version !== null && isPng(bytes)) this.encoded.set(key, { version, data: bytes })
    } finally {
      // Not other bytes, handed in since: those are still to come.
      if (this.incomingBytes.get(key)?.bytes === bytes) {
        this.incomingBytes.delete(key)
        if (this.drainAwaited()) this.render()
      }
    }
  }

  /**
   * `run` done on surface `key`'s pixels: at once when they are in — the surface built, none of its
   * saved pixels on their way —, else once they are, after what was asked of them before
   * (`drainAwaited`): done before they land, it was covered by them. `owner`, the history entry
   * asking, is handed to `run` — null once that entry has left the history (`releaseSteps`). What
   * waits, returned: null when done at once.
   */
  protected afterPixels(
    key: string,
    run: (owner: string | null) => void,
    owner: string | null = null,
  ): AwaitingPixels | null {
    const waiting = this.awaitingPixels.get(key)
    if (!waiting && this.pixelsIn(key)) {
      run(owner)
      return null
    }
    const asked = { run, owner }
    if (waiting) waiting.push(asked)
    else this.awaitingPixels.set(key, [asked])
    return asked
  }

  /** Last, the stage whole: what waited for a surface born in it (`afterPixels`). */
  protected reconcile(): void {
    super.reconcile()
    this.drainAwaited()
  }

  /**
   * What waited for the pixels of each surface they are in now, done in the order asked — where
   * pixels land: their saved ones decoded, the stage reconciled. What waited for a surface whose
   * layer, or mask, has left the stack goes with it: one born again under its key — the mask given
   * back, another given — is not the one it was asked of. Whether anything was done.
   */
  protected drainAwaited(): boolean {
    let ran = false
    for (const [key, waiting] of this.awaitingPixels) {
      const gone = !this.inStack(key)
      if (!gone && !this.pixelsIn(key)) continue
      this.awaitingPixels.delete(key)
      if (gone) continue
      for (const { run, owner } of waiting) run(owner)
      ran = true
    }
    return ran
  }

  /** Whether the stack holds surface `key`'s layer — and, for a mask's, the mask. */
  private inStack(key: string): boolean {
    const layer = this.state && layerById(this.state, isMaskKey(key) ? maskWearer(key) : key)
    return isMaskKey(key) ? Boolean(layer?.mask) : Boolean(layer)
  }

  /** Whether surface `key`'s pixels are in: the surface built, none of its saved ones on their way. */
  private pixelsIn(key: string): boolean {
    return this.surfaces.has(key) && !this.incomingBytes.has(key)
  }

  /**
   * A float picture's file — a `.hdr`, a `.exr` — decoded off the page's thread (`decodeOffThread`,
   * a copy of its bytes handed over: the picture keeps its own), then poured into its surface texel
   * for texel: never through a picture the browser decodes, which would cut it to bytes. In floats
   * where the page holds them, full ones premultiplied as the file holds them — the GPU writes them
   * into a half float surface itself, exactly for what a half holds —; else in the bytes the page
   * holds it in, in sRGB (`bytesOfLight`), straight, as the screen and the eyedropper then read them.
   * Dropped when the surface is no longer theirs once decoded (`afterDecode`).
   */
  private async loadFloatInto(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const { linear } = this
    const decoding: Promise<FloatImage | RgbaImage> = linear
      ? decodeOffThread(bytes.slice(), 'floats')
      : decodeOffThread(bytes.slice(), 'bytes')
    const image = await this.afterDecode(key, decoding)
    if (!image) return
    const texture = textureOfPixels(
      image.pixels,
      image,
      linear ? 'rgba32float' : 'rgba8unorm',
      linear ? 'premultiplied-alpha' : 'premultiply-alpha-on-upload',
    )
    this.drawTexture(key, texture, { clear: true })
  }

  /**
   * `decoding` awaited for the surface `key`: what it decoded, or null — handed to `drop`, when it
   * holds something to let go — when, meanwhile, the engine was mounted again or the surface
   * rebuilt: what stands now has been asked afresh, and drawn there the picture would land on
   * another surface, or one let go.
   */
  private async afterDecode<T>(
    key: string,
    decoding: Promise<T>,
    drop?: (decoded: T) => void,
  ): Promise<T | null> {
    const mounting = this.mounting
    const surface = this.surfaces.get(key)
    const decoded = await decoding
    if (mounting === this.mounting && this.surfaces.get(key) === surface) return decoded
    drop?.(decoded)
    return null
  }

  /**
   * Pours the saved pixels held for a surface into it, once it exists: held until they land
   * (`loadPixelsInto`), marked on their way.
   */
  protected drainPendingSnapshot(key: string, surface: LayerSurface): void {
    const incoming = this.incomingBytes.get(key)
    if (!incoming || incoming.loading) return
    // Claimed BEFORE the load, because the guard in `syncLayer` reads it on the very next line:
    // set on success it would always be too late, and the asset would be drawn over these pixels
    // every time. Given back below if the load turns out not to arrive.
    surface.fromDocument = true
    // Nothing is rethrown: this runs inside `reconcile`, which has nowhere to report to.
    void this.loadPixelsInto(key, incoming.bytes).catch(() => this.fallBackToSource(key, surface))
  }

  /**
   * Draws the asset a layer names, after its own saved pixels failed to.
   *
   * A surface inside the container can be truncated or corrupt, and before the claim existed
   * the layer was drawn from its `source` regardless — so a bad one cost nothing visible.
   * The claim would now leave that layer empty and silent, and the next ⌘S would write the empty
   * layer over the asset. The claim is given back and the asset drawn, which is what it did.
   */
  protected fallBackToSource(key: string, surface: LayerSurface): void {
    surface.fromDocument = false

    const layer = this.state && layerById(this.state, key)
    if (!layer || layer.kind !== 'pixel' || layer.source === undefined) return
    void this.loadSource(key, layer.source, layer.fit)
  }

  /**
   * Draws the picture `source` names into the layer `layerId`, laid as `fit` says — decoded by the
   * page (`decode`), never past the largest side a picture has — and claims the surface once drawn
   * (`fromDocument`): it holds the layer's pixels from then on, and a ⌘Z that brings the layer back
   * never draws the picture over what was painted on it. Told, never thrown: the stack draws
   * without it. Dropped when the surface is no longer its own once decoded (`afterDecode`), or
   * when the document's own pixels claimed it meanwhile (`restoreSnapshot`): drawn after them, the
   * picture lay over a saved layer.
   */
  protected async loadSource(
    layerId: string,
    source: string,
    fit: PixelLayer['fit'],
  ): Promise<void> {
    const surface = this.surfaces.get(layerId)
    if (!surface) return
    try {
      const bitmap = await this.afterDecode(layerId, this.options.decode(source), close)
      if (!bitmap) return
      if (surface.fromDocument) return bitmap.close()
      this.drawBitmap(layerId, bitmap, { fit })
      surface.fromDocument = true
    } catch (error) {
      this.options.onProblem(source, error)
    }
  }

  /** Rectangle, ellipse or lasso: three gestures behind one tool, as the bar offers them. */
  setSelectionShape(shape: SelectionShape): void {
    this.selectionShape = shape
  }

  /** Replace, add, subtract or intersect — what a drag does when no key is held at its press. */
  setSelectionMode(mode: SelectionMode): void {
    this.selectionMode = mode
  }

  /** How far a colour may stray from the one clicked, and whether it must touch it. */
  setWand(options: WandOptions): void {
    this.wand = options
    // Whether the armed layer refuses depends on reading it alone: asked again.
    this.refusal = null
  }

  /** Which gradient the tool lays on its release, and which way its colours run. */
  setGradient(style: GradientStyle): void {
    this.gradient = style
  }

  /**
   * How hard the blur and sharpen brushes work, 0 to 1 — a stroke under way follows it from its
   * next dab, as it follows the brush.
   */
  setStrength(strength: number): void {
    this.strength = strength
    if (this.stroking) this.stroking.settings.strength = strength
  }

  /** Rectangle, line, arrow, ellipse, polygon or star — the six the bar offers. */
  setShape(kind: ShapeKind, sides = this.shapeSides): void {
    this.shapeKind = kind
    this.shapeSides = sides
  }

  /**
   * The caption a field is typing elsewhere. Its sprite steps aside for as long as that lasts, so
   * the words are drawn once and by one thing — never twice, half a pixel apart.
   *
   * Session state, like the selection: nothing about the document changes, so `visible` is left
   * alone and ⌘Z gives back no layer nobody hid.
   */
  setEditingText(layerId: string | null): void {
    if (this.editing === layerId) return
    this.editing = layerId
    this.reconcile()
    this.render()
  }

  /** Session state, so React owns it: the engine draws it and clips strokes to it. */
  setSelection(selection: CanvasSelection): void {
    // Another region, or none: the hand may no longer rest on one a press would drag, and the
    // cursor must not go on promising it — a ⌘D under a still hand left the arrows up.
    if (selection !== this.selection) this.forgetHover()
    this.selection = selection
    this.overlay.invalidate()
  }

  /**
   * Aims the brush at the layer's pixels or at its mask. A mask is painted with the same tools as
   * anything else — that is the point of it being a surface like the others.
   */
  setPaintTarget(target: PaintSurface): void {
    this.painting = target
  }
}
