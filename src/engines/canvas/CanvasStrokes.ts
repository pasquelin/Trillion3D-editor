import {
  BufferImageSource,
  Container,
  type Filter,
  type Renderer,
  RenderTexture,
  Sprite,
  Texture,
} from 'pixi.js'
import { type Rect, WHITE } from './canvasState'
import { applyTo, compose, mapRect, NO_MAP, shiftBy, vectorBy } from './layerSpace'
import type { Point, Size } from '../core/geometry'
import {
  dabsBetween,
  dabSpacing,
  onTexelGrid,
  paintsWholePixels,
  smoothDisc,
  spreadOf,
  wholeDisc,
} from './brush'
import { isRetouch, type RetouchEffect } from './retouch'
import { createRetouch, type Tuned } from './retouchFilter'
import { alignedTo, brushRect, coveredBy, grownBy, TILE_SIZE, type Tile } from './tiles'
import {
  blendOf,
  dropReader,
  laidOn,
  readerOf,
  type BrushTarget,
  type Reader,
} from './canvasEngineSupport1'
import {
  type Cloning,
  type DabTool,
  framedView,
  frameTo,
  type Reworking,
  sameTip,
  type Stroke,
  type StrokeSettings,
  type Tip,
  type TipShape,
  type Working,
} from './canvasEngineSupport2'
import { matrixOf } from './CanvasDocument'
import { gaussianReach, tuneGaussian } from './gaussian'
import { type Laid, type Reached, StrokeBuffer } from './strokeBuffer'
import { CUT_TO_SOURCE } from './strokeBlends'
import { CanvasSelectionDrawing } from './CanvasSelectionDrawing'

/** A stroke that lays what it piles up, and one that reworks what lies under each dab. */
type Laying = Extract<Stroke, { kind: 'lay' }>
type Reworked = Extract<Stroke, { kind: 'rework' }>

/** How many tips the engine keeps drawn (`tipFor`): the hand's, and a call's beside it. */
const TIPS_KEPT = 2

/**
 * The deviation a soft tip's edge is softened at, in SURFACE pixels — the space the softener works
 * in: half its spread, so the edge feathers over about a spread on each side.
 */
const sigmaOf = (spread: number): number => spread / 2

/** How far a soft dab's edge reaches past its disc, in surface pixels; zero for a hard edge. */
const fringeOf = (spread: number): number => (spread === 0 ? 0 : gaussianReach(sigmaOf(spread)))

/** How many surface pixels a document pixel spans on `target`'s surface, on average. */
function scaleOn(target: BrushTarget): number {
  const { a, b, c, d } = target.toSurface
  return Math.sqrt(Math.abs(a * d - b * c))
}

/**
 * How far `stroke`'s soft edge spreads, in SURFACE pixels: the brush's spread counts document
 * pixels (`spreadOf`), and the tip is softened in the surface's, as its disc is mapped there.
 */
const surfaceSpread = (stroke: Stroke): number =>
  spreadOf(stroke.tool, stroke.settings.brush) * scaleOn(stroke.target)

/**
 * What the disc at `point` covers on the stroke's surface, `fringe` its softened edge in surface
 * pixels, worked out once a call (`fringeOf`). The fringe is added AFTER the mapping, and it has
 * to be: the tip is softened in the surface's pixels, while the brush's radius counts document
 * ones — added before, a layer scaled 2× would record half its stroke.
 */
function dabBox(stroke: Stroke, point: Point, fringe: number): Rect {
  const box = brushRect([point], stroke.settings.brush.size / 2)
  return grownBy(mapRect(stroke.target.toSurface, box), fringe)
}

/** Whether `texture` is no larger than a tile: what the engine keeps from stroke to stroke. */
const withinATile = (texture: Texture): boolean =>
  texture.width * texture.height <= TILE_SIZE * TILE_SIZE

/**
 * Where `tip`'s corner lies on `target`'s surface for a dab at `point` (document pixels): its
 * centre is its texture's middle — on the surface's texel grid for a whole-pixel tip
 * (`onTexelGrid`), so its texels land on the surface's.
 */
function tipCorner(target: BrushTarget, tip: Tip, point: Point): Point {
  const at = applyTo(target.toSurface, point)
  const { width, height } = tip.texture
  const centre = tip.shape.whole
    ? { x: onTexelGrid(at.x, width), y: onTexelGrid(at.y, height) }
    : at
  return { x: centre.x - width / 2, y: centre.y - height / 2 }
}

/** A sprite showing nothing yet, laid in `blend`. */
function spriteIn(blend: Sprite['blendMode']): Sprite {
  const sprite = new Sprite()
  sprite.blendMode = blend
  return sprite
}

/** `held` made ready for a use of `size`, grown if it must be, its view framed on that size. */
function workingFor(held: Working | null, size: Size): Working {
  let working = held
  if (!working || working.texture.width < size.width || working.texture.height < size.height) {
    const texture = RenderTexture.create({
      width: Math.max(size.width, held?.texture.width ?? 0),
      height: Math.max(size.height, held?.texture.height ?? 0),
      resolution: 1,
    })
    dropWorking(held)
    working = { texture, view: framedView(texture) }
  }
  frameTo(working.view, { x: 0, y: 0, width: size.width, height: size.height })
  return working
}

function dropWorking(working: Working | null): void {
  working?.view.destroy()
  working?.texture.destroy(true)
}

/**
 * `working`, kept for the next stroke while it is no larger than a tile — what the clone stamp and
 * a brush of a few hundred pixels use — or let go, so a blur of 2000 pixels does not hold 16 MiB
 * for good.
 */
function keptSmall(working: Working | null): Working | null {
  if (!working || withinATile(working.texture)) return working
  dropWorking(working)
  return null
}

/**
 * `region` of the texture `reader` reads, into the corner of `into`, in place of what `into` held
 * there: what a write reads of the surface it is about to change, a texture being unable to draw
 * into itself. `into` is a view (`Working.view`): its frame is the viewport, so nothing past the
 * region is drawn. Cleared first only when the region leaves the texture — the clone stamp's
 * source past an edge — where nothing would be drawn: a clear takes the whole texture, whatever
 * the view.
 */
function readInto(
  renderer: Renderer,
  { holder, sprite }: Reader,
  region: Rect,
  into: Texture,
): void {
  const { width, height } = sprite.texture
  const inside =
    region.x >= 0 &&
    region.y >= 0 &&
    region.x + region.width <= width &&
    region.y + region.height <= height
  sprite.position.set(-region.x, -region.y)
  renderer.render({ container: holder, target: into, clear: !inside })
}

/**
 * The clone stamp's part of a stroke on `target`, the hand at `from`, reading `offset` away — see
 * `Cloning`. The copy it lays is laid in the target's blend, atop on locked transparency.
 */
function cloningOf(target: BrushTarget, from: Point, offset: Point): Cloning {
  const reader = readerOf(target.surface.texture)
  const cut = spriteIn(CUT_TO_SOURCE)
  reader.holder.addChild(cut)
  const erased = spriteIn('erase')
  const added = spriteIn('add')
  const take = new Container()
  take.addChild(erased, added)
  return {
    offset,
    at: { x: from.x + offset.x, y: from.y + offset.y },
    reader,
    cut,
    take,
    erased,
    added,
    shown: spriteIn(blendOf(target)),
  }
}

/**
 * The blur's or the sharpen's part of a stroke on `target`: its passes — straight on locked
 * transparency (`createRetouch`) — hung on the sprite they draw, and where that sprite takes what
 * it reworks: the blur reads it into a texture of its own, its last pass needing it beside what the
 * first made of it; the sharpen shows the surface itself.
 */
function reworkingOf(target: BrushTarget, effect: RetouchEffect): Reworking {
  const rework = createRetouch(effect, target.keepsAlpha)
  const sample = new Sprite()
  sample.filters = [...rework.filters]
  if (rework.readsOld) {
    return { rework, sample, source: { kind: 'read', reader: readerOf(target.surface.texture) } }
  }
  const view = framedView(target.surface.texture)
  sample.texture = view
  return { rework, sample, source: { kind: 'surface', view } }
}

export abstract class CanvasStrokes extends CanvasSelectionDrawing {
  /**
   * Opens a stroke of `tool` on `target`, the hand at `from`, laid with `settings` — the hand's, or
   * a call's, which leaves the hand's untouched — the clone stamp reading `offset` away, and its
   * recording. False with no renderer to lay with, a clone stamp with nowhere to read, or a stroke
   * already under way: a second pointer pressed meanwhile opens none.
   */
  protected openStroke(
    target: BrushTarget,
    from: Point,
    tool: DabTool,
    settings: StrokeSettings,
    offset: Point | null,
  ): boolean {
    if (!this.app?.renderer || this.stroking) return false
    if (tool === 'clone' && !offset) return false
    // Before the stroke is held: a recording that cannot open leaves nothing behind.
    this.beginPixels(target)
    const opened = { target, toNext: dabSpacing(settings.brush.size), settings }
    this.stroking = isRetouch(tool)
      ? { ...opened, kind: 'rework', tool, rework: reworkingOf(target, tool) }
      : { ...opened, kind: 'lay', tool, ...this.layingOf(target, from, tool, settings, offset) }
    return true
  }

  /**
   * What a stroke of the brush, the pencil, the eraser or the clone stamp holds: its coverage, laid
   * in its ink (`laidOn`) — fixed at the press, as Photoshop's — or, for the clone stamp, under the
   * copy it reads; the sprites a soft tip is stamped with; and the clone stamp's part.
   */
  private layingOf(
    target: BrushTarget,
    from: Point,
    tool: Laying['tool'],
    { brush }: StrokeSettings,
    offset: Point | null,
  ): Pick<Laying, 'buffer' | 'stamps' | 'clone'> {
    const clone = tool === 'clone' && offset ? cloningOf(target, from, offset) : null
    const laid: Laid = clone
      ? { kind: 'copy', copy: clone.shown }
      : {
          kind: 'ink',
          ink: laidOn(target, tool === 'eraser' ? null : brush.color, this.background),
        }
    const before = (tile: Tile) => this.patches?.before(tile) ?? null
    return {
      buffer: new StrokeBuffer(target.surface.texture, laid, before, this.spares),
      stamps: { layer: new Container(), sprites: [] },
      clone,
    }
  }

  /**
   * One move of the hand, `from` to `to`: the dabs it lays, a step apart along the stroke whatever
   * the speed — a move shorter than what is left of the step lays none (`dabsBetween`). A fast drag
   * still closes its line: a long move lays as many as its length holds. Whether it wrote (`dab`).
   */
  protected stroke(from: Point, to: Point): boolean {
    const stroke = this.stroking
    if (!stroke) return false
    // The crosshair follows the hand, which a move too short to lay a dab still moves.
    if (stroke.kind === 'lay' && stroke.clone) {
      const { clone } = stroke
      clone.at = { x: to.x + clone.offset.x, y: to.y + clone.offset.y }
    }
    return this.dab(this.dabsThrough([from, to]))
  }

  /**
   * The dabs a stroke by call lays through `points` past the first, a step apart along the whole
   * line as a hand's moves lay them (`stroke`) — gathered, so a call of thousands of points lays
   * them in a few passes (`dab`) rather than two passes a point.
   */
  protected dabsThrough(points: readonly Point[]): Point[] {
    const stroke = this.stroking
    if (!stroke) return []
    const step = dabSpacing(stroke.settings.brush.size)
    const dabs: Point[] = []
    for (let at = 1; at < points.length; at += 1) {
      const from = points[at - 1]
      const to = points[at]
      if (!from || !to) continue
      const laid = dabsBetween(from, to, step, stroke.toNext)
      stroke.toNext = laid.toNext
      for (const point of laid.points) dabs.push(point)
    }
    return dabs
  }

  /**
   * The dabs at `points`, as the stroke lays them: piled into its coverage and laid over what the
   * surface held at the press — or, for the blur and the sharpen, each reworking what lies under it
   * now. Whether anything was written, told once for them all; the screen is the caller's to draw —
   * once a move by hand, once a stroke by call.
   */
  protected dab(points: readonly Point[]): boolean {
    const stroke = this.stroking
    const renderer = this.app?.renderer
    if (!stroke || !renderer || points.length === 0) return false
    const wrote =
      stroke.kind === 'lay'
        ? this.layAll(renderer, stroke, points)
        : this.reworkAll(renderer, stroke, points)
    if (wrote) this.wrote(stroke.target.key)
    return wrote
  }

  /**
   * The dabs of a laying stroke: piled into the coverage of every tile they reach, then the parts
   * of those tiles they cover laid again, in one pass — what each held at the press, the coverage
   * over it (`StrokeBuffer.over`). The clone stamp first reads its source under them, into its
   * copy, and lays part by part: each part's copy is cut to the coverage in the one texture.
   */
  private layAll(renderer: Renderer, stroke: Laying, points: readonly Point[]): boolean {
    const { buffer, clone, target } = stroke
    const fringe = fringeOf(surfaceSpread(stroke))
    const reached = buffer.reach(points.map(point => dabBox(stroke, point, fringe)))
    if (reached.length === 0) return false
    const dabs = this.dabsAt(renderer, stroke, points)
    this.pileUp(renderer, stroke, reached, dabs)
    if (!clone) {
      return this.writeOn(
        target,
        reached.map(({ part }) => part),
        () => buffer.over(reached),
      )
    }
    // Every read before the first write: what the move lays is never its own source.
    for (const one of reached) this.takeCopy(renderer, stroke, clone, one, dabs)
    let wrote = false
    for (const one of reached) {
      this.cutCopy(renderer, stroke, clone, one)
      if (this.writeOn(target, [one.part], () => buffer.over([one]))) wrote = true
    }
    return wrote
  }

  /**
   * `dabs` piled into the coverage of every tile `reached` names — in `max`: a dab raises what is
   * there to its own opacity and never past it, so the stroke is as opaque as its opacity however
   * its dabs overlap. Cut to the selection here, as they pile up: the pass that lays them is not,
   * what lies outside the cut being what the surface held at the press.
   */
  private pileUp(
    renderer: Renderer,
    stroke: Laying,
    reached: readonly Reached[],
    dabs: Container,
  ): void {
    for (const { held } of reached) {
      const intoTile = compose(shiftBy(-held.tile.x, -held.tile.y), stroke.target.toSurface)
      const { coverage } = held
      renderer.render({
        container: this.inSurfaceSpace(intoTile, this.clipped(dabs)),
        target: coverage.texture,
        clear: coverage.fresh,
      })
      coverage.fresh = false
    }
  }

  /**
   * The dabs at `points`, in the document's space, at the brush's opacity as it stands now: the
   * stroke's tip (`tipFor`) stamped at each.
   */
  private dabsAt(renderer: Renderer, stroke: Laying, points: readonly Point[]): Container {
    const { brush } = stroke.settings
    const { target, stamps } = stroke
    const tip = this.tipFor(renderer, stroke)
    stamps.layer.removeChildren()
    // The tip is in the surface's pixels: its layer takes the document's map back out.
    stamps.layer.setFromMatrix(matrixOf(target.toDocument, this.paintMatrix))
    for (const [at, point] of points.entries()) {
      let sprite = stamps.sprites[at]
      if (!sprite) {
        sprite = spriteIn('max')
        stamps.sprites.push(sprite)
      }
      const corner = tipCorner(target, tip, point)
      sprite.texture = tip.texture
      sprite.position.set(corner.x, corner.y)
      sprite.alpha = brush.opacity
      stamps.layer.addChild(sprite)
    }
    return stamps.layer
  }

  /**
   * The dab a stroke stamps, in the surface's own pixels — an ellipse on a stretched layer: a soft
   * one softened there, so its fringe counts surface pixels as a dab's box does; a hard one with an
   * edge of one texel (`smoothDisc`); the pencil's and the eraser's in whole texels (`wholeDisc`).
   * Drawn once for a shape, and the last `TIPS_KEPT` shapes kept, the latest used first: the hand's
   * next stroke with the same brush, or a call's beside it, draws none. The blur and the sharpen
   * weigh their dabs by it, hard or soft.
   */
  private tipFor(renderer: Renderer, stroke: Stroke): Tip {
    const { a, b, c, d } = stroke.target.toSurface
    const radius = stroke.settings.brush.size / 2
    const whole = paintsWholePixels(stroke.tool)
    const shape = { radius, spread: surfaceSpread(stroke), whole, a, b, c, d }
    const at = this.tips.findIndex(tip => sameTip(tip.shape, shape))
    const [kept] = at < 0 ? [] : this.tips.splice(at, 1)
    const tip = kept ?? this.drawTip(renderer, shape)
    this.tips.unshift(tip)
    for (const old of this.tips.splice(TIPS_KEPT)) old.texture.destroy(true)
    return tip
  }

  private drawTip(renderer: Renderer, shape: TipShape): Tip {
    if (shape.whole) return this.wholeTip(renderer, shape)
    return shape.spread === 0 ? this.hardTip(renderer, shape) : this.softTip(renderer, shape)
  }

  /**
   * A soft tip: the disc mapped onto the surface, softened (`softened`), in the box it maps to with
   * a rim — as `brushRect` keeps one — and its fringe.
   */
  private softTip(renderer: Renderer, shape: TipShape): Tip {
    const { radius, spread, a, b, c, d } = shape
    const reach = 1 + fringeOf(spread)
    const width = Math.ceil(2 * (radius * Math.hypot(a, c) + reach))
    const height = Math.ceil(2 * (radius * Math.hypot(b, d) + reach))
    this.disc.clear().circle(0, 0, radius).fill({ color: WHITE })
    this.disc.filters = this.softened(spread)
    const map = { a, b, c, d, tx: width / 2, ty: height / 2 }
    return this.tipInto(renderer, shape, { width, height }, this.inSurfaceSpace(map, this.disc))
  }

  /**
   * A hard tip: each texel's coverage of the disc, worked out on the page (`smoothDisc`) and laid
   * into the tip as it is — a disc traced on the GPU would be drawn by its fill rule alone, every
   * texel of its edge whole or empty.
   */
  private hardTip(renderer: Renderer, shape: TipShape): Tip {
    const { width, height, pixels } = smoothDisc(shape.radius, shape)
    const resource = { resource: pixels, width, height }
    const coverage = new BufferImageSource({
      ...resource,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
    })
    const drawn = new Texture({ source: coverage })
    const carried = new Sprite(drawn)
    const tip = this.tipInto(
      renderer,
      shape,
      { width, height },
      this.inSurfaceSpace(NO_MAP, carried),
    )
    carried.destroy()
    drawn.destroy(true)
    return tip
  }

  /**
   * A whole-pixel tip: each row's run of texels inside the disc, laid edge to edge on the texture's
   * own grid, so the GPU paints each texel whole or not at all — its fill rule paints neither row
   * under a disc of 1 centred on the line between them.
   */
  private wholeTip(renderer: Renderer, shape: TipShape): Tip {
    const { width, height, runs } = wholeDisc(shape.radius, shape)
    this.disc.clear()
    for (const run of runs) this.disc.rect(run.x, run.y, run.width, 1)
    this.disc.fill({ color: WHITE })
    this.disc.filters = []
    return this.tipInto(renderer, shape, { width, height }, this.inSurfaceSpace(NO_MAP, this.disc))
  }

  /** A tip of `shape`: `content` drawn into a texture of `size`, the dab's centre at its middle. */
  private tipInto(renderer: Renderer, shape: TipShape, size: Size, content: Container): Tip {
    const texture = RenderTexture.create({ ...size, resolution: 1 })
    renderer.render({ container: content, target: texture, clear: true })
    return { texture, shape }
  }

  /**
   * The softener tuned for `spread` (`sigmaOf`), or nothing for a hard edge. Padded by its reach on
   * the first pass alone: Pixi adds up the padding of the passes it chains.
   */
  private softened(spread: number): Filter[] {
    if (spread === 0) return []
    const [across, down] = this.softener
    across.padding = tuneGaussian(this.softener, sigmaOf(spread))
    return [across, down]
  }

  /**
   * The clone stamp's copy over one tile, where this move's dabs reach and nowhere else: the
   * surface `offset` away — the document's offset taken onto the surface's own axes, so a turned or
   * scaled layer reads along them — read as it stands now, what earlier moves laid included, which
   * is cloned in turn; cut to the dabs' footprint (`footprint`: every pixel they touch at all) and
   * laid into the copy in place of what it held there. A pixel keeps the colour its source had when
   * a dab last covered it: read again over the whole coverage at each move, the copy would take
   * back what the stroke had just laid there and clone it again, smearing along the stroke.
   */
  private takeCopy(
    renderer: Renderer,
    stroke: Laying,
    clone: Cloning,
    { held, part }: Reached,
    dabs: Container,
  ): void {
    const { target, buffer } = stroke
    const shaping = (this.shaping = workingFor(this.shaping, part))
    this.footprint.removeChildren()
    this.footprint.addChild(dabs)
    renderer.render({
      container: this.inSurfaceSpace(
        compose(shiftBy(-part.x, -part.y), target.toSurface),
        this.footprint,
      ),
      target: shaping.view,
      clear: true,
    })

    // The read cut to the footprint in the same pass: the reader holds the cut after its sprite.
    const reading = (this.reading = workingFor(this.reading, part))
    // Whole pixels away: read a fraction of a pixel off, the source is resampled, and where it
    // overlaps what the stroke has cloned already it blurs a little more with each generation.
    const shift = vectorBy(target.toSurface, clone.offset)
    const source = { ...part, x: part.x + Math.round(shift.x), y: part.y + Math.round(shift.y) }
    clone.cut.texture = shaping.view
    readInto(renderer, clone.reader, source, reading.view)

    const copy = buffer.copyOf(held)
    clone.erased.texture = shaping.view
    clone.added.texture = reading.view
    clone.take.position.set(part.x - held.tile.x, part.y - held.tile.y)
    renderer.render({ container: clone.take, target: copy.texture, clear: copy.fresh })
    copy.fresh = false
  }

  /**
   * What the clone stamp lays over one part: its copy there cut to the coverage (`copyCut`), read
   * into what strokes read into and shown, where the part lies, by the sprite the buffer lays.
   */
  private cutCopy(renderer: Renderer, stroke: Laying, clone: Cloning, reached: Reached): void {
    const reading = (this.reading = workingFor(this.reading, reached.part))
    renderer.render({
      container: stroke.buffer.copyCut(reached),
      target: reading.view,
      clear: false,
    })
    clone.shown.texture = reading.view
    clone.shown.position.set(reached.part.x, reached.part.y)
  }

  /**
   * Each dab of the blur or the sharpen, reworking what lies under it NOW: a spot gone over again
   * is reworked again, which is how they pile up. Their tip and their tuning are the same for every
   * dab of one call. Whether any wrote.
   */
  private reworkAll(renderer: Renderer, stroke: Reworked, points: readonly Point[]): boolean {
    const tip = this.tipFor(renderer, stroke)
    const tuned = stroke.rework.rework.tune(stroke.settings.brush.size, scaleOn(stroke.target))
    const fringe = fringeOf(surfaceSpread(stroke))
    let wrote = false
    for (const point of points) {
      if (this.reworkDab(renderer, stroke, dabBox(stroke, point, fringe), point, tip, tuned))
        wrote = true
    }
    return wrote
  }

  /**
   * One dab of the blur or the sharpen, IN PLACE of what it covers: the region under it, and as far
   * around as the passes read, rounded out to the grain they run at — read into what strokes read
   * into for the blur, shown as it lies for the sharpen — drawn back through the passes, the last of
   * them weighing it by the tip times the strength — k — and laying, in place of each pixel,
   * `mix(old, reworked, k)`: on locked transparency the reworked colour at the old alpha
   * (`retouchFilter.ts`). That pass writes the whole region, unchanged where k is nought: the undo
   * keeps all of it.
   */
  private reworkDab(
    renderer: Renderer,
    stroke: Reworked,
    box: Rect,
    point: Point,
    tip: Tip,
    { reach, grain }: Tuned,
  ): boolean {
    const { target, settings } = stroke
    const { rework, sample, source } = stroke.rework
    const surface = target.surface.texture
    const frame = coveredBy(box, surface)
    if (frame.width === 0 || frame.height === 0) return false

    const read = coveredBy(alignedTo(grownBy(frame, reach), grain), surface)
    let old = null
    if (source.kind === 'read') {
      const reading = (this.reading = workingFor(this.reading, read))
      readInto(renderer, source.reader, read, reading.view)
      sample.texture = reading.view
      old = { texture: reading.texture, x: read.x, y: read.y }
    } else frameTo(source.view, read)

    const corner = tipCorner(target, tip, point)
    rework.weigh({ tip: tip.texture, corner, strength: settings.strength, read: old })
    // Drawn in the document's space, as every pass the selection cuts is: the map taken back out.
    const shifted = compose(target.toDocument, shiftBy(read.x, read.y))
    sample.setFromMatrix(matrixOf(shifted, this.paintMatrix))
    return this.layDown(target, read, sample)
  }

  /**
   * Lets go of what a stroke laid its dabs with — its coverage, its nodes, the passes it drew
   * through — the stroke being over (`endStroke`), cut short (`abandonStroke`), or the engine
   * going; and of what strokes read into, and the tips kept, when this one grew them past a tile.
   */
  protected dropStroke(): void {
    const stroke = this.stroking
    this.stroking = null
    if (!stroke) return
    // Each node once, never its texture: a reader's is the surface itself, a stamp's the tip, and
    // what the others show is kept for the next stroke.
    const node = { children: false, texture: false, textureSource: false }
    if (stroke.kind === 'lay') {
      stroke.buffer.dispose()
      stroke.stamps.layer.destroy(node)
      for (const sprite of stroke.stamps.sprites) sprite.destroy(node)
      if (stroke.clone) {
        const { reader, cut, take, erased, added, shown } = stroke.clone
        dropReader(reader)
        for (const held of [cut, take, erased, added, shown]) held.destroy(node)
      }
    } else {
      const { sample, source, rework } = stroke.rework
      sample.destroy(node)
      if (source.kind === 'read') dropReader(source.reader)
      else source.view.destroy()
      for (const filter of rework.filters) filter.destroy()
    }
    // Once nothing shows them any more: a soft 512 on a layer shown at a quarter is 24 MiB a tip.
    this.reading = keptSmall(this.reading)
    this.shaping = keptSmall(this.shaping)
    this.tips = this.tips.filter(tip => {
      if (withinATile(tip.texture)) return true
      tip.texture.destroy(true)
      return false
    })
  }

  /** Lets go of everything strokes hold, the stroke under way first: the engine is going. */
  protected disposeStrokes(): void {
    this.dropStroke()
    for (const tip of this.tips) tip.texture.destroy(true)
    this.tips = []
    dropWorking(this.reading)
    this.reading = null
    dropWorking(this.shaping)
    this.shaping = null
    this.spares.dispose()
    this.disc.destroy()
    // The passes are not the nodes' to free: they are held here, and a destroyed Graphics takes
    // only what it made itself.
    for (const pass of [...this.softener, ...this.footprint.filters]) pass.destroy()
    this.footprint.destroy()
  }
}
