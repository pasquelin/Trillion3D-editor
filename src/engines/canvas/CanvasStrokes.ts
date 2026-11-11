import { Container, type Filter, type Renderer, RenderTexture, Sprite, Texture } from 'pixi.js'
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
import { type HealTool, isHeal, takesSource } from './canvasTool'
import { besideOf, createHeal, type Heal, readReach } from './healFilter'
import type { PaintRefusal } from './paintRule'
import {
  alignedTo,
  brushRect,
  coveredBy,
  enclosing,
  grownBy,
  TILE_SIZE,
  type Tile,
  tilesCovering,
} from './tiles'
import { blendOf, dropReader, laidOn, readerOf, type BrushTarget } from './canvasEngineSupport1'
import {
  type Cloning,
  type DabTool,
  dropSprites,
  dropWorking,
  framedView,
  frameTo,
  type Healing,
  readInto,
  type Reworking,
  sameTip,
  type Source,
  sourceOf,
  type Sourcing,
  spriteAt,
  spriteIn,
  type Sprites,
  type Stroke,
  type StrokeSettings,
  type Tip,
  type TipShape,
  type Working,
  workingFor,
} from './canvasEngineSupport2'
import { textureOfPixels } from './surfaceFormat'
import { matrixOf } from './CanvasDocument'
import { gaussianReach, tuneGaussian } from './gaussian'
import { type Laid, type Reached, StrokeBuffer } from './strokeBuffer'
import { CUT_TO_SOURCE, REPLACING } from './strokeBlends'
import { CanvasSelectionDrawing } from './CanvasSelectionDrawing'
import { drawAimed } from './unbind'

/**
 * A stroke that lays what it piles up, one that reworks what lies under each dab, one that heals.
 */
type Laying = Extract<Stroke, { kind: 'lay' }>
type Reworked = Extract<Stroke, { kind: 'rework' }>
type Healed = Extract<Stroke, { kind: 'heal' }>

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

/** What a stroke lays with, and on what: enough to place its dabs, before it opens. */
type StrokeOf = Pick<Stroke, 'target' | 'tool' | 'settings'>

/**
 * How far `stroke`'s soft edge spreads, in SURFACE pixels: the brush's spread counts document
 * pixels (`spreadOf`), and the tip is softened in the surface's, as its disc is mapped there.
 */
const surfaceSpread = (stroke: StrokeOf): number =>
  spreadOf(stroke.tool, stroke.settings.brush) * scaleOn(stroke.target)

/**
 * What the disc at `point` covers on the stroke's surface, `fringe` its softened edge in surface
 * pixels, worked out once a call (`fringeOf`). The fringe is added AFTER the mapping, and it has
 * to be: the tip is softened in the surface's pixels, while the brush's radius counts document
 * ones — added before, a layer scaled 2× would record half its stroke.
 */
function dabBox(stroke: StrokeOf, point: Point, fringe: number): Rect {
  const box = brushRect([point], stroke.settings.brush.size / 2)
  return grownBy(mapRect(stroke.target.toSurface, box), fringe)
}

/**
 * How far outside a tip a heal's ring runs, in surface pixels: its pixel of rim (`brushRect`), and
 * one more, past its last texel of weight.
 */
const RING_GAP = 2

/**
 * The longest a radius of one becomes on the surface, `shape`'s map stretching it: the larger
 * singular value of the map — a disc on a layer stretched or turned is an ellipse there.
 */
function stretchOf({ a, b, c, d }: TipShape): number {
  const sum = a * a + b * b + c * c + d * d
  const det = a * d - b * c
  return Math.sqrt((sum + Math.sqrt(Math.max(sum * sum - 4 * det * det, 0))) / 2)
}

/**
 * The radius of the ring a heal reads around a dab of `shape`, in surface pixels: past the tip's
 * longest reach — its disc, its pixel of rim, its softened edge — so everything on the ring lies
 * outside what the dab changes.
 */
const ringOf = (shape: TipShape): number =>
  shape.radius * stretchOf(shape) + fringeOf(shape.spread) + RING_GAP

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
 * The clone stamp's part of a stroke on `target`, reading from `source` — see `Cloning`. The copy
 * it lays is laid in the target's blend, atop on locked transparency.
 */
function cloningOf(target: BrushTarget, source: Source): Cloning {
  const reader = readerOf(target.surface.texture)
  const pressed = { layer: new Container(), sprites: [] }
  const cut = spriteIn(CUT_TO_SOURCE)
  reader.holder.addChild(pressed.layer, cut)
  const erased = spriteIn('erase')
  const added = spriteIn('add')
  const take = new Container()
  take.addChild(erased, added)
  return {
    source,
    reader,
    pressed,
    cut,
    take,
    erased,
    added,
    shown: spriteIn(blendOf(target)),
  }
}

/**
 * What reads `target`'s surface for the healing brush reading from `source`, holding after its
 * sprite the layer the tiles are laid over its source in as the press found them (`Sourcing`).
 */
function sourcingOf(target: BrushTarget, source: Source): Sourcing {
  const reader = readerOf(target.surface.texture)
  const pressed = { layer: new Container(), sprites: [] }
  reader.holder.addChild(pressed.layer)
  return { source, reader, pressed }
}

/**
 * The healing brushes' tip, as `tipFor` draws it: the brush's disc mapped onto the surface, its
 * edge softened there.
 */
function tipShapeOf(stroke: StrokeOf): TipShape {
  const { a, b, c, d } = stroke.target.toSurface
  const radius = stroke.settings.brush.size / 2
  const whole = paintsWholePixels(stroke.tool)
  return { radius, spread: surfaceSpread(stroke), whole, a, b, c, d }
}

/**
 * What a healing dab at `point`, its box `box`, reads on `target`'s surface — around its centre as
 * far as its ring of `ring` reads (`readReach`), and the dab's box — clipped to the surface; with
 * the dab's box clipped (`frame`), and its centre, in the surface's pixels.
 */
function healReadOf(target: BrushTarget, point: Point, box: Rect, ring: number) {
  const surface = target.surface.texture
  const frame = coveredBy(box, surface)
  const centre = applyTo(target.toSurface, point)
  const around = grownBy({ ...centre, width: 0, height: 0 }, readReach(ring))
  return { frame, centre, read: coveredBy(enclosing([frame, around]), surface) }
}

/**
 * The part of `target`'s surface a read of `region` takes from `offset` away (document pixels):
 * the offset taken onto the surface's own axes — a turned or scaled layer reads along them — and
 * in whole pixels: read a fraction of a pixel off, the source is resampled, and where it overlaps
 * what the stroke has copied already it blurs a little more with each generation.
 */
function sourceRegion(target: BrushTarget, offset: Point, region: Rect): Rect {
  const shift = vectorBy(target.toSurface, offset)
  return { ...region, x: region.x + Math.round(shift.x), y: region.y + Math.round(shift.y) }
}

/**
 * The part of `read` whose source — `there`, the read moved by the offset — lies on `surface`, in
 * `read`'s place; the whole of it where none does, a read wholly past the surface holding nothing
 * anywhere.
 */
function onSurface(there: Rect, read: Rect, surface: Size): Rect {
  const on = coveredBy(there, surface)
  if (on.width === 0 || on.height === 0) return read
  return { ...on, x: on.x - there.x + read.x, y: on.y - there.y + read.y }
}

/**
 * Whether the healing brush's source, `offset` from a press at `from`, lies wholly on the surface
 * there: the box its first dab's ring reads (`sourceRegion`). Off it, that read is held to the
 * surface's edge (`onSurface`) — the edge's last row smeared over the source, striped — or finds
 * nothing, and the stroke heals with no grain. Dabs after the first that run off keep that hold.
 */
function sourceFits(stroke: StrokeOf, from: Point, offset: Point): boolean {
  const shape = tipShapeOf(stroke)
  const box = dabBox(stroke, from, fringeOf(shape.spread))
  const { read } = healReadOf(stroke.target, from, box, ringOf(shape))
  const there = sourceRegion(stroke.target, offset, read)
  const on = coveredBy(there, stroke.target.surface.texture)
  return on.width === there.width && on.height === there.height
}

/** The way from `from` to `to` on `target`'s surface, a unit vector; none where they meet. */
function wayOf(target: BrushTarget, from: Point, to: Point): Point | null {
  const way = vectorBy(target.toSurface, { x: to.x - from.x, y: to.y - from.y })
  const length = Math.hypot(way.x, way.y)
  return length === 0 ? null : { x: way.x / length, y: way.y / length }
}

/**
 * The blur's or the sharpen's part of a stroke on `target`: its passes — straight on locked
 * transparency (`createRetouch`) — hung on the sprite they draw, and where that sprite takes what
 * it reworks: the blur reads it into a texture of its own, its last pass needing it beside what the
 * first made of it; the sharpen shows the surface itself.
 */
function reworkingOf(target: BrushTarget, effect: RetouchEffect): Reworking {
  const rework = createRetouch(effect, target.keepsAlpha, target.linear)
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
   * The healing brush's passes and the spot healing brush's, made at the first stroke of each and
   * kept from stroke to stroke, as the softener is: dusting a picture a click at a time made and
   * let go of them at every click.
   */
  private heals: { heal: Heal | null; spot: Heal | null } = { heal: null, spot: null }

  /**
   * Opens a stroke of `tool` on `target`, the hand at `from`, laid with `settings` — the hand's, or
   * a call's, which leaves the hand's untouched — the clone stamp and the healing brush reading
   * `offset` away, and its recording; or says why it cannot (`paintNoWebGL`, no renderer to lay
   * with; `paintBusy`, a stroke already under way — a second pointer pressed meanwhile opens none;
   * `sourceUnset`, a clone stamp or a healing brush with nowhere to read; `sourceOff`, the healing
   * brush's source off the surface — `sourceFits`). Its target's own refusals, the layer's, come
   * first (`aim`). The one rule the hand and a call are held to.
   */
  protected openStroke(
    target: BrushTarget,
    from: Point,
    tool: DabTool,
    settings: StrokeSettings,
    offset: Point | null,
  ): PaintRefusal | null {
    if (!this.app?.renderer) return 'paintNoWebGL'
    if (this.stroking) return 'paintBusy'
    if (takesSource(tool) && !offset) return 'sourceUnset'
    const opened = { target, toNext: dabSpacing(settings.brush.size), settings }
    if (tool === 'heal' && offset && !sourceFits({ ...opened, tool }, from, offset))
      return 'sourceOff'
    // Before the stroke is held: a recording that cannot open leaves nothing behind.
    this.beginPixels(target)
    const source = offset && { offset, at: { x: from.x + offset.x, y: from.y + offset.y } }
    this.stroking = isRetouch(tool)
      ? { ...opened, kind: 'rework', tool, rework: reworkingOf(target, tool) }
      : isHeal(tool)
        ? { ...opened, kind: 'heal', tool, heal: this.healingOf(target, tool, source) }
        : { ...opened, kind: 'lay', tool, ...this.layingOf(target, tool, settings, source) }
    return null
  }

  /**
   * The healing brushes' part of a stroke of `tool` on `target`: their passes, kept from stroke to
   * stroke and set for this one — straight on locked transparency — and for the healing brush,
   * reading from `source`, what reads the surface (`sourcingOf`): the spot healing brush's passes
   * read it themselves.
   */
  private healingOf(target: BrushTarget, tool: HealTool, source: Source | null): Healing {
    const spot = tool === 'spotHeal'
    const kept = spot ? this.heals.spot : this.heals.heal
    const heal = kept ?? createHeal(spot)
    this.heals = spot ? { ...this.heals, spot: heal } : { ...this.heals, heal }
    heal.start(target.surface.texture, target.keepsAlpha)
    const sourcing = !spot && source ? sourcingOf(target, source) : null
    return { heal, sourcing, first: null, last: null }
  }

  /**
   * What a stroke of the brush, the pencil, the eraser or the clone stamp holds: its coverage, laid
   * in its ink (`laidOn`) — fixed at the press, as Photoshop's — or, for the clone stamp, under the
   * copy it reads; the sprites a soft tip is stamped with; and the clone stamp's part.
   */
  private layingOf(
    target: BrushTarget,
    tool: Laying['tool'],
    { brush }: StrokeSettings,
    source: Source | null,
  ): Pick<Laying, 'buffer' | 'stamps' | 'clone'> {
    const clone = tool === 'clone' && source ? cloningOf(target, source) : null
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
    const source = sourceOf(stroke)
    if (source) source.at = { x: to.x + source.offset.x, y: to.y + source.offset.y }
    return this.dab(this.dabsThrough([from, to]))
  }

  /**
   * A new run of the stroke open — another subpath of a path stroked by call: its spacing counted
   * from its own first dab, as a press of the hand counts it, not from where the last run ended.
   */
  protected restartRun(): void {
    if (this.stroking) this.stroking.toNext = dabSpacing(this.stroking.settings.brush.size)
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
   * now, and for the healing brushes each healing it. Whether anything was written, told once for
   * them all; the screen is the caller's to draw — once a move by hand, once a stroke by call.
   */
  protected dab(points: readonly Point[]): boolean {
    const stroke = this.stroking
    const renderer = this.app?.renderer
    if (!stroke || !renderer || points.length === 0) return false
    const wrote =
      stroke.kind === 'lay'
        ? this.layAll(renderer, stroke, points)
        : stroke.kind === 'rework'
          ? this.reworkAll(renderer, stroke, points)
          : this.healAll(renderer, stroke, points)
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
        () => buffer.under(reached),
      )
    }
    // Every read before the first write: what the move lays is never its own source.
    for (const one of reached) this.takeCopy(renderer, stroke, clone, one, dabs)
    let wrote = false
    for (const one of reached) {
      this.cutCopy(renderer, stroke, clone, one)
      const laid = this.writeOn(
        target,
        [one.part],
        () => buffer.over([one]),
        () => buffer.under([one]),
      )
      if (laid) wrote = true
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
      const sprite = spriteAt(stamps, at, 'max')
      const corner = tipCorner(target, tip, point)
      sprite.texture = tip.texture
      sprite.position.set(corner.x, corner.y)
      sprite.alpha = brush.opacity
    }
    return stamps.layer
  }

  /**
   * The dab a stroke stamps, in the surface's own pixels — an ellipse on a stretched layer: a soft
   * one softened there, so its fringe counts surface pixels as a dab's box does; a hard one with an
   * edge of one texel (`smoothDisc`); the pencil's and the eraser's in whole texels (`wholeDisc`).
   * Drawn once for a shape, and the last `TIPS_KEPT` shapes kept, the latest used first: the hand's
   * next stroke with the same brush, or a call's beside it, draws none. The blur and the sharpen
   * weigh their dabs by it, hard or soft, and so do the healing brushes.
   */
  private tipFor(renderer: Renderer, stroke: Stroke): Tip {
    const shape = tipShapeOf(stroke)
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
    const drawn = textureOfPixels(pixels, { width, height }, 'rgba8unorm', 'premultiplied-alpha')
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
   * surface `offset` away (`sourceRegion`), read as the press found it — the tiles the stroke has
   * written laid over the read as the undo photographed them (`pressedOver`), as the healing brush
   * reads its source —; cut to the dabs' footprint (`footprint`: every pixel they touch at all) and
   * laid into the copy in place of what it held there. Read as it stood, a stroke running over its
   * own source cloned what it had just laid, and repeated it every offset along the way; read
   * again over the whole coverage at each move, the copy would take back what the stroke had just
   * laid there, smearing along the stroke.
   */
  private takeCopy(
    renderer: Renderer,
    stroke: Laying,
    clone: Cloning,
    { held, part }: Reached,
    dabs: Container,
  ): void {
    const { target, buffer } = stroke
    const shaping = (this.aside = workingFor(this.aside, part))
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
    const surface = target.surface.texture
    const reading = (this.reading = workingFor(this.reading, part, surface))
    clone.cut.texture = shaping.view
    const there = sourceRegion(target, clone.source.offset, part)
    this.pressedOver(clone.pressed, there, surface)
    readInto(renderer, clone.reader, there, reading.view)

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
    const surface = stroke.target.surface.texture
    const reading = (this.reading = workingFor(this.reading, reached.part, surface))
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
    const tuned = stroke.rework.rework.tune(stroke.settings.brush.size, scaleOn(stroke.target))
    return this.eachDab(renderer, stroke, points, (box, point, tip) =>
      this.reworkDab(renderer, stroke, box, point, tip, tuned),
    )
  }

  /**
   * `lay` run for each dab of a stroke that works dab by dab in place — the blur, the sharpen, the
   * healing brushes — with the box the dab covers and the stroke's tip, drawn once for them all.
   * Whether any wrote.
   */
  private eachDab(
    renderer: Renderer,
    stroke: Reworked | Healed,
    points: readonly Point[],
    lay: (box: Rect, point: Point, tip: Tip) => boolean,
  ): boolean {
    const tip = this.tipFor(renderer, stroke)
    const fringe = fringeOf(surfaceSpread(stroke))
    let wrote = false
    for (const point of points) if (lay(dabBox(stroke, point, fringe), point, tip)) wrote = true
    return wrote
  }

  /**
   * `sample` laid over `region` (surface pixels), where it shows: drawn in the document's space, as
   * every pass the selection cuts is — the map taken back out (`layDown`).
   */
  private layAt(target: BrushTarget, region: Rect, sample: Sprite): boolean {
    const shifted = compose(target.toDocument, shiftBy(region.x, region.y))
    sample.setFromMatrix(matrixOf(shifted, this.paintMatrix))
    return this.layDown(target, region, sample)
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
      const reading = (this.reading = workingFor(this.reading, read, surface))
      readInto(renderer, source.reader, read, reading.view)
      sample.texture = reading.view
      old = { texture: reading.texture, x: read.x, y: read.y }
    } else frameTo(source.view, read)

    const corner = tipCorner(target, tip, point)
    // Let go of once drawn: a tip or a read freed while a pass still holds it, Pixi warns of.
    return drawAimed(
      () => rework.weigh({ tip: tip.texture, corner, strength: settings.strength, read: old }),
      () => this.layAt(target, read, sample),
      rework.release,
    )
  }

  /**
   * Each dab of a healing brush, healing what lies under it NOW, as the blur reworks it: a spot
   * gone over again is healed again, from a ring that has healed around it. Each is given the
   * stroke's way from the dab before (`wayOf`) — none at the press — and the first is kept: it is
   * healed again as the stroke ends (`settleHeal`). The spot healing brush scores its patches at
   * the press, then once the stroke has a way (`anew`), and keeps its choice after that — see
   * `Heal.aim`. Whether any wrote.
   */
  private healAll(renderer: Renderer, stroke: Healed, points: readonly Point[]): boolean {
    const { heal } = stroke
    return this.eachDab(renderer, stroke, points, (box, point, tip) => {
      const along = heal.last && wayOf(stroke.target, heal.last, point)
      const anew = !heal.first?.along
      // The press's own way is the one to the dab after it.
      if (heal.first) heal.first.along ??= along
      else heal.first = { point, along }
      heal.last = point
      return this.healDab(renderer, stroke, box, point, tip, { along, ahead: along, anew })
    })
  }

  /**
   * What a stroke does as it ends whole, by its kind, as `dab` lays by it: the brush, the pencil,
   * the eraser, the clone stamp, the blur and the sharpen have laid all they lay; the healing
   * brushes heal their first dab again (`settleHeal`). Every stroke kept is settled, however it
   * ends — a release, a tool changed, a pan — at the cost of one dab: the dab a stroke starts with
   * is the one it is seen by. Not run for one a dab broke off: settling could throw in turn, and
   * hide the error that broke it. The screen is the caller's to draw.
   */
  protected finishStroke(): void {
    const stroke = this.stroking
    if (stroke?.kind === 'heal') this.settleHeal(stroke)
  }

  /**
   * The first dab of a healing stroke healed again as it ends, now that the stroke's way there is
   * known and the dabs after it have healed what lay ahead: the whole ring read, and the spot
   * healing brush's patch ahead on that way never taken. Pressed on a scratch, the press read the
   * scratch on its ring and laid its tone; every other dab was healed over by the dabs after it,
   * and the last left out the arc ahead, where a stroke stopped short of the flaw's end — or a
   * call's stroke split in two — still finds it. A dab alone, a click, has no way: nothing is
   * healed again.
   */
  private settleHeal(stroke: Healed): void {
    const renderer = this.app?.renderer
    const first = stroke.heal.first
    const along = first?.along
    if (!renderer || !first || !along) return
    const wrote = this.eachDab(renderer, stroke, [first.point], (box, point, tip) =>
      this.healDab(renderer, stroke, box, point, tip, { along, ahead: null, anew: false }),
    )
    if (wrote) this.wrote(stroke.target.key)
  }

  /**
   * One dab of a healing brush, IN PLACE of what it covers (`healFilter.ts`): the box around its
   * ring read into what strokes read into (`healReadOf`), with its source — the healing brush's
   * read the offset away (`sourceRegion`) into a texture beside, as the press found it
   * (`pressedOver`); the spot healing brush's patch laid past the box in the same read
   * (`Heal.aim`, scored again when `anew`) — then the dab's own box alone drawn through the
   * repair, which lays `mix(old, healed, k)` there, k the tip at full strength — the stroke's way
   * (`along`) and the way ahead, whose arc of the ring it leaves out, as `way` says. Only that box
   * is written, and kept by the undo.
   */
  private healDab(
    renderer: Renderer,
    stroke: Healed,
    box: Rect,
    point: Point,
    tip: Tip,
    way: { along: Point | null; ahead: Point | null; anew: boolean },
  ): boolean {
    const { target } = stroke
    const { heal, sourcing } = stroke.heal
    const surface = target.surface.texture
    const ring = ringOf(tip.shape)
    heal.tune(ring)
    const { frame, centre, read } = healReadOf(target, point, box, ring)
    if (frame.width === 0 || frame.height === 0) return false

    // The spot healing brush's patch is laid beside the box, in the same read — in the surface's
    // format: a float picture's light never passes through bytes.
    const reading = (this.reading = workingFor(
      this.reading,
      sourcing ? read : besideOf(read),
      surface,
    ))
    let sourced = null
    if (sourcing) {
      const { source, reader, pressed } = sourcing
      pressed.layer.removeChildren()
      readInto(renderer, reader, read, reading.view)
      const aside = (this.aside = workingFor(this.aside, read, surface))
      const there = sourceRegion(target, source.offset, read)
      this.pressedOver(pressed, there, surface)
      readInto(renderer, reader, there, aside.view)
      sourced = { texture: aside.texture, box: onSurface(there, read, surface) }
    }
    const corner = tipCorner(target, tip, point)
    const dab = { tip: tip.texture, corner, centre, along: way.along, ahead: way.ahead }
    const readOf = { texture: reading.texture, view: reading.view, box: read }
    // Let go of once drawn: a tip or a read freed while a pass still holds it, Pixi warns of.
    return drawAimed(
      () => {
        heal.aim(renderer, { ...dab, read: readOf, source: sourced }, way.anew)
        // The pass draws the dab's box alone, where it writes: what it reads around lies in
        // `reading`.
        frameTo(reading.view, { ...frame, x: frame.x - read.x, y: frame.y - read.y })
        heal.sample.texture = reading.view
      },
      () => this.layAt(target, frame, heal.sample),
      heal.release,
    )
  }

  /**
   * The tiles the stroke has written that `region` reaches, laid over its read as the press found
   * them — what the undo photographed of each (`PixelPatches.before`): the clone stamp and the
   * healing brush take their source as it was, never what the stroke itself laid there, as GIMP's
   * do. Its offset along the stroke and shorter than it, a brush read its own dabs again, edges and
   * all — a repeat, or an arc, every offset. No copy of the surface: the undo took those already.
   */
  private pressedOver(pressed: Sprites, region: Rect, surface: Size): void {
    pressed.layer.removeChildren()
    let shown = 0
    for (const tile of tilesCovering(region, surface)) {
      const before = this.patches?.before(tile)
      if (!before) continue
      const sprite = spriteAt(pressed, shown, REPLACING)
      sprite.texture = before
      sprite.position.set(tile.x - region.x, tile.y - region.y)
      shown += 1
    }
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
      dropSprites(stroke.stamps, node)
      if (stroke.clone) {
        const { reader, pressed, cut, take, erased, added, shown } = stroke.clone
        dropReader(reader)
        dropSprites(pressed, node)
        for (const held of [cut, take, erased, added, shown]) held.destroy(node)
      }
    } else if (stroke.kind === 'rework') {
      const { sample, source, rework } = stroke.rework
      sample.destroy(node)
      if (source.kind === 'read') dropReader(source.reader)
      else source.view.destroy()
      for (const filter of rework.filters) filter.destroy()
    } else {
      const { sourcing, heal } = stroke.heal
      // The passes are kept for the next stroke; what they showed may not be.
      heal.sample.texture = Texture.EMPTY
      if (sourcing) {
        dropReader(sourcing.reader)
        dropSprites(sourcing.pressed, node)
      }
    }
    // Once nothing shows them any more: a soft 512 on a layer shown at a quarter is 24 MiB a tip.
    this.reading = keptSmall(this.reading)
    this.aside = keptSmall(this.aside)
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
    dropWorking(this.aside)
    this.aside = null
    this.spares.release()
    this.disc.destroy()
    // The passes are not the nodes' to free: they are held here, and a destroyed Graphics takes
    // only what it made itself.
    for (const pass of [...this.softener, ...this.footprint.filters]) pass.destroy()
    this.footprint.destroy()
    for (const heal of [this.heals.heal, this.heals.spot]) heal?.destroy()
    this.heals = { heal: null, spot: null }
  }
}
