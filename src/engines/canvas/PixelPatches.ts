import { Container, Rectangle, RenderTexture, Sprite, Texture } from 'pixi.js'
import { dropReader, readerOf, type Reader } from './canvasEngineSupport1'
import type { Rect } from './canvasState'
import { tileKey, tilesCovering, type Tile } from './tiles'
import type { Size } from '../core/geometry'
import { textureLike, weightOf } from './surfaceFormat'
import { holdOnCard, stepOrder, weighCard, type Holding } from './cardBudget'

/** Which end of a gesture a patch is being replayed towards. */
export type PatchSide = 'before' | 'after'

/**
 * Only the one call the store makes on the renderer, so a test can hand it a recorder — the same
 * reason `OverlayContext` names the handful of 2D members the overlay touches.
 */
type PatchRenderer = {
  render: (options: { container: Container; target: RenderTexture; clear: boolean }) => void
}

/** One tile of one patch, photographed either side of the gesture that dirtied it. */
type Capture = { tile: Tile; before: RenderTexture; after: RenderTexture | null }

type Patch = {
  id: string
  surfaceId: string
  captures: Capture[]
  bytes: number
  /** Its step's place among the steps of every picture (`stepOrder`): the oldest go first. */
  order: number
}

type Recording = {
  id: string
  surfaceId: string
  source: RenderTexture
  document: Size
  captured: Map<string, Capture>
  order: number
}

/**
 * What a set of captures costs, once per photograph taken of them, in their own format: a float
 * picture's tiles weigh two or four times a byte picture's, and the card's budget counts them so.
 */
function capturedWeight(captures: Iterable<Capture>): number {
  let bytes = 0
  for (const capture of captures) bytes += weightOf(capture.before)
  return bytes
}

/**
 * The pixels an undo needs, kept as tiles rather than as whole layers. It belongs to the engine
 * and never to a command: a command is data in a history that outlives any GPU context, and a
 * texture is not.
 *
 * Its tiles are weighed in the card's one budget for every picture's undo (`cardBudget.ts`), with
 * the copies the structural edits keep — two textures a touched tile, the state before the gesture
 * and the state after. Past the budget the oldest patches are destroyed, and their ids are
 * reported — an entry whose pixels are gone has to leave the history rather than sit in it
 * pretending it can still be undone.
 */
export class PixelPatches {
  private readonly patches = new Map<string, Patch>()

  /** What lays a tile back in place of what is there (`copyIn`), built at the first. */
  private laying: Reader | null = null
  private recording: Recording | null = null
  /**
   * The patch last closed, which stays whatever it weighs until the next one is: a press that
   * records nothing — clipped whole by the selection — leaves it the last step.
   */
  private newest: string | null = null
  /** Lets go of this store's place in the card's budget (`holdOnCard`), once it has one. */
  private offCard: (() => void) | null = null

  constructor(
    private readonly renderer: PatchRenderer,
    private readonly onDropped: (patchId: string) => void,
  ) {}

  /** Opens a recording. Whatever was open is thrown away: only one gesture writes at a time. */
  begin(id: string, surfaceId: string, source: RenderTexture, document: Size): void {
    this.cancel()
    const order = stepOrder()
    this.recording = { id, surfaceId, source, document, captured: new Map(), order }
  }

  get recordingId(): string | null {
    return this.recording?.id ?? null
  }

  /**
   * What `tile` held before the open recording first wrote on it, or null when it has not touched
   * it. The same photograph serves twice: an undo puts it back, and a stroke lays its buffer over
   * it (`StrokeBuffer`) — what the surface held at the press, only where the stroke has reached.
   */
  before(tile: Tile): RenderTexture | null {
    return this.recording?.captured.get(tileKey(tile))?.before ?? null
  }

  /**
   * Called BEFORE the pixels of `rect` are written to. The first time a tile is dirtied its
   * previous state is copied aside; afterwards it costs a lookup, which is what makes a stroke of
   * a thousand dabs cost as much as one.
   */
  touch(rect: Rect): void {
    const recording = this.recording
    if (!recording) return

    for (const tile of tilesCovering(rect, recording.document)) {
      const key = tileKey(tile)
      if (recording.captured.has(key)) continue

      recording.captured.set(key, {
        tile,
        before: this.copyOut(tile, recording.source),
        after: null,
      })
    }
  }

  /**
   * Closes the recording and photographs the tiles again. Returns the patch id, or `null` when
   * the gesture touched nothing — an armed brush released without a drag leaves no entry.
   */
  end(): string | null {
    const recording = this.recording
    this.recording = null
    if (!recording || recording.captured.size === 0) return null

    const captures = [...recording.captured.values()]
    for (const capture of captures) {
      capture.after = this.copyOut(capture.tile, recording.source)
    }

    this.patches.set(recording.id, {
      id: recording.id,
      surfaceId: recording.surfaceId,
      captures,
      bytes: capturedWeight(captures) * 2,
      order: recording.order,
    })
    // Never itself: heavier than the whole budget, a stroke would be pushed with no tiles, and its
    // first ⌘Z would empty the past. The budget gives way for the one step; the older ones go.
    // Weighed once the gesture ends, not at each tile it photographs: every holding of every
    // picture is gathered and sorted at a weighing, and the gesture's own tiles — a picture's worth
    // at most — wait the length of a stroke.
    this.newest = recording.id
    this.weigh()
    return recording.id
  }

  /**
   * Which surface a patch belongs to, so the engine can find the texture to paint it back into.
   * A surface is a layer's pixels or its mask: the store never needs to know which.
   */
  surfaceOf(patchId: string): string | null {
    return this.patches.get(patchId)?.surfaceId ?? null
  }

  /** `false` when the patch has been thrown away — the caller must not pretend it succeeded. */
  restore(patchId: string, side: PatchSide, target: RenderTexture): boolean {
    const patch = this.patches.get(patchId)
    if (!patch) return false

    for (const capture of patch.captures) {
      const texture = side === 'before' ? capture.before : capture.after
      if (texture) this.copyIn(texture, capture.tile, target)
    }
    return true
  }

  /**
   * Throws every patch away and reports each one, the way the budget does. Called when the
   * surfaces are rebuilt at another size: a capture names its tile in the surface's own
   * coordinates, and once that surface is a different shape those coordinates designate
   * somewhere else — replaying one would paint the right pixels in the wrong place.
   *
   * A history that stops reads as a limit; a ⌘Z that moves pixels sideways reads as a bug.
   */
  dropAll(): void {
    this.cancel()
    for (const id of [...this.patches.keys()]) this.lose(id)
  }

  /**
   * Lets go of the patches `leaving` names, without a word: their entries have left the history
   * already, and nothing will replay them. Left to the budget, a stroke's tiles outlived its entry
   * until later steps pushed them out.
   */
  release(leaving: (patchId: string) => boolean): void {
    for (const [id, patch] of this.patches) {
      if (!leaving(id)) continue
      this.destroyPatch(patch)
      this.patches.delete(id)
    }
  }

  dispose(): void {
    this.offCard?.()
    this.offCard = null
    this.cancel()
    for (const patch of this.patches.values()) this.destroyPatch(patch)
    this.patches.clear()
    if (this.laying) dropReader(this.laying)
    this.laying = null
  }

  /**
   * Throws the open recording away, its photographs with it, and records nothing: what it wrote
   * stays, with no entry to take it back — a stroke cut short by its surfaces being rebuilt
   * (`abandonStroke`), whose tiles name places the new surface does not have.
   */
  cancel(): void {
    const recording = this.recording
    this.recording = null
    if (!recording) return
    for (const capture of recording.captured.values()) capture.before.destroy(true)
  }

  /** A tile of the surface, lifted into a texture of its own, in the surface's format. */
  private copyOut(tile: Tile, source: RenderTexture): RenderTexture {
    const texture = textureLike(source, tile)
    const frame = new Texture({
      source: source.source,
      frame: new Rectangle(tile.x, tile.y, tile.width, tile.height),
    })
    const sprite = new Sprite(frame)
    this.renderer.render({ container: sprite, target: texture, clear: true })
    // The frame is a window onto the layer's own source, which must outlive it.
    sprite.destroy({ texture: true, textureSource: false })
    return texture
  }

  /**
   * A tile painted back over the surface, in place of what is there: composited on top, it would
   * blend the old stroke with the new one instead of replacing it.
   */
  private copyIn(source: RenderTexture, tile: Tile, target: RenderTexture): void {
    const laying = (this.laying ??= readerOf())
    laying.sprite.texture = source
    laying.sprite.position.set(tile.x, tile.y)
    this.renderer.render({ container: laying.holder, target, clear: false })
  }

  /** Weighs the card with every picture's holdings, these tiles among them (`holdOnCard`). */
  private weigh(): void {
    this.offCard ??= holdOnCard(() => this.holdings())
    weighCard()
  }

  /**
   * What the store holds for the undo, as the card's budget weighs it: each patch at its step, and
   * the photographs of the gesture under way. Never the one being recorded — a gesture in flight
   * has nothing to undo to — nor the patch last closed: a stroke heavier than the whole budget
   * stays undoable until another closes; then it may be pushed out, and the history stops there,
   * with the steps under it.
   */
  private holdings(): Holding[] {
    const held = [...this.patches.values()].map(({ id, order, bytes }) => ({
      order,
      bytes,
      spared: id === this.newest,
      lose: () => this.lose(id),
    }))
    const recording = this.recording
    if (!recording) return held
    const bytes = capturedWeight(recording.captured.values())
    return [...held, { order: recording.order, bytes, spared: true, lose: () => undefined }]
  }

  /** Throws a patch away and reports it: its entry has to leave the history. */
  private lose(id: string): void {
    const patch = this.patches.get(id)
    if (!patch) return
    this.destroyPatch(patch)
    this.patches.delete(id)
    this.onDropped(id)
  }

  private destroyPatch(patch: Patch): void {
    for (const capture of patch.captures) {
      capture.before.destroy(true)
      capture.after?.destroy(true)
    }
  }
}
