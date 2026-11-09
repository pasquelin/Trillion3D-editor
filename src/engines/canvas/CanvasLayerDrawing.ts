import { CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js'
import { familyStack } from './canvasFonts'
import {
  type Layer,
  type ShapeLayer,
  type TextAlong,
  type TextLayer,
  type Transform,
  WHITE,
} from './canvasState'
import { maskKey } from './compositor'
import { fillRegions, paintShape } from './shapeGeometry'
import { contourBounds, lettersAlong, type Placement } from './vectorPath'
import type { Size } from '../core/geometry'
import { BLEND_BY_MODE, alignedIn, shapeOf, drawingKey } from './canvasEngineSupport1'
import { surfaceTransform } from './layerSpace'
import type { LayerSurface } from './canvasEngineSupport1'
import { CanvasSurface } from './CanvasSurface'

export abstract class CanvasLayerDrawing extends CanvasSurface {
  protected abstract buildSurface(key: string, fill?: number): LayerSurface | null

  protected abstract place(target: Container, transform: Transform, box: Size): void

  protected abstract registerFace(layer: TextLayer): Promise<void>

  /**
   * One frame of the stage, on a screen cleared first. The advanced blend modes render through a
   * back buffer (`useBackBuffer`), which Pixi lays onto the screen WITHOUT clearing it: two frames
   * drawn before the browser shows one were both shown, the transparent background of the second
   * letting the first through — at load, the picture before it was framed stayed in the corner.
   *
   * Bound, then cleared: `renderer.clear` clears whatever framebuffer is bound, which after a
   * stroke or a caption is a layer's own texture — measured, it wiped every layer.
   */
  protected render(): void {
    const app = this.app
    if (!app) return
    const { renderer } = app
    renderer.renderTarget.bind({ target: renderer.view.renderTarget, clear: true })
    renderer.render(app.stage)
  }

  protected syncLayer(layer: Layer): void {
    // Read before the build: a picture is drawn once, when its surface comes into existence —
    // which is also the only moment the engine can know the layer at all.
    const born = !this.surfaces.has(layer.id)
    // Words and shapes are redrawn whenever they change, unlike pixels, which are what the layer
    // holds. The face counts as a change: without it, setting a caption in another font is an
    // edit the screen never shows, and a face the page was never asked for.
    const drawn = drawingKey(layer)
    const surface = this.buildSurface(layer.id, layer.kind === 'pixel' ? layer.fill : undefined)
    if (!surface) return

    this.syncDrawing(layer, surface, drawn)

    if (born) this.restorePending(layer.id, surface)

    // Never over pixels the document filled in — see `LayerSurface.fromDocument`.
    if (born && layer.kind === 'pixel' && layer.source !== undefined && !surface.fromDocument)
      void this.loadBornPixel(layer.id, layer.source, layer.fit !== false)

    surface.sprite.visible = layer.visible && !this.standsAside(layer)
    // `fillOpacity` is meant to fade the pixels while leaving the effects drawn around them at
    // full strength. No layer effect exists yet, so for now the two simply multiply.
    surface.sprite.alpha = layer.opacity * layer.fillOpacity
    surface.sprite.blendMode = BLEND_BY_MODE[layer.blend]
    this.place(surface.sprite, layer.transform, surface.texture)

    this.syncMask(layer)
  }

  private restorePending(layerId: string, surface: LayerSurface): void {
    this.drainPendingPicture(layerId, surface)
    this.drainPendingSnapshot(layerId, surface)
  }

  /**
   * Whether the field typing a caption draws it in place of its sprite. Not a caption on a path:
   * a field lays its words in a line, so the curve goes on drawing them while they are typed.
   */
  private standsAside(layer: Layer): boolean {
    return layer.id === this.editing && !(layer.kind === 'text' && layer.along)
  }

  private syncDrawing(layer: Layer, surface: LayerSurface, drawn: string | null): void {
    if (drawn === null || this.standsAside(layer) || this.drawings.get(layer.id) === drawn) return
    this.drawings.set(layer.id, drawn)
    if (layer.kind === 'text') this.drawText(surface, layer)
    if (layer.kind === 'shape') this.drawShape(surface, layer)
  }

  private async loadBornPixel(layerId: string, source: string, fit: boolean): Promise<void> {
    try {
      await this.loadInto(layerId, this.options.urlOf(source), false, fit)
    } catch (error) {
      this.options.onProblem(source, error)
    }
  }

  private syncMask(layer: Layer): void {
    if (!layer.mask) return
    const bornMasked = !this.surfaces.has(maskKey(layer.id))
    // White, so a mask reveals everything until something is painted into it. Born cleared, it
    // would hide the layer whole the moment the box is ticked. The channel is Pixi's default red,
    // which is what makes the mask read like Photoshop's: paint black to hide, white to reveal.
    const mask = this.buildSurface(maskKey(layer.id), WHITE)
    if (!mask) return

    this.place(mask.sprite, surfaceTransform(layer, true), mask.texture)
    if (!bornMasked) return
    // Kept pixels first (an undo giving a deleted mask back), then what it was asked to hold.
    this.drainPendingPicture(maskKey(layer.id), mask)
    this.drainPendingMask(layer.id, mask)
    this.drainPendingSnapshot(maskKey(layer.id), mask)
  }

  /**
   * The words, rasterized into the layer's own texture. `clear: true`, so editing a caption
   * replaces it rather than laying the new one over the old.
   */
  protected drawText(surface: LayerSurface, layer: TextLayer): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    if (layer.along) return this.drawTextAlong(surface, layer, layer.along)

    const box = layer.box
    const text = new Text({
      text: layer.text,
      style: {
        fontFamily: familyStack(layer.font),
        fontSize: layer.size,
        fill: layer.color,
        align: layer.align,
        // A POINT caption never wraps: its line grows, and only a typed return breaks it.
        wordWrap: box !== null,
        wordWrapWidth: box?.width,
        lineHeight: layer.size * layer.lineHeight,
        letterSpacing: (layer.tracking / 1000) * layer.size,
      },
    })
    // Pixi aligns lines inside the text block; move the block itself within the paragraph box.
    if (box) text.x = alignedIn(layer.align, box.width, text.width)

    // A point caption's rendered block is also its interaction bounds.
    this.contents.set(layer.id, { x: text.x, y: 0, width: text.width, height: text.height })
    // A face landing re-draws the caption outside any `apply`: the memoised grips have to hear it.
    this.corners = { of: null, tool: null, box: null }
    // Preserve overflowed text so widening the box reveals it again.
    const spills = box !== null && text.height > box.height
    if (spills !== this.overflowing.has(layer.id)) this.overlay.invalidate()
    if (spills) this.overflowing.add(layer.id)
    else this.overflowing.delete(layer.id)

    const container = box ? this.boxed(text, box) : text
    renderer.render({ container, target: surface.texture, clear: true })
    if (container !== text) {
      // The words leave first, so the holder takes only its own stencil down with it.
      container.mask = null
      container.removeChild(text)
      container.destroy({ children: true })
    }
    text.destroy()
    this.wrote(layer.id)
    this.render()

    // Registration redraws every caption in the family when the face becomes available.
    void this.registerFace(layer).catch(error => this.options.onProblem(layer.font.family, error))
  }

  /**
   * A caption on a path: each letter its own text, the middle of its baseline on the path and
   * turned the way it runs there (`lettersAlong`) — what the curve leaves no room for is not
   * drawn. One line: a path has one baseline, so a typed return reads as a space.
   */
  private drawTextAlong(surface: LayerSurface, layer: TextLayer, along: TextAlong): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    const style = new TextStyle({
      fontFamily: familyStack(layer.font),
      fontSize: layer.size,
      fill: layer.color,
      letterSpacing: (layer.tracking / 1000) * layer.size,
    })
    const letters = [...layer.text.replace(/\s*\n\s*/g, ' ')]
    // Each letter as wide as it widens the words so far: the pairs a face kerns keep their gap.
    const reached = letters.map(
      (_, at) => CanvasTextMetrics.measureText(letters.slice(0, at + 1).join(''), style).width,
    )
    const advances = reached.map((width, at) => width - (reached[at - 1] ?? 0))
    const { ascent, descent } = CanvasTextMetrics.measureText(
      layer.text || ' ',
      style,
    ).fontProperties
    const placements = lettersAlong(along.subpath, advances, along.offset, along.side)

    const holder = new Container()
    const corners: { x: number; y: number }[] = []
    letters.forEach((letter, at) => {
      const placed = placements[at]
      const advance = advances[at] ?? 0
      if (!placed) return
      corners.push(...letterCorners(placed, advance, ascent, descent))
      if (letter.trim() === '') return
      const glyph = new Text({ text: letter, style })
      glyph.pivot.set(advance / 2, ascent)
      glyph.position.set(placed.x, placed.y)
      glyph.rotation = placed.angle
      holder.addChild(glyph)
    })
    // What the caption covers stands for its box: what the text tool hits, the move tool frames.
    const covered = contourBounds([{ points: corners, closed: false }])
    this.contents.set(layer.id, covered ?? { x: 0, y: 0, width: 0, height: 0 })
    this.corners = { of: null, tool: null, box: null }
    renderer.render({ container: holder, target: surface.texture, clear: true })
    holder.destroy({ children: true })
    this.wrote(layer.id)
    this.render()
    void this.registerFace(layer).catch(error => this.options.onProblem(layer.font.family, error))
  }

  /**
   * The shape, drawn into the layer's own texture at the layer's origin. `clear: true`, so
   * recolouring one replaces it rather than laying the new paint over the old. A path's inside is
   * filled region by region, holes cut out (`fillRegions`), before its outline is traced for the
   * stroke.
   */
  protected drawShape(surface: LayerSurface, layer: ShapeLayer): void {
    const renderer = this.app?.renderer
    if (!renderer) return

    const drawing = new Graphics()
    const shape = shapeOf(layer)
    if (shape.kind === 'path') {
      if (layer.fill !== null) fillRegions(drawing, shape.contours, layer.fill)
      if (layer.stroke) paintShape(drawing, shape)
    } else {
      paintShape(drawing, shape)
      if (layer.fill !== null) drawing.fill({ color: layer.fill })
    }
    if (layer.stroke) drawing.stroke({ color: layer.stroke.color, width: layer.stroke.width })

    renderer.render({ container: drawing, target: surface.texture, clear: true })
    drawing.destroy()
    this.wrote(layer.id)
    this.render()
  }

  /**
   * A paragraph's words, cut to its box. Built and freed per pass, unlike the brush's stencil:
   * a caption is rasterized when it changes, not sixty times a second.
   */
  protected boxed(text: Text, box: Size): Container {
    const stencil = new Graphics()
    stencil.rect(0, 0, box.width, box.height)
    stencil.fill({ color: 0xffffff })

    const holder = new Container()
    holder.addChild(stencil)
    holder.addChild(text)
    holder.mask = stencil
    return holder
  }
}

/** The corners of a letter laid at `placed`: its advance across, its ascent and descent high. */
function letterCorners(
  placed: Placement,
  advance: number,
  ascent: number,
  descent: number,
): { x: number; y: number }[] {
  const cos = Math.cos(placed.angle)
  const sin = Math.sin(placed.angle)
  const half = advance / 2
  return [
    [-half, -ascent],
    [half, -ascent],
    [half, descent],
    [-half, descent],
  ].map(([x = 0, y = 0]) => ({ x: placed.x + x * cos - y * sin, y: placed.y + x * sin + y * cos }))
}
