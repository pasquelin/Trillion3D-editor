import {
  type Container,
  type Renderer,
  FillGradient,
  Graphics,
  type RenderTexture,
  Sprite,
} from 'pixi.js'
import { newId } from '@/helpers/ids'
import {
  blendOf,
  inkOn,
  laidOn,
  type BrushTarget,
  type Ink,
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
import { coveredBy, grownBy } from './tiles'
import { fillRegions } from './shapeGeometry'
import { contourBounds, type Contour } from './vectorPath'
import { copyOf, DEPARTED_BUDGET } from './canvasEngineSupport2'
import {
  backOnCard,
  enterPage,
  heldInPage,
  leavePage,
  roomInPage,
  spillsOn,
  stepOrder,
  type HeldPixels,
} from './spill'
import { whenIdle } from '@/helpers/idle'
import { inkPass } from './inkFilter'
import { colourOf, linearRgbOf } from '@shared/domain/color'
import { BYTES, formatOf, textureOfPixels, weightOf } from './surfaceFormat'
import type { PaintRefusal } from './paintRule'
import { maskKey } from './compositor'
import { paintPixelsId } from './commands'
import { CanvasPicking } from './CanvasPicking'

/**
 * What an edit kept: each surface's copy — on the card, or moved off it into the page's memory
 * (`spill`) —, and where each picture sat in its surface — a crop moves them, and the grips of a
 * picture layer follow those rects — for the history entry `owner` names.
 */
type Kept = {
  owner: string
  surfaces:
    | { on: 'card'; copies: Map<string, RenderTexture> }
    | { on: 'page'; held: Map<string, HeldPixels> }
  contents: Map<string, Rect>
  /** What it weighs, on the card or in the page alike: summed once, as it is kept (`weightOf`). */
  bytes: number
  /** Its step's place among the steps of every picture (`stepOrder`): the page lets the oldest go. */
  order: number
}

/**
 * How long the copies may stay over the card's budget while the page is busy, in ms: past it, one
 * is read whatever time the page has left — and where it has no idle callback, how long it waits.
 */
const IDLE_LIMIT = 500

/**
 * What reading a copy back off the card takes: a mebibyte a millisecond, a third slower than the
 * bench's M2 Max (80 MiB in 58 ms) — an idle moment shorter than that is left to the page.
 */
const READ_PER_MS = 1024 * 1024

/** What a fill or a gradient lays (`flood`), and how what it holds is let go once laid. */
type Sheet = { sheet: Container; drop: () => void }

/** Whether a keep's copies on the card are all bytes: what the page can hold of them. */
const inBytes = ({ surfaces }: Kept): boolean =>
  surfaces.on !== 'card' || [...surfaces.copies.values()].every(copy => formatOf(copy) === BYTES)

/**
 * The editor's addition to ADS's engine: the pixel half of the edits that change the stack's
 * structure — a merge, a flatten, a duplicate, a crop, a canvas resized — so that each one is ONE
 * undo step that gives the pixels back. ADS ran the pixel half before the command and never undid
 * it: ⌘Z after a crop gave the frame back and lost what it cut, a merge undone left the lower
 * layer merged.
 *
 * The commands keep the surfaces they are about to change (`keepSurfaces`) and pour them back on
 * undo (`restoreSurfaces`). What is kept on the card is bounded like the layers held for an undo
 * (`DEPARTED_BUDGET`): past it, once the page is idle (`settleKeeps`), the oldest keeps are read
 * into the page's memory (`spill.ts`), one pool for every open picture with a budget of its own,
 * and only past that do the oldest go — the command that cannot pour its pixels back then says so
 * (`false`). One crop of a 2048² picture of five layers already weighs more than the card's
 * budget: with it alone, only the last crop came undone.
 */
export abstract class CanvasStructure extends CanvasPicking {
  /** The surfaces each structural edit kept, oldest first — a `Map` keeps insertion order. */
  private readonly keeps = new Map<string, Kept>()
  /** Cancels the weighing asked for (`settleLater`), or null while none is. */
  private settling: (() => void) | null = null
  /** When the weighing still owed was first asked for (`settleLater`), or null while none is. */
  private owedSince: number | null = null
  /** A step was let go since the page last turned: the next one, so soon, is a jump's (`weigh`). */
  private inARow = false
  /** How many holds of a step are open (`holdStep`): one entry being applied or reverted. */
  private stepsOpen = 0
  /**
   * What the last step kept — every part of one entry —, spared on the card until the next step
   * starts (`holdStep`): its own rollback, or the ⌘Z right after it, pours it back at once. Moved
   * by a later part of the same step, an earlier part's copies were gone for that rollback. One step
   * only: a jump across ten crops of a large picture spared them all, gigabytes kept on the card.
   */
  private readonly taking = new Set<string>()

  /**
   * Copies the surfaces of `layerIds` (null: every surface, masks included) for the history entry
   * `owner`, and returns the token that pours them back. Null with no renderer, where nothing
   * would ever need pouring back.
   */
  keepSurfaces(layerIds: readonly string[] | null, owner: string): string | null {
    const renderer = this.app?.renderer
    if (!renderer) return null
    const copies = new Map<string, RenderTexture>()
    const keys = layerIds ?? [...this.surfaces.keys()]
    let bytes = 0
    for (const key of keys) {
      const surface = this.surfaces.get(key)
      if (!surface) continue
      const copy = copyOf(renderer, surface.texture)
      copies.set(key, copy)
      bytes += weightOf(copy)
    }
    const token = newId()
    this.keeps.set(token, {
      owner,
      surfaces: { on: 'card', copies },
      contents: new Map(this.contents),
      bytes,
      order: stepOrder(),
    })
    // Kept outside any step, it is a step of its own.
    const release = this.holdStep()
    this.taking.add(token)
    release()
    return token
  }

  /**
   * Lets go of what the history entries `ids` hold on the GPU — a structural edit's kept surfaces,
   * a stroke's tiles: they left the history without being undone (Discard History, the step limit,
   * a step forgotten) and nothing will pour them back. A 4096² crop of five layers otherwise held
   * 320 MiB of the GPU until the budget evicted it.
   */
  releaseSteps(ids: readonly string[]): void {
    const leaving = new Set(ids)
    for (const [token, kept] of this.keeps) if (leaving.has(kept.owner)) this.dropKeep(token, kept)
    this.patches?.release(patchId => leaving.has(paintPixelsId(patchId)))
  }

  /**
   * Whether the surfaces kept under `token` are still there to pour back (`restoreSurfaces`) — on
   * the card or in the page's memory, either pours back: what the history's `canRevert` asks.
   */
  holdsSurfaces(token: string): boolean {
    return this.app !== null && this.keeps.has(token)
  }

  /**
   * Pours the surfaces kept under `token` back, each at the size it was kept at — a crop undone
   * grows its surfaces back before the state that says so arrives, and the `apply` that follows
   * finds them already the right size. A layer not on the stage yet (an undo puts it back) gets
   * its pixels the moment its surface is built. A keep moved into the page's memory is laid back
   * on the card first (`backOnCard`). `false` when the copies are gone.
   */
  restoreSurfaces(token: string): boolean {
    const kept = this.keeps.get(token)
    const renderer = this.app?.renderer
    if (!renderer || !kept) return false
    // Poured back once: a redo keeps afresh, and a dead keep left here would evict live ones.
    this.keeps.delete(token)
    this.leavePool(kept)
    const { surfaces } = kept
    const copies =
      surfaces.on === 'card'
        ? surfaces.copies
        : new Map([...surfaces.held].map(([key, held]) => [key, backOnCard(renderer, held)]))
    for (const [key, copy] of copies) {
      // Handed over rather than copied: nothing else holds this copy now. A surface there takes
      // it at once, at its size; one coming back takes it the moment it is built.
      this.dropPending(key)
      this.pendingPictures.set(key, copy)
      const surface = this.surfaces.get(key)
      if (!surface) continue
      if (!sameSize(surface.texture, copy)) this.retexture(key, surface, copy)
      this.pourPending(key, surface)
    }
    for (const [key, rect] of kept.contents) if (copies.has(key)) this.contents.set(key, rect)
    // Drawn once the store hands the engine the stack the step returns.
    return true
  }

  dispose(): void {
    this.cancelSettle()
    for (const [token, kept] of this.keeps) this.dropKeep(token, kept)
    super.dispose()
  }

  /**
   * Holds a step open — an entry's apply or revert — until the release it returns: what it keeps
   * is spared by the budget until the next step starts. Held again from inside (a part of a held
   * entry), it is still one step. Let go, the budget is weighed (`weigh`). One step heavier than the
   * card's whole budget stays there while it is the newest; past it, it moves into the page's
   * memory, and one heavier than the page's budget goes — the history then stops there, with the
   * steps under it.
   */
  holdStep(): () => void {
    // A step starts: the one before it is no longer spared on the card.
    if (this.stepsOpen === 0) this.taking.clear()
    this.stepsOpen += 1
    return () => {
      this.stepsOpen -= 1
      if (this.stepsOpen === 0) this.weigh()
    }
  }

  /**
   * Weighs the keeps once a step is over. A single edit is weighed once the page is idle
   * (`settleLater`): reading 80 MiB back off the card took 50 ms, inside every crop after the
   * first. A step let go before the page has turned since the last one — a jump, whose steps follow
   * one another in one go — is weighed at once, the card then holding its budget and that step:
   * ten crops of a 2048² picture otherwise held 800 MiB of the card until the end of the jump. Not
   * by weight: one crop of such a picture is over the budget alone, and every crop after the first
   * would have been read inside the edit again.
   */
  private weigh(): void {
    if (!this.inARow) {
      this.inARow = true
      setTimeout(() => {
        this.inARow = false
      }, 0)
      return this.settleLater()
    }
    this.cancelSettle()
    this.settleKeeps(null)
  }

  /** Lets go of the weighing asked for, if one is: it is done now, or never. */
  private cancelSettle(): void {
    this.settling?.()
    this.settling = null
    this.owedSince = null
  }

  /**
   * Asks for the keeps to be weighed once the page is idle (`whenIdle`), within `wait` ms, when
   * one of them would leave the card: the card may hold the step just made meanwhile. Nothing is
   * asked when none would — the newest alone over the budget stays, and asking again at every step
   * moved nothing. Asked again, the weighing keeps the time it is owed since (`owedSince`).
   */
  private settleLater(wait = IDLE_LIMIT): void {
    if (this.settling) return
    if (this.leaving().length === 0) {
      this.owedSince = null
      return
    }
    this.owedSince ??= performance.now()
    this.settling = whenIdle(
      deadline => {
        this.settling = null
        this.settleKeeps(deadline)
      },
      wait,
      wait,
    )
  }

  /** How long the weighing owed may still wait for an idle moment long enough, in ms. */
  private waitLeft(): number {
    return Math.max(0, IDLE_LIMIT - (performance.now() - (this.owedSince ?? performance.now())))
  }

  /**
   * Whether the hand is at work in the tab — a stroke, a drag, a pan: a copy read then, between two
   * of its moves, froze it some 50 ms. A stroke holds no step, so the step's own guard misses it.
   */
  private handBusy(): boolean {
    return this.stroking !== null || this.gesture.kind !== 'none'
  }

  /**
   * The keeps that do not stay on the card, newest first: they stay while they fit its budget,
   * newest first — the newest always, however heavy, and every part of the last step (`taking`).
   * From the first that does not, or the first already in the page, every older one leaves too,
   * however light: the oldest leave first, and one kept on the card under a newer one gone from the
   * page would go with it.
   */
  private leaving(): [string, Kept][] {
    const leaving: [string, Kept][] = []
    let onCard = 0
    let full = false
    let first = true
    for (const [token, kept] of [...this.keeps].reverse()) {
      // By place, not by weight: a newest keep of nothing (a group, no surface) made the one under
      // it count as the newest.
      const newest = first
      first = false
      // One in the page did not fit: asked for again a keep at a time, those under it still go.
      if (kept.surfaces.on !== 'card') {
        full = true
        continue
      }
      if (newest || this.taking.has(token)) {
        onCard += kept.bytes
        continue
      }
      full ||= onCard + kept.bytes > DEPARTED_BUDGET
      if (full) leaving.push([token, kept])
      else onCard += kept.bytes
    }
    return leaving
  }

  /**
   * Weighs the keeps: those leaving the card (`leaving`) move into the page, one by one as each
   * finds room there (`roomInPage`). The first that cannot goes, with every older one of the
   * picture: the history stops there, and nothing under it could be reached. On WebGPU none moves
   * (`spillsOn`): they go. While the page is idle (`deadline`), a keep is read when the time left
   * holds its read (`READ_PER_MS`), the rest asked for again; once the wait is over (`IDLE_LIMIT`),
   * one is read whatever is left — a page never idle still sees its card come down. All at once in
   * a jump (null). Never while a step is being made, nor while the hand is at work (`handBusy`).
   */
  private settleKeeps(deadline: IdleDeadline | null): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    if (this.stepsOpen > 0 || this.handBusy()) return this.settleLater()
    let overdue = deadline !== null && (deadline.didTimeout || this.waitLeft() === 0)
    for (const [token, kept] of this.leaving()) {
      // Gone already when the page let an older one of this picture go, and these with it.
      if (!this.keeps.has(token)) continue
      // A float picture's copies hold light past 1, which a read in bytes would cut: never moved
      // into the page, they go as on WebGPU.
      const spills = spillsOn(renderer) && inBytes(kept)
      const short = deadline !== null && deadline.timeRemaining() < kept.bytes / READ_PER_MS
      if (spills && short && !overdue) return this.settleLater(this.waitLeft())
      // Room made for the one read now only: another picture's history went for keeps never read.
      if (!spills || !roomInPage(kept)) {
        this.loseFrom(token)
        break
      }
      this.spill(token, kept, renderer)
      overdue = false
    }
    this.owedSince = null
  }

  /** A keep's copies read into the page's memory and let go on the card (`heldInPage`). */
  private spill(token: string, kept: Kept, renderer: Renderer): void {
    const { surfaces } = kept
    if (surfaces.on !== 'card') return
    const held = new Map<string, HeldPixels>()
    for (const [key, copy] of surfaces.copies) {
      held.set(key, heldInPage(renderer, copy))
      copy.destroy(true)
    }
    kept.surfaces = { on: 'page', held }
    enterPage(kept.order, kept.bytes, () => this.loseFrom(token))
  }

  /**
   * Lets go of the keep `token` and of every older one of this picture: undo stops at its step,
   * and the steps under it can never be reached again — kept, they only held memory.
   */
  private loseFrom(token: string): void {
    // Let go already: nothing older is to go for it.
    if (!this.keeps.has(token)) return
    for (const [held, kept] of this.keeps) {
      this.dropKeep(held, kept)
      if (held === token) return
    }
  }

  /** Lets go of a keep wherever it is: its copies on the card, or its bytes in the page. */
  private dropKeep(token: string, kept: Kept): void {
    this.leavePool(kept)
    const { surfaces } = kept
    if (surfaces.on === 'card') for (const copy of surfaces.copies.values()) copy.destroy(true)
    this.keeps.delete(token)
  }

  /** Takes a keep held in the page off its pool: the card's weight is summed where it is read. */
  private leavePool(kept: Kept): void {
    if (kept.surfaces.on === 'page') leavePage(kept.order)
  }

  /**
   * Gives the layer `targetId`, about to be born as a duplicate of `sourceId`, a copy of its
   * pixels and of its mask's — each poured in when its surface is built, as a flatten's picture
   * is. Without the mask's, the copy claimed a mask and showed a blank one, and a save wrote it.
   */
  copyInto(sourceId: string, targetId: string): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    const pairs: readonly [from: string, to: string][] = [
      [sourceId, targetId],
      [maskKey(sourceId), maskKey(targetId)],
    ]
    for (const [from, to] of pairs) {
      const source = this.surfaces.get(from)
      if (!source) continue
      this.dropPending(to)
      this.pendingPictures.set(to, copyOf(renderer, source.texture))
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
   * part of the picture it can land on — the selection's box, or the whole — on cells no finer
   * than the selections' (`gridOver`), and laid as a picture stretched over that part.
   */
  private gradientPicture(
    frame: Rect,
    line: { from: Point; to: Point; kind: GradientKind },
    colours: GradientInk,
  ): Sheet | null {
    const area = coveredBy(selectionBounds(this.selection) ?? frame, frame)
    const grid = gridOver(area, frame)
    if (!grid) return null
    const cells = { width: grid.columns.count, height: grid.rows.count }
    const resource = gradientPixels(line.kind, line, colours, area, cells)
    const sheet = new Sprite(
      textureOfPixels(resource, cells, 'rgba8unorm', 'premultiply-alpha-on-upload'),
    )
    sheet.position.set(area.x, area.y)
    sheet.scale.set(area.width / cells.width, area.height / cells.height)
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
