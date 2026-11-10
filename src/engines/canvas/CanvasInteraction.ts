import { isGroup, layerById, type Layer, type Rect } from './canvasState'
import { type CanvasSelection } from './canvasSelection'
import { invert, levelOf, NO_MAP, placementOf, type Affine } from './layerSpace'
import { layerCornersOf, wholeOf, type Corners } from './handles'
import { shapeBounds } from './shapeGeometry'
import { shownBox } from '@shared/domain/png'
import type { Size } from '../core/geometry'
import { shapeOf } from './canvasEngineSupport1'
import type { LayerSurface, BrushTarget, PaintSurface } from './canvasEngineSupport1'
import { WRITING_TOOLS } from './canvasEngineSupport2'
import { colourReadRule, paintRefusal, type PaintRefusal } from './paintRule'
import { CanvasPointerStart } from './CanvasPointerStart'

export abstract class CanvasInteraction extends CanvasPointerStart {
  protected abstract activeSurface(): LayerSurface | null

  protected abstract surfaceMatrix(layer: Layer, mask: boolean, surface: LayerSurface): Affine

  protected abstract paintKey(layerId: string): string

  /**
   * Moved locally and told to React once a frame, exactly as the viewport is: routing every
   * pointer move through the store and back would put a React commit between the gesture and
   * the marquee it draws.
   */
  protected publishSelection(selection: CanvasSelection): void {
    this.selection = selection
    this.overlay.invalidate()

    this.publishingSelection = { selection }
    if (this.selectionFrame === 0) {
      this.selectionFrame = requestAnimationFrame(this.publishSelected)
    }
  }

  protected readonly publishSelected = (): void => {
    this.selectionFrame = 0
    const pending = this.publishingSelection
    this.publishingSelection = null
    if (pending) this.options.onSelection(pending.selection)
  }

  protected activeLayer(): Layer | null {
    return this.state ? layerById(this.state, this.state.activeLayerId) : null
  }

  protected documentSize(): Size {
    return { width: this.state?.width ?? 0, height: this.state?.height ?? 0 }
  }

  /**
   * The rect a layer's grips describe: what its content really occupies, in its own space.
   *
   * `contents` knows it for a photo, which `containIn` shrank and centred — its surface is mostly
   * transparent margin, and gripping that is gripping nothing. A caption and a shape carry it in
   * their own state. Only pixels painted by hand can reach every corner of the document.
   */
  protected frameOf(layer: Layer): Rect {
    // A PARAGRAPH is framed by its box and not by its words: what outgrows it is hidden, and a
    // frame drawn on the words would sit around what nobody can see.
    if (layer.kind === 'text' && layer.box) return { x: 0, y: 0, ...layer.box }

    const laid = this.laidOf(layer)
    if (laid) return laid
    if (layer.kind === 'shape') return shapeBounds(shapeOf(layer), layer.stroke?.width ?? 0)
    return wholeOf(this.documentSize())
  }

  /**
   * Where what a layer shows lies in its surface (`contents`) — for a pixel layer whose pixels were
   * written since last asked, read off them: the box of those whose alpha is past 0 (`shownBox`),
   * that layer's surface alone read back once, and kept, nothing shown included. Null when nothing
   * is shown or known: the layer is framed whole, a shape by its outline.
   */
  private laidOf(layer: Layer): Rect | null {
    const laid = this.contents.get(layer.id)
    if (laid !== undefined || layer.kind !== 'pixel') return laid ?? null
    const surface = this.surfaces.get(layer.id)
    const renderer = this.app?.renderer
    if (!surface || !renderer) return null
    const shown = shownBox(this.readStraight(renderer, { target: surface.texture }))
    this.contents.set(layer.id, shown)
    return shown
  }

  /**
   * `null` for a group, which has no texture of its own and so no box to grab. Placed as the
   * engine draws it, under its groups: a frame read off the layer's own transform stood straight
   * beside the content of a turned group.
   */
  protected cornersOf(layer: Layer): Corners | null {
    if (!this.state || isGroup(layer)) return null
    return layerCornersOf(placementOf(this.state, layer), this.frameOf(layer))
  }

  /**
   * The map the groups holding a layer draw it by — the space a drag of it is solved in, so that
   * what the hand pulls in the document is what moves in a turned or scaled group.
   */
  protected levelOfLayer(layerId: string): Affine {
    return this.state ? levelOf(this.state, layerId) : NO_MAP
  }

  /**
   * The corners of the armed layer, when there is one a grip may be taken on. Memoised on the
   * tree's identity and the armed id: an idle hover would otherwise flatten the layer tree twice
   * per pointer move, and pay for every layer in the document to answer about one.
   */
  protected activeCorners(): Corners | null {
    // The text tool shows them too: a caption whose box is never drawn is a box nobody can aim
    // at, resize, or even tell apart from the words that spill out of it.
    if (this.tool !== 'move' && this.tool !== 'text') return null
    if (this.corners.of === this.state && this.corners.tool === this.tool) return this.corners.box

    const layer = this.activeLayer()
    // The text tool shows the box of a CAPTION and of nothing else: the frame of a pixel layer
    // is the whole document, which says nothing about where the next click would type.
    const drawable = this.tool === 'text' ? layer?.kind === 'text' : true
    const box = layer && drawable && !layer.locked.position ? this.cornersOf(layer) : null
    this.corners = { of: this.state, tool: this.tool, box }
    return box
  }

  /**
   * Whether the armed tool can do nothing at all where the hand is — a group or an adjustment
   * layer under the brush, a padlock on the pixels, a layer pinned under the move tool.
   *
   * Answered by the very test the gesture will run, never by a copy of it: a cursor that
   * promises a stroke the press then refuses is worse than no cursor at all.
   */
  protected refuses(): boolean {
    const cached = this.refusal
    if (
      cached &&
      cached.of === this.state &&
      cached.tool === this.tool &&
      cached.painting === this.painting
    ) {
      return cached.value
    }

    const value = this.wouldRefuse()
    this.refusal = { of: this.state, tool: this.tool, painting: this.painting, value }
    return value
  }

  protected wouldRefuse(): boolean {
    if (this.tool === 'move') {
      const layer = this.activeLayer()
      return !layer || layer.locked.position
    }
    // The wand and the quick selection read rather than write: as `readCells` reads them.
    if (this.tool === 'wand' || this.tool === 'quickSelect')
      return (
        !this.state ||
        colourReadRule(this.state, this.activeLayer(), this.wand.sampleAll, this.gradesPixels()) !==
          null
      )

    return WRITING_TOOLS.has(this.tool) && this.paintRefused() !== null
  }

  /**
   * What `read` answers with `layerId` armed and the brush aimed at `surface`, resolved by ID and
   * synchronously — what a call needs. Arming a layer and painting on it in one turn cannot wait
   * for the state to come back down through React.
   *
   * Always at the PIXELS unless told: which surface the bar happens to aim at is a state of the
   * hand, and a call that names a layer must not dig its mask instead.
   */
  protected aimedAt<T>(layerId: string | null, surface: PaintSurface, read: () => T): T {
    const state = this.state
    if (layerId === null || !state) return read()

    const painting = this.painting
    this.state = { ...state, activeLayerId: layerId }
    this.painting = surface
    try {
      return read()
    } finally {
      // The same OBJECT, not an equal one: `refuses` caches on its identity.
      this.state = state
      this.painting = painting
    }
  }

  /** `paintTarget` for a layer named by a call — see `aimedAt`. */
  protected paintTargetOf(
    layerId: string | null,
    surface: PaintSurface = 'pixels',
  ): BrushTarget | null {
    return this.aimedAt(layerId, surface, () => this.paintTarget())
  }

  /**
   * Where the brush lands on the armed layer — its surface, and the way back into its pixels — or
   * why it cannot: the rule a layer is held to (`paintRefusal`), or a surface not built yet. The
   * one answer the cursor, the press, a call and the menus read.
   */
  protected aim(): BrushTarget | PaintRefusal {
    const state = this.state
    const layer = this.activeLayer()
    const mask = this.painting === 'mask'
    if (!state || !layer) return 'noLayer'
    const refused = paintRefusal(state, layer, mask)
    if (refused) return refused
    const surface = this.activeSurface()
    if (!surface) return 'paintBusy'
    // Laid without the blends and the GLSL ES 3.00 passes it is written with, a write corrupts
    // the layer: they come with WebGL 2 alone (`registerStrokeBlends`).
    if (!this.strokeBlends) return 'paintNoWebGL'
    // A float picture the page cannot draw: written in bytes, its light past 1 would be lost.
    if (!this.floatsHeld) return 'paintNoFloat'
    const toDocument = this.surfaceMatrix(layer, mask, surface)
    const toSurface = invert(toDocument)
    if (!toSurface) return 'paintCrushed'
    return {
      key: this.paintKey(layer.id),
      surface,
      toSurface,
      toDocument,
      paints: this.painting,
      keepsAlpha: !mask && layer.locked.alpha,
      linear: !mask && this.linear,
    }
  }

  /** Why the brush cannot land where it aims, or null when it can — see `aim`. */
  protected paintRefused(): PaintRefusal | null {
    const aimed = this.aim()
    return typeof aimed === 'string' ? aimed : null
  }

  /** The surface a stroke lands on, and the way back into its pixels; null when refused. */
  protected paintTarget(): BrushTarget | null {
    const aimed = this.aim()
    return typeof aimed === 'string' ? null : aimed
  }
}
