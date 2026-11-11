import {
  CanvasTextMetrics,
  Container,
  Graphics,
  type RenderTexture,
  type Sprite,
  Text,
  TextStyle,
} from 'pixi.js'
import { familyStack } from './canvasFonts'
import { keptInk, type InkPart } from './inkFilter'
import type { LayerStyler } from './layerStyler'
import {
  adjustmentsOf,
  layerById,
  type CanvasState,
  type Layer,
  type ShapeLayer,
  type TextAlong,
  type TextLayer,
  type Transform,
  WHITE,
} from './canvasState'
import { shownLayers } from './canvasStateTree'
import { maskKey } from './compositor'
import { hasStyles } from './layerStyles'
import { fillRegions, paintShape } from './shapeGeometry'
import { contourBounds, lettersAlong, type Placement } from './vectorPath'
import type { Size } from '../core/geometry'
import {
  BLEND_BY_MODE,
  alignedIn,
  drawingKey,
  pixelInk,
  shapeOf,
  type Ink,
} from './canvasEngineSupport1'
import { compose, invert, levelOf, shiftBy, surfaceTransform, type Affine } from './layerSpace'
import type { LayerSurface } from './canvasEngineSupport1'
import { matrixOf } from './CanvasDocument'
import { CanvasSurface } from './CanvasSurface'

/** The looks held and shown as their layer is: what may be on screen, before its groups say. */
const lookedAt = (styler: LayerStyler): string[] =>
  styler.held().filter(id => styler.shown(id)?.visible)

/** Of `looks`, those on screen: every group holding their layer shown too — a hidden one hides all. */
function onScreen(state: CanvasState, looks: string[]): string[] {
  if (looks.length === 0) return looks
  const drawn = new Set(shownLayers(state.layers).map(layer => layer.id))
  return looks.filter(id => drawn.has(id))
}

export abstract class CanvasLayerDrawing extends CanvasSurface {
  protected abstract buildSurface(key: string, fill?: number): LayerSurface | null

  protected abstract place(target: Container, transform: Transform, box: Size): void

  protected abstract registerFace(layer: TextLayer): Promise<void>

  /** Whether the stage's frames wait for the move under way (`stepTo`), and whether one is owed. */
  private framesHeld = false
  private frameOwed = false

  /**
   * Brought to `state` by a step of a move along the history (its `sync`): the stage's frames wait
   * until the code running now is done, and the one owed is drawn then, once. A jump brings the
   * engine to every step it crosses, and each drew the whole stage — sixty strokes jumped over,
   * sixty frames nobody saw. What a step reads back lies in the layers' own textures, written at
   * once: only the screen waits.
   */
  stepTo(state: CanvasState): void {
    if (!this.framesHeld) {
      this.framesHeld = true
      queueMicrotask(() => {
        this.framesHeld = false
        if (!this.frameOwed) return
        this.frameOwed = false
        this.render()
      })
    }
    this.apply(state)
  }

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
    if (this.framesHeld) {
      this.frameOwed = true
      return
    }
    const app = this.app
    if (!app) return
    // First: a look composes into textures of its own, which leaves its target bound.
    this.refreshStyles()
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
      void this.loadSource(layer.id, layer.source, layer.fit)

    // A caption typed over the canvas stands aside for its field; one on a path stays, typed in
    // Details as it runs along its curve.
    const shown = layer.visible && !this.standsAside(layer)
    surface.sprite.visible = shown
    // Without styles, fading the pixels and fading the layer are the same; with them, the look
    // fades its pixels alone (`LayerStyler`) and the layer's opacity takes the whole.
    surface.sprite.alpha = layer.opacity * layer.fillOpacity
    this.place(surface.sprite, layer.transform, surface.texture)

    this.syncMask(layer)
    // After its mask, which a layer drawn apart is cut by in a pass: its mask, its adjustments and
    // its blend are then the node's around it (`hangLayerPasses`), its sprite laid normal in there.
    const blend = BLEND_BY_MODE[this.hangLayerPasses(layer)]
    surface.sprite.blendMode = blend
    this.syncLook(layer, shown, blend)
  }

  /**
   * A styled layer's look, held and dressed as the layer — shown as it is, in `blend` (normal in a
   * node whose pass blends it), at its opacity: the look already holds the fill — and set back
   * under its groups, as it is drawn in the picture's own space. Let go once the layer draws no
   * style.
   */
  private syncLook(layer: Layer, shown: boolean, blend: Sprite['blendMode']): void {
    const look = hasStyles(layer) ? this.styler?.hold(layer.id) : null
    if (!look) {
      this.styler?.forget(layer.id)
      return
    }
    const back = this.state ? invert(levelOf(this.state, layer.id)) : null
    look.visible = shown && back !== null
    look.alpha = layer.opacity
    look.blendMode = blend
    if (back) look.setFromMatrix(matrixOf(back))
  }

  /** What the shown looks were last composed against: nothing drawn changed since, none is redone. */
  private refreshed: {
    state: CanvasState
    writes: number
    looks: string
    ids: readonly string[]
  } | null = null

  /**
   * The looks shown — or `only`'s, shown or not, for a read of it — composed again where what they
   * are drawn from changed: the layer's pixels or its mask's (their versions), where they are
   * placed, the picture's size, its styles, its fill. Before every frame and every read of the
   * picture; a hidden layer's look waits until it is shown or read.
   */
  protected refreshStyles(only?: string): void {
    const { styler, state } = this
    if (!styler || !state) return
    const looks = only === undefined ? lookedAt(styler) : [only]
    const last = this.refreshed
    // A pan, a zoom, a hover: every frame of them comes through here, and none changes a look —
    // unless one was never composed, or failed to be. Told before the stack is walked.
    const fresh =
      only === undefined &&
      last?.state === state &&
      last.writes === this.writes &&
      last.looks === looks.join(' ') &&
      last.ids.every(id => styler.picture(id))
    if (fresh) return
    const ids = only === undefined ? onScreen(state, looks) : looks
    for (const id of ids) this.refreshLook(id, state, styler)
    if (only === undefined)
      this.refreshed = { state, writes: this.writes, looks: looks.join(' '), ids }
  }

  /**
   * `id`'s look painted again where what it is drawn from changed: what its sprites show — its
   * pixels, a filter's preview standing in (`CanvasFilters`) — its mask's, where both are placed,
   * the adjustments graded into it, the picture's size.
   */
  private refreshLook(id: string, state: CanvasState, styler: LayerStyler): void {
    const layer = layerById(state, id)
    const surface = this.surfaces.get(id)
    if (!layer?.styles || !surface) return
    const mask = layer.mask?.enabled ? this.surfaces.get(maskKey(id)) : undefined
    const placed = this.surfaceMatrix(layer, false, surface)
    const masked = mask ? { mask, placed: this.surfaceMatrix(layer, true, mask) } : null
    const sourceKey = [
      this.versions.get(id),
      surface.sprite.texture === surface.texture,
      masked && this.versions.get(maskKey(id)),
      masked && masked.mask.sprite.texture === masked.mask.texture,
      JSON.stringify(placed),
      JSON.stringify(masked?.placed ?? null),
      JSON.stringify(adjustmentsOf(layer).filter(adjustment => adjustment.visible)),
      state.width,
      state.height,
    ].join('|')
    styler.paint(id, {
      sourceKey,
      styles: layer.styles,
      fill: layer.fillOpacity,
      size: state,
      format: this.surfaceFormat,
      drawSource: (into, margin) =>
        this.drawStyleSource(into, margin, { layer, surface, placed, masked }),
    })
  }

  /**
   * What a look is drawn from: a layer's pixels as they show — its mask cut in as the tree cuts
   * it, its adjustments graded in, so a stroke or a shadow round them keeps its own colour —
   * placed in the picture, `margin` in.
   */
  private drawStyleSource(
    into: RenderTexture,
    margin: number,
    from: {
      layer: Layer
      surface: LayerSurface
      placed: Affine
      masked: { mask: LayerSurface; placed: Affine } | null
    },
  ): void {
    const { layer, surface, placed, masked } = from
    const room = shiftBy(margin, margin)
    this.drawMasked(
      into,
      { texture: surface.sprite.texture, at: compose(room, placed) },
      masked && { texture: masked.mask.sprite.texture, at: compose(room, masked.placed) },
      this.gradingsOf(layer),
    )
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
    // Kept pixels first (an undo giving a deleted mask back), then its saved ones. What it was
    // asked to hold waits for both, and for the stage reconciled whole (`afterPixels`).
    this.drainPendingPicture(maskKey(layer.id), mask)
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
    const ink = this.inkOf(layer.color, layer.intensity)
    const text = new Text({
      text: layer.text,
      style: {
        fontFamily: familyStack(layer.font),
        fontSize: layer.size,
        fill: ink.color,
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

    // A point caption's rendered block is also its interaction bounds, set once it is written.
    const words = { x: text.x, y: 0, width: text.width, height: text.height }
    // Preserve overflowed text so widening the box reveals it again.
    const spills = box !== null && text.height > box.height
    if (spills !== this.overflowing.has(layer.id)) this.overlay.invalidate()
    if (spills) this.overflowing.add(layer.id)
    else this.overflowing.delete(layer.id)

    this.lightUp(text, ink, 'fill')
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
    this.contents.set(layer.id, words)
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
    const ink = this.inkOf(layer.color, layer.intensity)
    const style = new TextStyle({
      fontFamily: familyStack(layer.font),
      fontSize: layer.size,
      fill: ink.color,
      letterSpacing: (layer.tracking / 1000) * layer.size,
    })
    const letters = [...layer.text.replace(/\s*\n\s*/g, ' ')]
    // Each letter as wide as it widens the one before it — the pairs a face kerns keep their gap —
    // measured a pair at a time, each width once: the caption is drawn again at every keystroke.
    const widths = new Map<string, number>()
    const width = (text: string): number => {
      const held = widths.get(text)
      if (held !== undefined) return held
      const measured = CanvasTextMetrics.measureText(text, style).width
      widths.set(text, measured)
      return measured
    }
    const advances = letters.map((letter, at) => {
      const before = letters[at - 1]
      return before === undefined ? width(letter) : width(before + letter) - width(before)
    })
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
    this.lightUp(holder, ink, 'fill')
    renderer.render({ container: holder, target: surface.texture, clear: true })
    holder.destroy({ children: true })
    this.wrote(layer.id)
    // What the caption covers stands for its box: what the text tool hits, the move tool frames.
    const covered = contourBounds([{ points: corners, closed: false }])
    this.contents.set(layer.id, covered ?? { x: 0, y: 0, width: 0, height: 0 })
    this.render()
    void this.registerFace(layer).catch(error => this.options.onProblem(layer.font.family, error))
  }

  /**
   * The shape, drawn into the layer's own texture at the layer's origin. `clear: true`, so
   * recolouring one replaces it rather than laying the new paint over the old. A path's inside is
   * filled region by region, holes cut out (`fillRegions`), then its outline traced for the
   * stroke — in one drawing on a picture of bytes; in two on a float picture's, each laid in its
   * own light (`lightUp`).
   */
  protected drawShape(surface: LayerSurface, layer: ShapeLayer): void {
    const renderer = this.app?.renderer
    if (!renderer) return

    const shape = shapeOf(layer)
    const inside = new Graphics()
    const outline = this.linear ? new Graphics() : inside
    if (layer.fill !== null) {
      const ink = this.inkOf(layer.fill, layer.intensity)
      if (shape.kind === 'path') fillRegions(inside, shape.contours, ink.color)
      else {
        paintShape(inside, shape)
        inside.fill({ color: ink.color })
      }
      this.lightUp(inside, ink, 'fill')
    }
    if (layer.stroke) {
      const ink = this.inkOf(layer.stroke.color, layer.intensity)
      paintShape(outline, shape)
      outline.stroke({ color: ink.color, width: layer.stroke.width })
      this.lightUp(outline, ink, 'stroke')
    }

    let sheet: Container = inside
    if (outline !== inside) {
      sheet = new Container()
      sheet.addChild(inside, outline)
    }
    renderer.render({ container: sheet, target: surface.texture, clear: true })
    sheet.destroy({ children: true })
    this.wrote(layer.id)
    this.render()
  }

  /**
   * What a caption or a shape is drawn in (`pixelInk`): its colour on a picture of bytes; white on
   * a float picture's, a coverage its light, times 2^`intensity`, is laid on in floats (`lightUp`)
   * — a byte a channel, as Pixi carries a fill, banded the dark and stopped at white.
   */
  private inkOf(color: number, intensity: number | undefined): Ink {
    return pixelInk(color, this.linear, 'normal', intensity)
  }

  /**
   * The pass laying `ink`'s light over what `node` draws in white — none on a picture of bytes: a
   * caption or a shape can shine past white there, as the stroke, the fill and the gradient lay
   * their ink (`keptInk`). Kept, one per part drawn in the same render (`part`: a fill, a stroke),
   * and aimed again at each drawing: a caption is drawn again at every keystroke.
   */
  private lightUp(node: Container, { light }: Ink, part: InkPart): void {
    if (!light) return
    const ink = (this.inks[part] ??= keptInk('normal'))
    ink.aim(light)
    node.filters = [ink.filter]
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
