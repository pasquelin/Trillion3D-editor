import { Rectangle, type Renderer, Sprite } from 'pixi.js'
import { sameValues } from '@/helpers/objects'
import { isGroup, type Rect, type TextLayer } from './canvasState'
import { cropRect } from './crop'
import { shownLayers } from './canvasStateTree'
import { applyTo, invert, placementOf } from './layerSpace'
import { box, localShape, shapePaint } from './shapeGeometry'
import type { Point } from '../core/geometry'
import { MIN_TEXT_DRAG, swatchOf, type Picked } from './canvasEngineSupport1'
import { CanvasStrokes } from './CanvasStrokes'

export abstract class CanvasPicking extends CanvasStrokes {
  /**
   * The frame the session holds, pushed in as the selection is (`setSelection`): an engine built
   * afresh for a picture read again shows the frame its tab had, and an agent's Cancel takes it
   * off. Held as one drawn by hand is — inside the picture, under the crop tool; one it cannot
   * hold so is held as it can be, and the session told.
   */
  setCropFrame(frame: Rect | null): void {
    if (frame === this.cropping) return
    const held =
      frame && this.tool === 'crop'
        ? cropRect(
            frame,
            { x: frame.x + frame.width, y: frame.y + frame.height },
            this.documentSize(),
            false,
          )
        : null
    const kept = held && frame && sameValues(held, frame) ? frame : held
    this.cropping = kept
    this.overlay.invalidate()
    // What the session says is newer than a frame still waiting to be told.
    if (kept === frame) this.publishingCrop = null
    else this.tellCrop(kept)
  }

  /** Takes the frame off screen without cropping anything. */
  dropCrop(): void {
    if (!this.cropping) return
    this.setCropping(null)
    this.overlay.invalidate()
  }

  /**
   * The caption's box, once the hand comes up. A drag too small to have been meant as one opens
   * the default box instead, which is what makes a plain click work.
   */
  protected commitText(from: Point, to: Point): void {
    this.textBox = null
    this.overlay.invalidate()

    const drawn = box(from, to, false)
    const dragged = drawn.width >= MIN_TEXT_DRAG && drawn.height >= MIN_TEXT_DRAG
    this.options.onText(
      dragged
        ? { at: { x: drawn.x, y: drawn.y }, box: { width: drawn.width, height: drawn.height } }
        : // A plain click opens a POINT caption: no box, no wrapping, and its line simply grows.
          { at: from, box: null },
    )
  }

  /**
   * The topmost caption shown whose box holds the point — what a click with the text tool edits.
   * Hidden in a hidden group too, which draws nothing it holds. Read through its placement under
   * its groups: a caption in a moved group is not where its own transform says.
   */
  protected captionAt(point: Point): TextLayer | null {
    const state = this.state
    if (!state) return null
    for (const layer of shownLayers(state.layers).reverse()) {
      if (layer.kind !== 'text') continue

      const back = invert(placementOf(state, layer))
      if (!back) continue

      // The frame answers for both kinds: a paragraph is its box, a point caption is its words.
      const frame = this.frameOf(layer)
      const local = applyTo(back, point)
      const inside =
        local.x >= frame.x &&
        local.y >= frame.y &&
        local.x <= frame.x + frame.width &&
        local.y <= frame.y + frame.height
      if (inside) return layer
    }
    return null
  }

  /**
   * Hands the drawn shape over as a LAYER, once, when the hand comes up — rasterizing it into the
   * armed layer would make the fill of a rectangle drawn an hour ago something only undo can fix.
   */
  protected commitShape(from: Point, to: Point): void {
    const drawn = this.pending
    this.pending = null
    this.overlay.invalidate()
    if (!drawn) return

    const paint = shapePaint(this.shapeKind, this.brush.color, this.brush.size)
    const local = localShape(this.shapeKind, from, to, this.shapeSides, paint.stroke?.width ?? 0)
    this.options.onShape(local.at, {
      shape: this.shapeKind,
      from: local.from,
      to: local.to,
      sides: this.shapeSides,
      ...paint,
    })
  }

  protected pick(point: Point, background: boolean): void {
    const picked = this.pickAt(point)
    if (picked) this.options.onPick(picked, background)
  }

  /**
   * What the eyedropper takes of the armed layer at a document point: its colour, and of a float
   * picture its light — red, green, blue in linear light, past 1 kept, and alpha — with the colour
   * that light shows as, in sRGB, cut at white (`swatchOf`). A mask, a coverage held in greys,
   * gives its grey. Null where the layer is transparent, outside it, or holds no pixels (a group).
   *
   * A sprite's frame is read in its TEXTURE's space, not the document's — the same conversion
   * every other pixel gesture makes. Read straight from the document, the eyedropper answered for
   * a texel the cursor was nowhere near as soon as the layer had been moved or scaled. The mask's
   * own placement when the mask is what is armed: unlinked, it sits elsewhere.
   */
  pickAt(point: Point): Picked | null {
    const renderer = this.app?.renderer
    const layer = this.activeLayer()
    const surface = this.activeSurface()
    if (!renderer || !layer || isGroup(layer) || !surface) return null
    const mask = this.painting === 'mask'
    const toSurface = invert(this.surfaceMatrix(layer, mask, surface))
    if (!toSurface) return null
    const local = applyTo(toSurface, point)
    const x = Math.floor(local.x)
    const y = Math.floor(local.y)
    if (x < 0 || y < 0 || x >= surface.texture.width || y >= surface.texture.height) return null
    const frame = new Rectangle(x, y, 1, 1)
    // What the layer shows — a filter's preview hangs its result on the layer's sprite — through a
    // sprite of the read's own: drawn as the root of a read, Pixi makes the one in the scene a render
    // group of its own, which the screen then draws out of place.
    const shown = new Sprite(surface.sprite.texture)
    try {
      return this.texelOf(renderer, shown, frame, this.linear && !mask)
    } finally {
      shown.destroy({ texture: false, textureSource: false })
    }
  }

  /** The texel of `shown` over `frame`: its light too, `light`, of a float picture's pixels. */
  private texelOf(
    renderer: Renderer,
    shown: Sprite,
    frame: Rectangle,
    light: boolean,
  ): Picked | null {
    if (light) {
      const read = this.readLight(renderer, { target: shown, frame })
      if (!read || !(read.pixels[3] > 0)) return null
      const held = [...read.pixels.subarray(0, 4)]
      return { color: swatchOf(held), light: held }
    }
    // Straight: on a half-transparent pixel the eyedropper takes its colour, not a darker one.
    const { pixels } = this.readStraight(renderer, { target: shown, frame })
    if (pixels.length > 3 && pixels[3] === 0) return null
    const color = ((pixels[0] ?? 0) << 16) | ((pixels[1] ?? 0) << 8) | (pixels[2] ?? 0)
    return { color, light: null }
  }
}
