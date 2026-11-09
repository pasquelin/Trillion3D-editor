import type { RenderTexture } from 'pixi.js'
import { sameSize, type Size } from '../core/geometry'
import { BYTES, formatOf, textureIn, weightOf, type SurfaceFormat } from './surfaceFormat'

/**
 * Textures handed back, kept for whoever next asks for one of the same size and format — a
 * stroke's tiles, a filter's or a style's passes — rather than made again: weighed in their own
 * format, those past `room` bytes let go, the oldest first. Pixi's own pool would keep every one
 * for as long as the tab is open.
 */
export class TextureSpares {
  /** The oldest first. */
  private readonly spare: RenderTexture[] = []

  /** What the spares weigh, every format together. */
  private bytes = 0

  constructor(private readonly room = Infinity) {}

  /** A texture of `size` in `format`: a spare, holding what it last held, or a new one. */
  take(size: Size, format: SurfaceFormat = BYTES): RenderTexture {
    const at = this.spare.findIndex(one => sameSize(one, size) && formatOf(one) === format)
    const [kept] = at < 0 ? [] : this.spare.splice(at, 1)
    if (!kept) return textureIn(size, format)
    this.bytes -= weightOf(kept)
    return kept
  }

  /**
   * `texture` given back: kept for the next taker, the oldest let go past the room — or, heavier
   * than the whole room, let go itself, the spares kept.
   */
  give(texture: RenderTexture): void {
    const weight = weightOf(texture)
    if (weight > this.room) return texture.destroy(true)
    this.spare.push(texture)
    this.bytes += weight
    while (this.bytes > this.room) this.drop(0)
  }

  /** Lets go of the spares of no size in `sizes`: what the next takers will not ask for. */
  keepOnly(sizes: readonly Size[]): void {
    for (let at = this.spare.length - 1; at >= 0; at -= 1) {
      const texture = this.spare[at]
      if (texture && !sizes.some(size => sameSize(size, texture))) this.drop(at)
    }
  }

  /** Lets go of every spare. */
  release(): void {
    while (this.spare.length) this.drop(0)
  }

  private drop(at: number): void {
    const [texture] = this.spare.splice(at, 1)
    if (!texture) return
    this.bytes -= weightOf(texture)
    texture.destroy(true)
  }
}
