import {
  ColorMatrixFilter,
  Container,
  Graphics,
  Rectangle,
  type Renderer,
  Sprite,
  Texture,
} from 'pixi.js'
import { type Rect, WHITE } from './canvasState'
import { selectionStencil } from './selectionStencil'
import { type Affine, compose, invert, mapRect, NO_MAP, shiftBy } from './layerSpace'
import type { Point } from '../core/geometry'
import { dabSpacing } from './brush'
import { isRetouch } from './retouch'
import { createRetouch, type Rework } from './retouchFilter'
import { brushRect, coveredBy, grownBy } from './tiles'
import { laidOn, type BrushTarget } from './canvasEngineSupport1'
import { grownTo, readInto, type Locking, type Sampling } from './canvasEngineSupport2'
import { matrixOf } from './CanvasDocument'
import { CanvasInput } from './CanvasInput'

/** The smallest box holding all of `boxes`. */
function enclosing(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map(box => box.x))
  const y = Math.min(...boxes.map(box => box.y))
  const right = Math.max(...boxes.map(box => box.x + box.width))
  const bottom = Math.max(...boxes.map(box => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

/** What one pass of a sampling stroke works with: where it reads and writes, and its points. */
type SampledDab = {
  renderer: Renderer
  sampling: Sampling
  target: BrushTarget
  toDocument: Affine
  points: readonly Point[]
}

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
    if (this.sampling) return this.sampledDab(target, points)

    const radius = this.brush.size / 2
    this.paint(target, [brushRect(points, radius)], () => {
      for (const point of points) this.stamp.circle(point.x, point.y, radius)
    })
  }

  /**
   * Opens a stroke that reads its own surface as it goes — the clone stamp's, `offset` away from
   * where it lays; the blur's and the sharpen's, where they lay — `from` the point it starts at:
   * the pass, what weighs its dabs — `strength` for the blur and the sharpen, the brush's opacity
   * for the clone — and the nodes every dab reuses. Nothing is copied yet: each dab reads what lies under it then.
   * False with no renderer to read with.
   */
  protected beginSampling(
    target: BrushTarget,
    offset: Point,
    from: Point,
    strength = this.strength,
  ): boolean {
    if (!this.app?.renderer) return false
    this.dropSampling()
    const rework = isRetouch(this.tool) ? createRetouch(this.tool) : null
    const sample = new Sprite()
    const mask = new Sprite()
    // On the alpha rather than Pixi's default red: the disc is premultiplied white, its red is its
    // alpha again, and read on red a dab would be weighed by the square of its own edge.
    sample.setMask({ mask, channel: 'alpha' })
    // Pixi runs a container's mask outside its filters: what was read is reworked first and the
    // disc cuts it after — the disc's own edge is never blurred into the picture.
    if (rework) sample.filters = rework.filters
    const masked = new Container()
    masked.addChild(mask, sample)
    const eraser = new Sprite()
    eraser.blendMode = 'erase'
    const laid = new Sprite()
    laid.blendMode = 'add'
    const content = new Container()
    content.addChild(eraser, laid)
    this.sampling = {
      offset,
      at: { x: from.x + offset.x, y: from.y + offset.y },
      rework,
      weight: isRetouch(this.tool) ? strength : this.brush.opacity,
      reader: new Sprite(target.surface.texture),
      scratch: null,
      cut: null,
      sample,
      mask,
      masked,
      disc: null,
      patch: null,
      eraser,
      laid,
      content,
    }
    return true
  }

  /**
   * The dabs of a stroke that reads its surface, each reading what lies under it NOW: a spot gone
   * over again is reworked again, and what the clone stamp has just laid can be cloned in turn. The
   * blur's and the sharpen's one pass each, every one reading what the one before left — that is
   * how they pile up; the clone stamp's one pass per segment, as the brush's, so a half-opaque
   * stroke does not darken at its joints. The screen is drawn once for them all.
   */
  private sampledDab(target: BrushTarget, points: readonly Point[]): void {
    const sampling = this.sampling
    const renderer = this.app?.renderer
    const toDocument = invert(target.toSurface)
    const last = points.at(-1)
    if (!sampling || !renderer || !toDocument || !last) return
    sampling.at = { x: last.x + sampling.offset.x, y: last.y + sampling.offset.y }

    const runs = sampling.rework ? points.map(point => [point]) : [points]
    let wrote = false
    for (const run of runs) {
      const dab = { renderer, sampling, target, toDocument, points: run }
      if (this.sampledRun(dab)) wrote = true
    }
    if (!wrote) return
    this.wrote(target.key)
    this.render()
  }

  /**
   * One pass of a stroke that reads its surface, over the box the brush's own dab records
   * (`paint`): in SURFACE pixels, where the softener's padding counts, so the edge is as fine and
   * as soft as a brush's on a layer of any scale. Whether it wrote anything.
   */
  private sampledRun(dab: SampledDab): boolean {
    const { sampling, target, points } = dab
    const radius = this.brush.size / 2
    const box = grownBy(mapRect(target.toSurface, brushRect(points, radius)), this.fringe())
    // Kept within the surface: off it there is nothing to write, nor to read.
    const frame = coveredBy(box, target.surface.texture)
    if (frame.width === 0 || frame.height === 0) return false
    return sampling.rework ? this.reworked(dab, sampling.rework, frame) : this.cloned(dab, frame)
  }

  /**
   * The clone stamp's dab: the region `offset` away read as it stands now, laid over the surface
   * under the disc. The offset is the document's, taken onto the surface's own axes: a turned or
   * scaled layer reads along them.
   */
  private cloned(dab: SampledDab, frame: Rect): boolean {
    const { sampling, target, toDocument } = dab
    const { a, b, c, d } = target.toSurface
    const { x, y } = sampling.offset
    const shift = { x: a * x + c * y, y: b * x + d * y }
    // A pixel of slack around it: the source seldom lies on whole pixels.
    const moved = { ...frame, x: frame.x + shift.x, y: frame.y + shift.y }
    const source = coveredBy(grownBy(moved, 1), target.surface.texture)
    if (source.width === 0 || source.height === 0) return false

    this.readRegion(dab, source)
    this.drawDisc(dab, frame)
    // Where each source pixel lands — the offset back — then into the document; the pass maps
    // the lot back onto the surface, so it lands on the very pixels the disc covers.
    const landing = shiftBy(source.x - shift.x, source.y - shift.y)
    sampling.sample.setFromMatrix(matrixOf(compose(toDocument, landing)))
    sampling.mask.setFromMatrix(matrixOf(compose(toDocument, shiftBy(frame.x, frame.y))))
    this.layDown(target, [frame], sampling.masked)
    return true
  }

  /**
   * A pass's dab, IN PLACE of what it covers: the region under the disc, and as far around as the
   * pass reads, read as it stands now; drawn through the pass and under the disc into `patch`;
   * then laid as `old × (1 − m) + reworked × m`, m the disc's weighed alpha. `eraser`, the disc
   * in `erase`, leaves `old × (1 − m)`; `laid` adds the patch in `add` — premultiplied, so the
   * patch already carries its m, colour and alpha alike. A blur over a cut-out's edge therefore
   * softens the edge itself, as Photoshop's does, rather than spreading over what lies beneath.
   */
  private reworked(dab: SampledDab, rework: Rework, frame: Rect): boolean {
    const { renderer, sampling, target, toDocument } = dab
    const { a, b, c, d } = target.toSurface
    // How many surface pixels a document pixel spans: the pass works in the surface's.
    const reach = rework.tune(this.brush.size, Math.sqrt(Math.abs(a * d - b * c)))
    const read = coveredBy(grownBy(frame, reach), target.surface.texture)

    this.readRegion(dab, read)
    this.drawDisc(dab, frame)
    // In the patch's own pixels, whose corner is the frame's.
    sampling.sample.setFromMatrix(matrixOf(shiftBy(read.x - frame.x, read.y - frame.y)))
    sampling.mask.setFromMatrix(matrixOf(NO_MAP))
    const patch = grownTo(sampling.patch, frame)
    if (patch !== sampling.patch) {
      sampling.patch = patch
      sampling.laid.texture = patch
    }
    renderer.render({ container: sampling.masked, target: patch, clear: true })

    const at = matrixOf(compose(toDocument, shiftBy(frame.x, frame.y)))
    sampling.eraser.setFromMatrix(at)
    sampling.laid.setFromMatrix(at)
    this.layDown(target, [frame], sampling.content)
    return true
  }

  /**
   * `region` of the surface, in its pixels, drawn into the corner of the stroke's scratch — grown
   * to hold it — and `cut` set on what it fills, which `sample` draws: the dab reads this rather
   * than the surface it writes. A region, not the surface: the whole of it per dab would be a full
   * picture drawn, and filtered, on every move.
   */
  private readRegion({ renderer, sampling }: SampledDab, region: Rect): void {
    const scratch = grownTo(sampling.scratch, region)
    let cut = sampling.cut
    if (!cut || scratch !== sampling.scratch) {
      cut?.destroy()
      // `dynamic`, so the sprite drawing it hears its frame change.
      const frame = new Rectangle(0, 0, region.width, region.height)
      cut = new Texture({ source: scratch.source, frame, dynamic: true })
      sampling.scratch = scratch
      sampling.cut = cut
      sampling.sample.texture = cut
    }
    cut.frame.width = region.width
    cut.frame.height = region.height
    cut.update()
    readInto(renderer, sampling.reader, region, scratch)
  }

  /**
   * The dab's disc into the corner of `disc`, grown to `frame`: an ALPHA mask, weighed — the stamp
   * drawn with the brush's softener, where a Graphics mask would be a stencil, all or nothing, and
   * lose the hardness. What lies past it is cleared with it, and masks nothing in.
   */
  private drawDisc({ renderer, sampling, target, points }: SampledDab, frame: Rect): void {
    const disc = grownTo(sampling.disc, frame)
    if (disc !== sampling.disc) {
      sampling.disc = disc
      sampling.mask.texture = disc
      sampling.eraser.texture = disc
    }
    const radius = this.brush.size / 2
    this.stamp.clear()
    for (const point of points) this.stamp.circle(point.x, point.y, radius)
    this.ink(this.stamp, WHITE, sampling.weight)
    const intoDisc = compose(shiftBy(-frame.x, -frame.y), target.toSurface)
    renderer.render({
      container: this.inSurfaceSpace(intoDisc, this.stamp),
      target: disc,
      clear: true,
    })
  }

  /** What a disc and a run share: the tiles they cost, the one pass, the blend. */
  protected paint(target: BrushTarget, covered: readonly Rect[], trace: () => void): void {
    this.stamp.clear()
    trace()
    this.ink(this.stamp, this.strokeInk(target), this.brush.opacity)
    // The fringe is added AFTER the mapping, and it has to be: a filter is applied once the
    // container's transform has run, so its padding counts SURFACE pixels while the brush's
    // radius counts document ones. Added before, a layer scaled 2× recorded half its stroke.
    this.commit(
      target,
      covered.map(box => grownBy(mapRect(target.toSurface, box), this.fringe())),
      this.stamp,
    )
  }

  /**
   * What a stroke lays on `target`: the brush's colour, or `null` for the eraser — the background
   * colour where a hole would be wrong, see `laidOn`.
   */
  protected strokeInk(target: BrushTarget): number | null {
    const color = this.tool === 'eraser' ? null : this.brush.color
    return laidOn(this.painting, color, this.background, target.keepsAlpha)
  }

  /** The colour a sheet lays down, and `null` for the pass that takes colour away. */
  protected ink(sheet: Graphics, color: number | null, alpha: number): void {
    sheet.fill({ color: color ?? 0xffffff, alpha })
    // Erasing is the same pass in `erase` blend: on a transparent layer, painting white would
    // just paint white.
    sheet.blendMode = color === null ? 'erase' : 'normal'
  }

  /**
   * The tiles an undo will put back, then ONE pass onto the surface, then the screen. `covered` is
   * already in SURFACE space, which is where a filter's padding is counted and where antialiasing
   * spills.
   */
  protected commit(target: BrushTarget, covered: readonly Rect[], sheet: Container): void {
    if (!this.layDown(target, covered, sheet)) return
    this.wrote(target.key)
    this.render()
  }

  /**
   * `commit` without telling anyone: a run of dabs tells once, after the last; a filter's preview
   * (`CanvasFilters`), aimed at a texture its layer only shows, never tells. On a layer whose
   * transparency is locked, every pixel's alpha is put back as it was once the write is done.
   */
  protected layDown(target: BrushTarget, covered: readonly Rect[], sheet: Container): boolean {
    const renderer = this.app?.renderer
    if (!renderer) return false

    // Before a single pixel is written: what the tiles hold now is what an undo will put back.
    // Mapped onto the surface by the caller — tiles index the texture, and a stroke on a turned
    // layer covers a different set of them than its document-space box suggests.
    for (const box of covered) this.patches?.touch(box)
    const locked = target.keepsAlpha ? this.keepAlpha(renderer, target, covered) : null

    // `clear: false`, or every dab would wipe the stroke that came before it. And `target`,
    // not the `renderTexture` option, which v8 deprecated.
    renderer.render({
      container: this.inSurfaceSpace(target.toSurface, this.clipped(sheet)),
      target: target.surface.texture,
      clear: false,
    })
    if (locked) this.putAlphaBack(renderer, target, locked)
    return true
  }

  /**
   * Ahead of a write on a layer whose transparency is locked: the region it can change — the
   * tiles an undo keeps, cut to the surface — read into `before`. That region, or null when the
   * write misses the surface.
   */
  private keepAlpha(renderer: Renderer, target: BrushTarget, covered: readonly Rect[]) {
    const region = coveredBy(enclosing(covered), target.surface.texture)
    if (region.width === 0 || region.height === 0) return null
    const locking = this.lockingOf(target)
    const before = grownTo(locking.before, region)
    if (before !== locking.before) {
      locking.before = before
      locking.kept.texture = before
    }
    readInto(renderer, locking.reader, region, before)
    return region
  }

  /**
   * Behind that write: the region read again, into `after`, and laid back over itself as
   * Photoshop's « Lock transparent pixels » has it — the colour the write left, at the alpha each
   * pixel had before it. `hole` empties the region (`erase`); `colour` draws `after` through the
   * pass, which unpremultiplies it to full coverage (c, 1), under `kept`, `before` read on its
   * alpha a: (c × a, a), laid over nothing. Where the layer was empty, a is 0 and nothing comes
   * back; outside the selection, what is put back is what was there.
   */
  private putAlphaBack(renderer: Renderer, target: BrushTarget, region: Rect): void {
    const locking = this.locking
    if (!locking) return
    const after = grownTo(locking.after, region)
    if (after !== locking.after) {
      locking.after = after
      locking.colour.texture = after
    }
    readInto(renderer, locking.reader, region, after)
    locking.hole.clear()
    locking.hole.rect(region.x, region.y, region.width, region.height)
    this.ink(locking.hole, null, 1)
    locking.kept.position.set(region.x, region.y)
    locking.colour.position.set(region.x, region.y)
    renderer.render({ container: locking.sheet, target: target.surface.texture, clear: false })
  }

  /**
   * The gesture's `Locking`, built at its first write and reused by the next, its reader aimed at
   * `target`'s surface; `endPixels` lets it go.
   */
  private lockingOf(target: BrushTarget): Locking {
    const held = this.locking
    if (held) {
      held.reader.texture = target.surface.texture
      return held
    }
    const pass = new ColorMatrixFilter()
    // Each channel as it is and the alpha set to one: Pixi's pass unpremultiplies before its
    // matrix and premultiplies by the alpha after, so this is the colour at full coverage.
    pass.matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]
    const kept = new Sprite()
    const colour = new Sprite()
    colour.filters = [pass]
    // On the alpha: the coverage a pixel had, whatever its colour. Pixi runs a mask outside the
    // filters of what it masks, so the pass sees the colour whole and the mask weighs it after.
    colour.setMask({ mask: kept, channel: 'alpha' })
    const hole = new Graphics()
    const sheet = new Container()
    sheet.addChild(hole, kept, colour)
    const reader = new Sprite(target.surface.texture)
    const locking = { reader, before: null, after: null, pass, hole, kept, colour, sheet }
    this.locking = locking
    return locking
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
