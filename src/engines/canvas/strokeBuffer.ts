import { Container, type Filter, RenderTexture, Sprite, type Texture } from 'pixi.js'
import type { Rect } from './canvasState'
import type { Ink } from './canvasEngineSupport1'
import { inkPass } from './inkFilter'
import { framedView, frameTo } from './canvasEngineSupport2'
import { CUT_TO_SOURCE, REPLACING } from './strokeBlends'
import { coveredBy, TILE_SIZE, tileKey, tilesCovering, type Tile } from './tiles'
import {
  formatOf,
  BYTES,
  texelBytes,
  textureIn,
  type SurfaceFormat,
  weightOf,
} from './surfaceFormat'

/** A view of a texture, and the sprite that shows it where a pass lays it. */
type Shown = { sprite: Sprite; view: Texture }

/**
 * A texture of the stroke's own over one tile, what shows part of it, and whether nothing has been
 * laid in it yet: its first pass clears it, a spare holding what its last stroke left there.
 */
type Held = { texture: RenderTexture; shown: Shown; fresh: boolean }

/**
 * One tile a stroke has reached: the coverage its dabs piled up there, what shows part of what the
 * tile held at the press — the undo's photograph, found the first time a pass lays over the tile —
 * and the clone stamp's copy there, taken the first time it reads over the tile (`copyOf`).
 */
type BufferTile = { tile: Tile; coverage: Held; pristine: Shown | null; copy: Held | null }

/** A tile a move's dabs reach, and the part of it they cover, in whole pixels of the surface. */
export type Reached = { held: BufferTile; part: Rect }

/**
 * What a stroke lays over what the surface held at its press: its coverage in an ink (`laidOn`) —
 * the brush, the pencil, the eraser — or the clone stamp's copy, cut to that coverage beforehand
 * (`copyCut`) and shown by `copy`.
 */
export type Laid = { kind: 'ink'; ink: Ink } | { kind: 'copy'; copy: Sprite }

/**
 * What an engine keeps spare between strokes: 16 MiB, sixteen tiles of bytes at 512², what a
 * stroke across a screenful reaches — and no more: a stroke across a picture of 8192² reaches
 * 256 MiB of them, which Pixi's own pool would keep for as long as the tab is open. Weighed in
 * each tile's format: a float picture's clone copies take two or four times a coverage's room.
 */
const SPARE_BYTES = 16 * TILE_SIZE * TILE_SIZE * texelBytes(BYTES)

/**
 * The textures a stroke's tiles are made of — coverage, the clone stamp's copy — kept from stroke
 * to stroke: a stroke's come back at its end (`StrokeBuffer.dispose`), those past `SPARE_BYTES`
 * let go then, the rest with the engine. Whole tiles, whatever the tile: one at an edge uses its
 * corner. RGBA, and not one channel: a coverage is laid tinted — a sprite multiplies its colour by
 * its tint — and an alpha alone has no colour to multiply.
 */
export class SpareTiles {
  /** By format: a coverage is bytes, a clone stamp's copy of a float picture is floats. */
  private readonly spare = new Map<SurfaceFormat, RenderTexture[]>()

  /** What the spares weigh, every format together. */
  private bytes = 0

  /** A tile's texture in `format`: a spare, holding what it last held, or a new one. */
  take(format: SurfaceFormat = BYTES): RenderTexture {
    const kept = this.spare.get(format)?.pop()
    if (kept) this.bytes -= weightOf(kept)
    return kept ?? textureIn({ width: TILE_SIZE, height: TILE_SIZE }, format)
  }

  /** `texture` given back: kept for the next stroke or, past the cap, let go. */
  give(texture: RenderTexture): void {
    const weight = weightOf(texture)
    if (this.bytes + weight > SPARE_BYTES) return texture.destroy(true)
    const format = formatOf(texture)
    const kept = this.spare.get(format) ?? []
    this.spare.set(format, kept)
    kept.push(texture)
    this.bytes += weight
  }

  dispose(): void {
    for (const kept of this.spare.values()) for (const texture of kept) texture.destroy(true)
    this.spare.clear()
    this.bytes = 0
  }
}

/** `a` and `b` put together: the box holding both. */
function joined(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const right = Math.max(a.x + a.width, b.x + b.width)
  const bottom = Math.max(a.y + a.height, b.y + b.height)
  return { x, y, width: right - x, height: bottom - y }
}

/** The part of `tile` `region` covers — both in whole pixels of the surface. */
function partOf(tile: Tile, region: Rect): Rect {
  const inTile = coveredBy({ ...region, x: region.x - tile.x, y: region.y - tile.y }, tile)
  return { ...inTile, x: inTile.x + tile.x, y: inTile.y + tile.y }
}

/** `shown` laying the part of a tile's texture `part` (surface pixels) covers, where it lies. */
function show({ sprite, view }: Shown, tile: Tile, part: Rect): void {
  frameTo(view, { ...part, x: part.x - tile.x, y: part.y - tile.y })
  sprite.position.set(part.x, part.y)
}

/** A view of `texture` and the sprite that shows it, laid in `blend`. */
function shownOf(texture: Texture, blend: Sprite['blendMode']): Shown {
  const view = framedView(texture)
  const sprite = new Sprite(view)
  sprite.blendMode = blend
  return { sprite, view }
}

/** `texture` held for a stroke, shown in `blend`. */
const heldOf = (texture: RenderTexture, blend: Sprite['blendMode']): Held => ({
  texture,
  shown: shownOf(texture, blend),
  fresh: true,
})

/**
 * A coverage, shown as `laid` lays it: inked — through `inking`, in floats, on a float picture's
 * pixels, where the pass lays it in the ink's blend —, or under the clone stamp cutting its copy to
 * itself (`destination-in`).
 */
function coverageOf(texture: RenderTexture, laid: Laid, inking: Filter | null): Held {
  if (laid.kind === 'copy') return heldOf(texture, CUT_TO_SOURCE)
  if (inking) {
    const held = heldOf(texture, 'normal')
    held.shown.sprite.filters = [inking]
    return held
  }
  const held = heldOf(texture, laid.ink.blend)
  held.shown.sprite.tint = laid.ink.color
  return held
}

/**
 * Where a stroke piles up its dabs before they reach the surface, as Photoshop's does: each dab is
 * laid into the coverage at the brush's opacity, in `max` — it raises the coverage to that opacity
 * at once, and never past it — and the surface over what the stroke reached is what it held at the
 * press with that coverage laid once. A stroke is then as opaque as its opacity however its dabs
 * overlap: laid onto the surface dab by dab, a half-opaque stroke comes out nearly opaque, more so
 * the slower the hand.
 *
 * Tiled on the undo's grid, each tile built when the stroke first reaches it: a stroke across a
 * large picture holds the tiles it crossed, never the whole surface — and what each held at the
 * press is the undo's own photograph of it (`before`, `PixelPatches.before`), not a second copy.
 * Kept here rather than in the undo store: the photograph is laid through a view of the tile the
 * coverage already has, and the store has no other use for one.
 */
export class StrokeBuffer {
  private readonly tiles = new Map<string, BufferTile>()

  /** The pass that lays the stroke over what it reached — see `over`. */
  private readonly sheet = new Container()

  /** The clone stamp's copy over a part, cut to the coverage — see `copyCut`. */
  private readonly cut = new Container()

  /** What lays a float picture's ink in floats over every coverage of the stroke (`inkPass`). */
  private readonly inking: Filter | null

  /**
   * `surface` is what the stroke lays on: the grid is the undo's, cut to its size, and the clone
   * stamp's copy of its pixels takes its format. `laid` is what the coverage is laid in for the
   * whole stroke, `before` what a tile held at the press, once photographed, and `spares` where its
   * tiles' textures come from and go back to.
   */
  constructor(
    private readonly surface: Texture,
    private readonly laid: Laid,
    private readonly before: (tile: Tile) => Texture | null,
    private readonly spares: SpareTiles,
  ) {
    this.inking =
      laid.kind === 'ink' && laid.ink.light ? inkPass(laid.ink.light, laid.ink.blend) : null
  }

  /**
   * The tiles `boxes` reach — a move's dabs, a box each, in surface pixels — each built when the
   * stroke first gets there, with the part of it they cover: their boxes in whole pixels, cut to
   * it, put together. Dab by dab, never the move's box: the box of a long diagonal move reached
   * tiles its dabs never came near, which were built, photographed and laid again for nothing.
   */
  reach(boxes: readonly Rect[]): Reached[] {
    const reached = new Map<string, Reached>()
    for (const box of boxes) {
      const region = coveredBy(box, this.surface)
      for (const tile of tilesCovering(region, this.surface)) {
        const key = tileKey(tile)
        const piece = partOf(tile, region)
        const known = reached.get(key)
        if (known) known.part = joined(known.part, piece)
        else reached.set(key, { held: this.tileAt(tile, key), part: piece })
      }
    }
    return [...reached.values()]
  }

  /**
   * The pass that lays the stroke over every part `reached` names: what each tile held at the press
   * laid back in its place (`under`), then the stroke over it — the coverage inked, or the clone
   * stamp's copy. Null when a tile has no photograph: laid over what is there now, the stroke would
   * be laid twice.
   */
  over(reached: readonly Reached[]): Container | null {
    if (!this.under(reached)) return null
    if (this.laid.kind === 'copy') {
      this.sheet.addChild(this.laid.copy)
      return this.sheet
    }
    for (const { held, part } of reached) {
      show(held.coverage.shown, held.tile, part)
      this.sheet.addChild(held.coverage.shown.sprite)
    }
    return this.sheet
  }

  /**
   * The pass that lays back, over every part `reached` names, what its tile held at the press
   * (`REPLACING`) — the first half of `over`, and what a write under a soft selection fades from
   * (`CanvasSoftCut`): the surface as the stroke found it, never as its last pass left it. Null when
   * a tile has no photograph.
   */
  under(reached: readonly Reached[]): Container | null {
    this.sheet.removeChildren()
    for (const { held, part } of reached) {
      const pristine = held.pristine ?? this.photographed(held)
      if (!pristine) return null
      show(pristine, held.tile, part)
      this.sheet.addChild(pristine.sprite)
    }
    return this.sheet
  }

  /** The clone stamp's copy over `held`'s tile: what it read there, laid in place, dab by dab. */
  copyOf(held: BufferTile): Held {
    held.copy ??= heldOf(this.spares.take(formatOf(this.surface)), REPLACING)
    return held.copy
  }

  /**
   * The copy over `part`, cut to the coverage there and moved so the part's corner is at the
   * origin: the picture the clone stamp lays over that part (`over`).
   */
  copyCut({ held, part }: Reached): Container {
    const copy = this.copyOf(held)
    this.cut.removeChildren()
    this.cut.position.set(-part.x, -part.y)
    show(copy.shown, held.tile, part)
    show(held.coverage.shown, held.tile, part)
    this.cut.addChild(copy.shown.sprite, held.coverage.shown.sprite)
    return this.cut
  }

  dispose(): void {
    this.sheet.removeChildren()
    this.cut.removeChildren()
    // The views are the buffer's; their sources are not all: a photograph belongs to the undo, and
    // a coverage or a copy goes back to the spares.
    const node = { texture: false, textureSource: false }
    for (const held of this.tiles.values()) {
      for (const shown of [held.coverage.shown, held.copy?.shown, held.pristine]) {
        shown?.sprite.destroy(node)
        shown?.view.destroy()
      }
      this.spares.give(held.coverage.texture)
      if (held.copy) this.spares.give(held.copy.texture)
    }
    this.tiles.clear()
    this.sheet.destroy()
    this.cut.destroy()
    this.inking?.destroy()
  }

  private tileAt(tile: Tile, key: string): BufferTile {
    const held = this.tiles.get(key)
    if (held) return held
    const built: BufferTile = {
      tile,
      coverage: coverageOf(this.spares.take(), this.laid, this.inking),
      pristine: null,
      copy: null,
    }
    this.tiles.set(key, built)
    return built
  }

  /** What the tile held at the press, kept on it: the undo photographs a tile once a recording. */
  private photographed(held: BufferTile): Shown | null {
    const photograph = this.before(held.tile)
    if (!photograph) return null
    held.pristine = shownOf(photograph, REPLACING)
    return held.pristine
  }
}
