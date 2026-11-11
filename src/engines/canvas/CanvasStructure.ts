import { type Container, FillGradient, Graphics, Sprite, type Texture } from 'pixi.js'
import { newId } from '@/helpers/ids'
import {
  blendOf,
  inkOn,
  laidOn,
  type BrushTarget,
  type HeldPicture,
  type Ink,
  type LayerSurface,
  type PaintSurface,
} from './canvasEngineSupport1'
import { WHITE, type Rect } from './canvasState'
import { sameSize, type Point, type Size } from '../core/geometry'
import {
  gradientPixels,
  gradientSheet,
  reflectedLine,
  type GradientInk,
  type GradientKind,
} from './gradient'
import { selectionBounds } from './canvasSelection'
import { mapRect, NO_MAP, shiftBy } from './layerSpace'
import type { Carries } from './reframe'
import { gridOver } from './selectionOps'
import { grownBy } from './tiles'
import { fillRegions } from './shapeGeometry'
import { contourBounds, type Contour } from './vectorPath'
import { copyOf } from './canvasEngineSupport2'
import { holdOnCard, stepOrder, weighCard, type Holding } from './cardBudget'
import { inkPass } from './inkFilter'
import { colourOf, linearRgbOf } from '@shared/domain/color'
import { textureOfPixels, weightOf } from './surfaceFormat'
import type { PaintRefusal } from './paintRule'
import { maskKey } from './compositor'
import { paintPixelsId } from './commands'
import { CanvasPicking } from './CanvasPicking'

/**
 * What an edit kept, for the history entry `owner` names: each surface's copy, and the very
 * surfaces of the layers it took off the stack (`departing`), handed over as they leave.
 */
type Kept = {
  owner: string
  /** Each copy, with whether its surface held its layer's own pixels (`fromDocument`). */
  copies: Map<string, HeldPicture>
  /** The layers and masks the edit takes off the stack, whose surfaces it holds once they leave. */
  departing: ReadonlySet<string>
  /** Those surfaces, as they left: the undo hands each back whole to the layer it comes back as. */
  surfaces: Map<string, LayerSurface>
  /** Its step's place among the steps of every picture (`stepOrder`): the oldest go first. */
  order: number
}

/** What a fill or a gradient lays (`flood`), and how what it holds is let go once laid. */
type Sheet = { sheet: Container; drop: () => void }

/** What a keep weighs on the card, its copies and the surfaces it was handed alike. */
const weightOfKeep = ({ copies, surfaces }: Kept): number =>
  [
    ...[...copies.values()].map(({ picture }) => picture),
    ...[...surfaces.values()].map(surface => surface.texture),
  ].reduce((sum, texture) => sum + weightOf(texture), 0)

/**
 * The editor's addition to ADS's engine: the pixel half of the edits that change the stack's
 * structure — a merge, a flatten, a duplicate, a crop, a canvas resized, a layer deleted — so that
 * each one is ONE undo step that gives the pixels back. ADS ran the pixel half before the command
 * and never undid it: ⌘Z after a crop gave the frame back and lost what it cut, a merge undone left
 * the lower layer merged.
 *
 * The commands keep the surfaces they are about to change (`keepSurfaces`), and the layers they
 * take off the stack hand theirs over as they leave (`hold`); the revert pours them back
 * (`restoreSurfaces`). Everything every picture holds for its undo is weighed against one budget of
 * the card, synchronously, as each step ends (`cardBudget.ts`): past it, the oldest go, and the
 * command that cannot pour its pixels back then says so (`false`) — the history stops there,
 * honestly, rather than giving layers back empty.
 */
export abstract class CanvasStructure extends CanvasPicking {
  /** The surfaces each structural edit kept; how old each is, is its `order`. */
  private readonly keeps = new Map<string, Kept>()
  /** How many holds of a step are open (`holdStep`): one entry being applied or reverted. */
  private stepsOpen = 0
  /**
   * Whether the step open changes what the card weighs — it kept something, or stopped sparing
   * what the last one kept: weighed as it ends then, never for a drag's moves that keep nothing.
   */
  private weighOwed = false
  /**
   * What the last step kept — every part of one entry —, spared until the next step starts
   * (`holdStep`): its own rollback, or the ⌘Z right after it, pours it back at once. Moved by a
   * later part of the same step, an earlier part's copies were gone for that rollback. One step
   * only: a jump across ten crops spared them all, gigabytes kept on the card.
   */
  private readonly taking = new Set<string>()
  /** Lets go of this picture's place in the card's budget (`holdOnCard`), once it has one. */
  private offCard: (() => void) | null = null

  /**
   * Copies the surfaces of `layerIds` (null: every surface, masks included) for the history entry
   * `owner`, and returns the token that pours them back — the surfaces of `departing`, the layers
   * and masks the entry takes off the stack, held under it too as they leave. Null with no
   * renderer, where nothing would ever need pouring back.
   */
  keepSurfaces(
    layerIds: readonly string[] | null,
    owner: string,
    departing: readonly string[] = [],
  ): string | null {
    if (!this.app?.renderer) return null
    // Kept outside any step, it is a step of its own.
    const release = this.holdStep()
    try {
      return this.keepInStep(layerIds, owner, departing)
    } finally {
      release()
    }
  }

  /**
   * Lets go of what the history entries `ids` hold on the GPU — a structural edit's kept surfaces,
   * a stroke's tiles: they left the history without being undone (Discard History, the step limit,
   * a step forgotten) and nothing will pour them back. What they asked of pixels not in yet is
   * still done, as the steps stand, but keeps nothing for them (`afterPixels`).
   */
  releaseSteps(ids: readonly string[]): void {
    const leaving = new Set(ids)
    for (const [token, kept] of this.keeps) if (leaving.has(kept.owner)) this.dropKeep(token, kept)
    this.patches?.release(patchId => leaving.has(paintPixelsId(patchId)))
    for (const waiting of this.awaitingPixels.values())
      for (const asked of waiting)
        if (asked.owner !== null && leaving.has(asked.owner)) asked.owner = null
  }

  /**
   * The copies of `keepSurfaces`, kept with the step under way — none open, with the last one:
   * spared with what that step kept, never a step of its own, which would stop sparing it. What a
   * step asked for runs in it (`shiftMask` holds one); what runs later — once its pixels land,
   * the stage reconciled — joins the last step so (`afterPixels`): starting a step there, it let
   * the newest step's copies go past the budget, a crop's, which its ⌘Z then could not pour back.
   */
  private keepInStep(
    layerIds: readonly string[] | null,
    owner: string,
    departing: readonly string[] = [],
    order?: number,
  ): string | null {
    const renderer = this.app?.renderer
    if (!renderer) return null
    const copies: Kept['copies'] = new Map()
    for (const key of layerIds ?? [...this.surfaces.keys()]) {
      const surface = this.surfaces.get(key)
      if (surface)
        copies.set(key, {
          picture: copyOf(renderer, surface.texture),
          claimed: surface.fromDocument,
        })
    }
    const token = newId()
    this.keeps.set(token, {
      owner,
      copies,
      departing: new Set(departing),
      surfaces: new Map(),
      order: order ?? stepOrder(),
    })
    // A copy weighed in an older step's place is not the last step's to spare: spared, it pushed
    // out the newer steps' copies at once, and went with them one step later.
    if (order === undefined) this.taking.add(token)
    // Weighed as the step ends; none open, at once.
    if (this.stepsOpen === 0) this.weigh()
    else this.weighOwed = true
    return token
  }

  /**
   * The copy of surface `key` the history entry `owner` keeps, while it is held — kept now when it
   * has none and `order` is given, weighed in that place among the card's steps (`keepInStep`).
   */
  protected keptBy(owner: string, key: string, order?: number): Texture | null {
    for (const kept of this.keeps.values())
      if (kept.owner === owner) return kept.copies.get(key)?.picture ?? null
    if (order === undefined || this.keepInStep([key], owner, [], order) === null) return null
    return this.keptBy(owner, key)
  }

  /** Whether the surfaces kept under `token` are still there to pour back (`restoreSurfaces`). */
  holdsSurfaces(token: string): boolean {
    return this.app !== null && this.keeps.has(token)
  }

  /**
   * Pours the surfaces kept under `token` back, each at the size it was kept at — a crop undone
   * grows its surfaces back before the state that says so arrives, and the `apply` that follows
   * finds them already the right size. A layer not on the stage yet (an undo puts it back) gets
   * its pixels the moment its surface is built. `false` when they are gone.
   */
  restoreSurfaces(token: string): boolean {
    const kept = this.keeps.get(token)
    if (!this.app?.renderer || !kept) return false
    // Poured back once: a redo keeps afresh, and a dead keep left here would push live ones out.
    this.keeps.delete(token)
    for (const [key, held] of kept.copies) {
      // Handed over rather than copied: nothing else holds this copy now. A surface there takes
      // it at once, at its size; one coming back takes it the moment it is built — claimed as the
      // surface it was copied from was, or a placed layer's picture was drawn over it.
      this.dropPending(key)
      this.pendingPictures.set(key, held)
      // A caption or a shape coming back is drawn again from its own properties: poured, its copy
      // let its box go (`pixelsWritten`), and its drawing, unchanged since, would not set it again.
      this.drawings.delete(key)
      const surface = this.surfaces.get(key)
      if (!surface) continue
      if (!sameSize(surface.texture, held.picture)) this.retexture(key, surface, held.picture)
      this.pourPending(key, surface)
    }
    // Handed back whole, held for the layer the stack about to come brings back (`takeHeld`): no
    // copy, the very surface the mask or the layer left with. All at one order, the newest: the
    // card weighed before the stack comes spares them together — each at its own, the newest alone
    // was, and an undo past the budget gave the older layers back empty.
    const order = stepOrder()
    for (const [key, surface] of kept.surfaces) super.hold(key, surface, order)
    // Drawn once the store hands the engine the stack the step returns.
    return true
  }

  dispose(): void {
    this.offCard?.()
    this.offCard = null
    for (const [token, kept] of this.keeps) this.dropKeep(token, kept)
    super.dispose()
  }

  /**
   * Holds a step open — an entry's apply or revert — until the release it returns: what it keeps
   * is spared by the budget until the next step starts. Held again from inside (a part of a held
   * entry), it is still one step. Let go, the card is weighed (`weighCard`) if the step changed what
   * it weighs (`weighOwed`): one step heavier than the whole budget stays while it is the newest,
   * and the steps under it go.
   */
  holdStep(): () => void {
    // A step starts: the one before it is no longer spared — what the card weighs then changes.
    if (this.stepsOpen === 0) {
      this.weighOwed = this.taking.size > 0
      this.taking.clear()
    }
    this.stepsOpen += 1
    return () => {
      this.stepsOpen -= 1
      if (this.stepsOpen === 0 && this.weighOwed) this.weigh()
    }
  }

  /**
   * A departed surface held for the undo that may bring its layer back: handed to the newest keep
   * that took its layer off the stack (`departing`) — its undo then gives the pixels back, or stops
   * honestly once the keep is gone —, else held as any departed surface, in the same budget.
   */
  protected override hold(key: string, surface: LayerSurface): void {
    const keep = [...this.keeps.values()]
      .reverse()
      .find(kept => kept.departing.has(key) && !kept.copies.has(key) && !kept.surfaces.has(key))
    if (keep) keep.surfaces.set(key, surface)
    else super.hold(key, surface)
    this.weigh()
  }

  /** Weighs the card with every picture's holdings, this one's among them (`holdOnCard`). */
  private weigh(): void {
    this.offCard ??= holdOnCard(() => this.holdings())
    weighCard()
  }

  /**
   * What this picture holds for its undo, as the card's budget weighs it: its keeps, and the
   * departed surfaces no keep took. The newest stays whatever it weighs — every surface one undo
   * poured back with it (`restoreSurfaces`) —, and every part of the last step (`taking`); a keep
   * goes with every older one (`loseFrom`).
   */
  private holdings(): Holding[] {
    const orders = [...this.keeps.values(), ...this.departed.values()].map(held => held.order)
    const newest = Math.max(0, ...orders)
    const keeps = [...this.keeps].map(([token, kept]) => ({
      order: kept.order,
      bytes: weightOfKeep(kept),
      spared: kept.order === newest || this.taking.has(token),
      lose: () => this.loseFrom(token),
    }))
    const held = [...this.departed].map(([key, { surface, order }]) => ({
      order,
      bytes: weightOf(surface.texture),
      spared: order === newest,
      lose: () => this.dropHeld(key),
    }))
    return [...keeps, ...held]
  }

  /**
   * Lets go of the keep `token` and of every older one of this picture: undo stops at its step,
   * and the steps under it can never be reached again — kept, they only held memory. Older by
   * `order`, not by insertion: a copy kept once its pixels land comes in after newer steps' and
   * takes the place of the step that asked, and losing it took a later crop's copies with it.
   */
  private loseFrom(token: string): void {
    const lost = this.keeps.get(token)
    // Let go already: nothing older is to go for it.
    if (!lost) return
    for (const [held, kept] of this.keeps) if (kept.order <= lost.order) this.dropKeep(held, kept)
  }

  /** Lets go of a keep: its copies, and the surfaces it was handed. */
  private dropKeep(token: string, kept: Kept): void {
    for (const { picture } of kept.copies.values()) picture.destroy(true)
    for (const surface of kept.surfaces.values()) this.drop(surface)
    this.keeps.delete(token)
    this.taking.delete(token)
  }

  /**
   * Gives the layer `targetId`, about to be born as a duplicate of `sourceId`, a copy of its
   * pixels and of its mask's — each poured in when its surface is built, as a flatten's picture
   * is. Without the mask's, the copy claimed a mask and showed a blank one, and a save wrote it.
   * The copy carries the source's claim (`pendingPictures`): a duplicate of a placed layer keeps
   * its `source`, which was drawn again over the copied pixels; one made while the original was
   * still decoding draws the picture itself. Its box is read off the copied pixels once poured
   * (`pixelsWritten`). A source whose saved pixels are still on their way is blank, its claim
   * already made: the copy is handed those bytes to decode itself, else it stayed blank for good.
   */
  copyInto(sourceId: string, targetId: string): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    const pairs: readonly [from: string, to: string][] = [
      [sourceId, targetId],
      [maskKey(sourceId), maskKey(targetId)],
    ]
    for (const [from, to] of pairs) {
      const saved = this.incomingBytes.get(from)
      if (saved) {
        this.dropPending(to)
        this.incomingBytes.set(to, { bytes: saved.bytes, loading: false })
        continue
      }
      const source = this.surfaces.get(from)
      if (!source) continue
      this.dropPending(to)
      this.pendingPictures.set(to, {
        picture: copyOf(renderer, source.texture),
        claimed: source.fromDocument,
      })
    }
  }

  /**
   * Lets go of what is held for these layers and their masks — a picture waiting for them
   * (`copyInto`), a surface left when they went: the step that brought them was not done, and they
   * will not come back. Held, a copy's surface ate the room real undos are kept in.
   */
  dropPictures(layerIds: readonly string[]): void {
    for (const key of layerIds.flatMap(id => [id, maskKey(id)])) {
      this.dropPending(key)
      this.dropHeld(key)
    }
  }

  /**
   * Recuts every surface to `rect` — the pixel half of a crop, each surface where `carries` says
   * its visible part lies. The marquee goes: it is placed in a document the crop moves the picture
   * under, and would stencil the wrong pixels.
   */
  cropSurfaces(rect: Rect, carries: Carries): void {
    this.dropCrop()
    this.publishSelection(null)
    this.recutSurfaces(rect, carries)
  }

  /**
   * Every surface recut to the size of `frame`, a rectangle of the document as it stands: each
   * one as `carries` says, one it does not name at the frame's corner. Before the command that
   * reports the new frame, so `resurface` then finds them at that size — a crop, a canvas resized.
   */
  recutSurfaces(frame: Rect, carries: Carries): void {
    const corner = shiftBy(-frame.x, -frame.y)
    this.resurface({ width: frame.width, height: frame.height }, key => carries.get(key) ?? corner)
  }

  /**
   * Every surface drawn again at `size`, its pixels resampled — Image size. Before the command
   * that reports the new size, as a crop recuts first: `resurface` then finds them at that size.
   */
  resampleSurfaces(size: Size): void {
    this.dropCrop()
    this.publishSelection(null)
    this.resurface(size, (_, old) => ({
      ...NO_MAP,
      a: size.width / old.width,
      d: size.height / old.height,
    }))
  }

  /**
   * Fills a layer edge to edge — or the selection, when there is one — with `color`, or clears it
   * back to transparency with `null`: the bucket, by hand or by call. On the layer `layerId` names,
   * its pixels unless `surface` names its mask; null, on the armed one where the brush aims. A
   * mask takes the colour's grey, and a clear the background's; a layer whose transparency is
   * locked, a clear the background colour (`laidOn`). One history entry. Why nothing was filled,
   * or null when it was.
   */
  fillLayer(
    layerId: string | null,
    color: number | null,
    surface: PaintSurface = 'pixels',
  ): PaintRefusal | null {
    const frame = this.documentRect()
    if (!frame || this.gesture.kind !== 'none') return 'paintBusy'
    const target = this.aimedAt(layerId, surface, () => this.aim())
    if (typeof target === 'string') return target
    const ink = laidOn(target, color, this.background)
    const sheet = new Graphics()
    sheet.rect(frame.x, frame.y, frame.width, frame.height).fill({ color: ink.color })
    this.flood(target, frame, { sheet, drop: () => sheet.destroy() }, ink)
    return null
  }

  /**
   * Fills the inside of a path on a layer, as Photoshop's Fill Path: every contour closed, one
   * inside another a hole (`fillRegions`), cut to the selection when there is one — aimed and
   * inked as `fillLayer` is, `color` null taking colour away as the eraser does. `contours` in
   * document units. One history entry; why nothing was laid, or null.
   */
  fillPath(
    layerId: string | null,
    contours: readonly Contour[],
    color: number | null,
    surface: PaintSurface = 'pixels',
  ): PaintRefusal | null {
    const frame = this.documentRect()
    if (!frame || this.gesture.kind !== 'none') return 'paintBusy'
    const target = this.aimedAt(layerId, surface, () => this.aim())
    if (typeof target === 'string') return target
    const box = contourBounds(contours)
    if (!box) return null
    const ink = laidOn(target, color, this.background)
    const sheet = new Graphics()
    fillRegions(sheet, contours, ink.color)
    this.flood(target, frame, { sheet, drop: () => sheet.destroy() }, ink, box)
    return null
  }

  /**
   * Lays a gradient over a layer — over the selection only, when there is one: `ink.from` at
   * `line.from` to `ink.to` at `line.to`, each held flat past its end, at `ink.opacity` over what
   * the layer holds; linear unless `line.kind` names another (`GradientKind`). The gradient tool's
   * release, or a call, aimed as `fillLayer` is, in the colours' greys on a mask. One history
   * entry; a line of no length lays nothing. Why nothing was laid, or null.
   */
  gradientLayer(
    layerId: string | null,
    line: { from: Point; to: Point; kind?: GradientKind },
    ink: GradientInk,
    surface: PaintSurface = 'pixels',
  ): PaintRefusal | null {
    const frame = this.documentRect()
    if (!frame || this.gesture.kind !== 'none') return 'paintBusy'
    const target = this.aimedAt(layerId, surface, () => this.aim())
    if (typeof target === 'string') return target
    if (line.from.x === line.to.x && line.from.y === line.to.y) return null
    // On a float picture's pixels, a ramp from white to black the pass lays the light of in floats.
    const light = target.linear && target.paints === 'pixels'
    const colours = light
      ? { from: WHITE, to: 0x000000, opacity: ink.opacity }
      : {
          from: inkOn(target.paints, ink.from),
          to: inkOn(target.paints, ink.to),
          opacity: ink.opacity,
        }
    const kind = line.kind ?? 'linear'
    const laid =
      kind === 'linear' || kind === 'reflected'
        ? linearSheet(frame, line, colours, kind)
        : this.gradientPicture(frame, { ...line, kind }, colours)
    if (!laid) return null
    const ends = light ? [ink.from, ink.to].map(end => linearRgbOf(colourOf(end))) : null
    this.flood(target, frame, laid, {
      blend: blendOf(target),
      light: ends?.[0] ?? null,
      to: ends?.[1],
    })
    return null
  }

  /**
   * A radial, angle or diamond gradient, which Pixi has no fill for: its pixels worked out over the
   * part of the picture it can land on — the selection's box, or the whole — in whole pixels, as
   * the selections' cells are (`gridOver`), and laid as a picture over that part.
   */
  private gradientPicture(
    frame: Rect,
    line: { from: Point; to: Point; kind: GradientKind },
    colours: GradientInk,
  ): Sheet | null {
    const area = gridOver(selectionBounds(this.selection) ?? frame, frame)
    if (!area) return null
    const resource = gradientPixels(line.kind, line, colours, area, area)
    const sheet = new Sprite(
      textureOfPixels(resource, area, 'rgba8unorm', 'premultiply-alpha-on-upload'),
    )
    sheet.position.set(area.x, area.y)
    sheet.alpha = colours.opacity
    return { sheet, drop: () => sheet.destroy({ texture: true, textureSource: true }) }
  }

  /** The gradient tool let go: as the bar sets it, where the brush aims. */
  protected commitGradient(from: Point, to: Point): void {
    this.overlay.invalidate()
    const { kind, reverse } = this.gradient
    const [first, second] = reverse
      ? [this.background, this.brush.color]
      : [this.brush.color, this.background]
    const ink = { from: first, to: second, opacity: this.brush.opacity }
    this.gradientLayer(null, { from, to, kind }, ink)
  }

  /**
   * One sheet over the whole document, cut to the selection, laid in one pass as one history entry:
   * the tiles under `within` — where the sheet draws — or the selection's box, or the document's,
   * are kept for the undo. The sheet is laid in `ink` (`inked`) — on locked transparency, atop:
   * its colour at each pixel's own alpha — and dropped once laid.
   */
  private flood(
    target: BrushTarget,
    frame: Rect,
    sheet: Sheet,
    ink: SheetInk,
    within?: Rect,
  ): void {
    const laid = inked(sheet, ink)
    this.beginPixels(target)
    // Closed even when the pass throws: left open, the next gesture's opening would throw away
    // what this one had already written, and the undo of it.
    try {
      const box = within ?? selectionBounds(this.selection) ?? frame
      if (!this.layDown(target, grownBy(mapRect(target.toSurface, box), 1), laid.sheet)) return
      this.wrote(target.key)
      this.render()
    } finally {
      laid.drop()
      this.endPixels()
    }
  }
}

/**
 * How a sheet is laid: in `blend`, and on a float picture's pixels in its `light` (`Ink.light`) —
 * a ramp's black as `to`.
 */
type SheetInk = Pick<Ink, 'blend' | 'light'> & { to?: readonly number[] }

/**
 * `laid` laid in `blend` — through `inkPass`, in floats, when it has `light` (white laid as it, a
 * ramp's black as `to`), the pass then laying in that blend and dropped with the sheet.
 */
function inked(laid: Sheet, { blend, light, to }: SheetInk): Sheet {
  if (!light) {
    laid.sheet.blendMode = blend
    return laid
  }
  const pass = inkPass(light, blend, to)
  laid.sheet.filters = [pass]
  return {
    sheet: laid.sheet,
    drop: () => {
      laid.drop()
      pass.destroy()
    },
  }
}

/**
 * A linear or reflected gradient as Pixi lays it, over the whole document: a reflected one is a
 * linear one from the mirror of its end, its stops second, first, second (`reflectedLine`).
 */
function linearSheet(
  frame: Rect,
  line: { from: Point; to: Point },
  colours: GradientInk,
  kind: 'linear' | 'reflected',
): Sheet | null {
  const run = kind === 'reflected' ? reflectedLine(line.from, line.to) : line
  const laid = gradientSheet(frame, run.from, run.to)
  if (!laid) return null
  const colorStops =
    kind === 'reflected'
      ? [
          { offset: 0, color: colours.to },
          { offset: 0.5, color: colours.from },
          { offset: 1, color: colours.to },
        ]
      : [
          { offset: 0, color: colours.from },
          { offset: 1, color: colours.to },
        ]
  const gradient = new FillGradient({
    type: 'linear',
    start: laid.start,
    end: laid.end,
    colorStops,
    // In the sheet's own units, which are the document's: `local` would stretch it to the rect.
    textureSpace: 'global',
  })
  const sheet = new Graphics()
  if (laid.mirrored) sheet.scale.set(1, -1)
  const { x, y, width, height } = laid.rect
  sheet.rect(x, y, width, height)
  sheet.fill({ fill: gradient, alpha: colours.opacity })
  return {
    sheet,
    drop: () => {
      sheet.destroy()
      gradient.destroy()
    },
  }
}
