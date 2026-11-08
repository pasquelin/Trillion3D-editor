import {
  Container,
  type Graphics,
  Rectangle,
  type Renderer,
  RenderTexture,
  Sprite,
  Texture,
} from 'pixi.js'
import { type Rect, WHITE } from './canvasState'
import { selectionStencil } from './selectionStencil'
import { type Affine, compose, invert, mapRect, shiftBy } from './layerSpace'
import type { Point, Size } from '../core/geometry'
import { dabSpacing } from './brush'
import { isRetouch, samplesSurface, type RetouchEffect } from './retouch'
import { createRetouch } from './retouchFilter'
import { brushRect, coveredBy, grownBy } from './tiles'
import { laidOn, type BrushTarget } from './canvasEngineSupport1'
import { copyOf, pour, type Sampling } from './canvasEngineSupport2'
import { matrixOf } from './CanvasDocument'
import { CanvasInput } from './CanvasInput'

export abstract class CanvasSelectionDrawing extends CanvasInput {
  /**
   * A fast drag delivers a handful of `pointermove` for a long distance; drawing only at those
   * points leaves a dotted line. One dab every quarter-radius closes it.
   */
  protected stroke(target: BrushTarget, from: Point, to: Point): void {
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    const step = dabSpacing(this.brush.size)
    const count = Math.ceil(distance / step)

    const points: Point[] = []
    for (let index = 1; index <= count; index += 1) {
      const ratio = index / count
      points.push({
        x: from.x + (to.x - from.x) * ratio,
        y: from.y + (to.y - from.y) * ratio,
      })
    }
    this.dab(target, points)
  }

  /**
   * Every point of the segment in ONE render pass. A pass per point meant a framebuffer bind and
   * a draw call per interpolated dab — up to several hundred inside a single `pointermove`.
   *
   * It is also the only way the opacity comes out right: separate passes composite the dabs onto
   * each other, so a half-opaque stroke darkened at every joint.
   */
  protected dab(target: BrushTarget, points: readonly Point[]): void {
    if (points.length === 0) return
    if (samplesSurface(this.tool)) return this.sampledDab(target, points)

    const radius = this.brush.size / 2
    this.paint(target, [brushRect(points, radius)], () => {
      for (const point of points) this.stamp.circle(point.x, point.y, radius)
    })
  }

  /**
   * Opens a stroke that reads its own surface — the clone stamp's, `offset` away from where it
   * lays; the blur's and the sharpen's, where they lay — `from` the point it starts at: a copy of
   * the surface, taken before a single dab is written, the blur or sharpen pass at `strength`, and
   * the nodes every dab of the stroke reuses. False with no renderer to copy.
   */
  protected beginSampling(
    target: BrushTarget,
    offset: Point,
    from: Point,
    strength = this.strength,
  ): boolean {
    const renderer = this.app?.renderer
    if (!renderer) return false
    this.dropSampling()
    const copy = this.copyFor(renderer, target.surface.texture)
    const retouch = isRetouch(this.tool) ? this.retouchOf(this.tool, strength, copy) : null
    const sample = new Sprite(retouch?.cut ?? copy)
    // Hung on the sprite under the disc's mask, and Pixi runs a container's mask outside its
    // filters: the copy is blurred first and the disc cuts it after — the disc's own edge is
    // never blurred into the picture.
    if (retouch) sample.filters = [retouch.filter]
    const mask = new Sprite()
    sample.mask = mask
    const content = new Container()
    content.addChild(mask, sample)
    const at = { x: from.x + offset.x, y: from.y + offset.y }
    this.sampling = { copy, offset, at, retouch, content, sample, mask, disc: null }
    return true
  }

  /**
   * The blur's or the sharpen's pass at `strength`, and the one cut of `copy` it reads, moved under
   * each dab: `dynamic`, so the sprite drawing it hears its frame move.
   */
  private retouchOf(effect: RetouchEffect, strength: number, copy: RenderTexture) {
    const frame = new Rectangle(0, 0, copy.width, copy.height)
    const cut = new Texture({ source: copy.source, frame, dynamic: true })
    return { ...createRetouch(effect, strength), cut }
  }

  /** The copy a sampling stroke reads: the one the last stroke kept, poured again, if it fits. */
  private copyFor(renderer: Renderer, surface: Texture): RenderTexture {
    const held = this.sampleCopy
    if (held && held.width === surface.width && held.height === surface.height) {
      pour(renderer, surface, held)
      return held
    }
    this.dropSampleCopy()
    const copy = copyOf(renderer, surface)
    this.sampleCopy = copy
    return copy
  }

  /**
   * The dabs of a stroke that reads its surface in ONE pass, as the brush's: under each disc, what
   * the copy holds — `offset` away for the clone stamp, through its pass for the blur and the
   * sharpen. Read from the copy, a second pass over the same spot in one stroke reworks the same
   * pixels again rather than its own result: the effect does not pile up until the next press.
   *
   * The disc is an ALPHA mask, the stamp drawn into a texture of its own with the brush's
   * softener: a Graphics mask is a stencil, all or nothing, and would lose the hardness. Drawn in
   * SURFACE pixels over the box the brush's own dab records (`paint`): the softener's padding
   * counts those, so the edge is as fine and as soft as a brush's on a layer of any scale.
   */
  private sampledDab(target: BrushTarget, points: readonly Point[]): void {
    const sampling = this.sampling
    const renderer = this.app?.renderer
    const toDocument = invert(target.toSurface)
    const last = points.at(-1)
    if (!sampling || !renderer || !toDocument || !last) return
    sampling.at = { x: last.x + sampling.offset.x, y: last.y + sampling.offset.y }

    const radius = this.brush.size / 2
    const box = grownBy(mapRect(target.toSurface, brushRect(points, radius)), this.fringe())
    // Kept within the surface: off it there is nothing to write, nor to read.
    const frame = coveredBy(box, sampling.copy)
    if (frame.width === 0 || frame.height === 0) return

    const disc = this.discOf(sampling, frame)
    this.stamp.clear()
    for (const point of points) this.stamp.circle(point.x, point.y, radius)
    this.ink(this.stamp, WHITE, 1)
    const intoDisc = compose(shiftBy(-frame.x, -frame.y), target.toSurface)
    renderer.render({
      container: this.inSurfaceSpace(intoDisc, this.stamp),
      target: disc,
      clear: true,
    })
    // Where the disc lies on the surface, taken into the document; the commit's pass maps it back.
    sampling.mask.setFromMatrix(matrixOf(compose(toDocument, shiftBy(frame.x, frame.y))))

    const { retouch } = sampling
    if (retouch) {
      const { a, b, c, d } = target.toSurface
      // How many surface pixels a document pixel spans: the pass works in the surface's.
      const reach = retouch.tune(this.brush.size, Math.sqrt(Math.abs(a * d - b * c)))
      const read = coveredBy(grownBy(frame, reach), sampling.copy)
      this.retouched(retouch.cut, sampling.sample, read, toDocument)
    } else this.cloned(sampling, toDocument)
    this.commit(target, [frame], sampling.content)
  }

  /**
   * The stroke's disc texture, at least `size`: grown when a dab outgrows it and never shrunk, so
   * a stroke allocates it a handful of times at most. What lies past a dab's disc is cleared with
   * it, and masks nothing in.
   */
  private discOf(sampling: Sampling, size: Size): RenderTexture {
    const held = sampling.disc
    if (held && held.width >= size.width && held.height >= size.height) return held
    const disc = RenderTexture.create({
      width: Math.max(size.width, held?.width ?? 0),
      height: Math.max(size.height, held?.height ?? 0),
      resolution: 1,
    })
    held?.destroy(true)
    sampling.disc = disc
    sampling.mask.texture = disc
    return disc
  }

  /**
   * The clone stamp's read: the copy placed where its pixels lie in the document, then moved back
   * by the offset; the pass maps the lot into the surface, turned or scaled under its groups as it
   * is.
   */
  private cloned(sampling: Sampling, toDocument: Affine): void {
    const { offset, sample } = sampling
    sample.setFromMatrix(matrixOf(compose(shiftBy(-offset.x, -offset.y), toDocument)))
    sample.alpha = this.brush.opacity
  }

  /**
   * The blur's or the sharpen's read: `cut` moved to `read` — the copy under the dab and as far
   * around as the pass reads, in surface pixels — drawn by `sample` through the pass. A cut, not
   * the whole copy: a filter works over all it is hung on, and the whole surface per dab is a
   * full-picture blur on every move.
   *
   * Laid OVER the surface, as every dab is: where the layer is opaque that is exact; where a blur
   * spreads transparency into it — the edge of a cut-out — the pixels beneath still show, so such
   * an edge only spreads outwards.
   */
  private retouched(cut: Texture, sample: Sprite, read: Rect, toDocument: Affine): void {
    cut.frame.x = read.x
    cut.frame.y = read.y
    cut.frame.width = read.width
    cut.frame.height = read.height
    cut.update()
    // Placed where the cut lies on the surface, then taken into the document; the commit's pass
    // maps it back, so it lands on the very pixels it was cut from.
    sample.setFromMatrix(matrixOf(compose(toDocument, shiftBy(read.x, read.y))))
  }

  /** What a disc and a run share: the tiles they cost, the one pass, the blend. */
  protected paint(target: BrushTarget, covered: readonly Rect[], trace: () => void): void {
    this.stamp.clear()
    trace()
    this.ink(this.stamp, this.strokeInk(), this.brush.opacity)
    // The fringe is added AFTER the mapping, and it has to be: a filter is applied once the
    // container's transform has run, so its padding counts SURFACE pixels while the brush's
    // radius counts document ones. Added before, a layer scaled 2× recorded half its stroke.
    this.commit(
      target,
      covered.map(box => grownBy(mapRect(target.toSurface, box), this.fringe())),
      this.stamp,
    )
  }

  /** What a stroke lays down: the brush's colour, or `null` for the eraser — see `laidOn`. */
  protected strokeInk(): number | null {
    return laidOn(this.painting, this.tool === 'eraser' ? null : this.brush.color)
  }

  /** The colour a sheet lays down, and `null` for the pass that takes colour away. */
  protected ink(sheet: Graphics, color: number | null, alpha: number): void {
    sheet.fill({ color: color ?? 0xffffff, alpha })
    // Erasing is the same pass in `erase` blend: on a transparent layer, painting white would
    // just paint white.
    sheet.blendMode = color === null ? 'erase' : 'normal'
  }

  /**
   * The tiles an undo will put back, then ONE pass onto the surface. `covered` is already in
   * SURFACE space, which is where a filter's padding is counted and where antialiasing spills.
   */
  protected commit(target: BrushTarget, covered: readonly Rect[], sheet: Container): void {
    const renderer = this.app?.renderer
    if (!renderer) return

    // Before a single pixel is written: what the tiles hold now is what an undo will put back.
    // Mapped onto the surface by the caller — tiles index the texture, and a stroke on a turned
    // layer covers a different set of them than its document-space box suggests.
    for (const box of covered) this.patches?.touch(box)

    // `clear: false`, or every dab would wipe the stroke that came before it. And `target`,
    // not the `renderTexture` option, which v8 deprecated.
    renderer.render({
      container: this.inSurfaceSpace(target.toSurface, this.clipped(sheet)),
      target: target.surface.texture,
      clear: false,
    })
    this.wrote(target.key)
    this.render()
  }

  /**
   * What to render so a stroke stops at the selection's edge. Cut on the GPU rather than tested
   * per dab: the shape is a stencil, and the same one serves the brush, the eraser and the
   * bucket. Handed back unchanged when nothing is selected, which is the common case.
   */
  protected clipped(container: Container): Container {
    if (!this.selection) {
      this.dropClipping()
      return container
    }

    // Kept while the selection is the same OBJECT, and it is replaced wholesale by
    // `setSelection` — so this cache cannot drift. Rebuilt per dab it re-ran the trigonometry of
    // an ellipse and re-tessellated a thousand-point lasso on every frame of a stroke, which is
    // the hottest gesture there is.
    const held = this.clipping
    if (held?.of === this.selection) {
      // Only the stencil stays between passes — index 0, put there first below. What follows it
      // is whatever the LAST pass was drawing, and it belongs to its owner, not to this holder.
      held.holder.removeChildren(1)
      held.holder.addChild(container)
      return held.holder
    }

    const stencil = selectionStencil(this.selection)
    if (!stencil) {
      this.dropClipping()
      return container
    }

    const holder = new Container()
    holder.addChild(stencil)
    holder.addChild(container)
    holder.mask = stencil
    this.dropClipping()
    this.clipping = { of: this.selection, holder, stencil }
    return holder
  }

  /**
   * Frees the pass, and only the pass. Its borrowed children leave first: a holder freed with
   * its subtree took the brush's stamp with it, and the stamp is built once with the engine —
   * so the first stroke after a marquee was dropped killed the brush for the whole session.
   */
  protected dropClipping(): void {
    const clipping = this.clipping
    this.clipping = null
    if (!clipping) return

    clipping.holder.removeChildren()
    clipping.stencil.destroy()
    clipping.holder.destroy()
  }

  /**
   * The one place the frame changes, so that nothing can move it without the session hearing —
   * once a frame, as the selection is told: this runs on every pointer move of a crop drag.
   */
  protected setCropping(rect: Rect | null): void {
    if (rect === this.cropping) return
    this.cropping = rect
    this.tellCrop(rect)
  }

  /** Tells the session the frame on the next animation frame, the last one asked winning. */
  protected tellCrop(frame: Rect | null): void {
    this.publishingCrop = { frame }
    if (this.cropFrame === 0) this.cropFrame = requestAnimationFrame(this.publishCrop)
  }

  private readonly publishCrop = (): void => {
    this.cropFrame = 0
    const pending = this.publishingCrop
    this.publishingCrop = null
    if (pending) this.options.onCropFrame(pending.frame)
  }
}
