import { Matrix, type Application, type Sprite } from 'pixi.js'
import { mountApplication } from '../core/mount'
import { onPaletteChange } from '../core/palette'
import { type CanvasState } from './canvasState'
import { PixelPatches } from './PixelPatches'
import { registerStrokeBlends } from './strokeBlends'
import { LayerStyler } from './layerStyler'
import { sameSize, type Size } from '../core/geometry'
import { pour } from './canvasEngineSupport2'
import { floatSupport, poolHeld, renderInFormat } from './floatSurfaces'
import { BYTES, isFloatFormat, surfaceFormatOf, textureLike } from './surfaceFormat'
import { viewTransform } from './viewTransform'
import { NO_MAP, type Affine } from './layerSpace'
import type { LayerSurface } from './canvasEngineSupport1'
import { CanvasStateBinding } from './CanvasStateBinding'

export abstract class CanvasDocument extends CanvasStateBinding {
  protected abstract readPalette(canvas: HTMLCanvasElement): void

  protected abstract readonly onPointerDown: (event: PointerEvent) => void

  protected abstract readonly onDoubleClick: (event: MouseEvent) => void

  protected abstract readonly onPointerMove: (event: PointerEvent) => void

  protected abstract readonly onPointerLeave: () => void

  protected abstract readonly onPointerUp: (event: PointerEvent) => void

  protected abstract readonly onKeyDown: (event: KeyboardEvent) => void

  protected abstract readonly onKeyUp: (event: KeyboardEvent) => void

  protected abstract readonly onBlur: () => void

  protected abstract readonly onWheel: (event: WheelEvent) => void

  protected abstract measure(): void

  /**
   * The stack made real on the GPU, each class adding its part (`syncStage`), then what waited for
   * the pixels the stage brought in (`drainAwaited`): last, after the most derived part — the stage
   * whole, the mask's view back on top of it —, so no class has to remember it.
   */
  protected reconcile(): void {
    this.syncStage()
    this.drainAwaited()
  }

  protected abstract syncStage(): void

  protected abstract drainAwaited(): boolean

  protected abstract render(): void

  protected abstract forgetHover(): void

  public abstract dropCrop(): void

  protected abstract frameDocument(): void

  protected abstract forgetHeld(): void

  protected abstract dropStroke(): void

  async mount(host: HTMLElement): Promise<void> {
    const mounting = (this.mounting += 1)
    const app = await mountApplication(
      {
        resizeTo: host,
        backgroundAlpha: 0,
        // Nothing here animates by itself: every change calls `render`. Left on, Pixi would draw
        // the whole stage sixty times a second for a document nobody is touching.
        autoStart: false,
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio,
        // The advanced blend modes read the back buffer. Without it WebGL warns once and
        // composites every one of them as `normal`.
        useBackBuffer: true,
        // Asked for by name: the blends the strokes write with exist on WebGL alone.
        preference: 'webgl',
      },
      // The mount counter rather than `disposed`: it also catches a remount onto the same
      // engine, where the first `init` resolves after the second has claimed the element.
      () => mounting !== this.mounting,
    )
    if (!app) return
    this.finishMount(app, host)
  }

  private finishMount(app: Application, host: HTMLElement): void {
    const canvas = app.canvas
    canvas.style.display = 'block'
    canvas.style.width = '100%'
    canvas.style.height = '100%'

    this.app = app
    this.strokeBlends = registerStrokeBlends(app.renderer)
    if (!this.strokeBlends) this.options.onNoWebGL()
    this.holdFloats(app)
    this.patches = new PixelPatches(app.renderer, this.options.onPixelsDropped)
    this.styler = new LayerStyler(app.renderer, error =>
      this.options.onProblem('layer styles', error),
    )
    this.screenClip.addChild(this.world)
    this.screenClip.mask = this.frameMask
    app.stage.addChild(this.screenClip, this.frameMask)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    this.attachHost(host)
    // Once in the page: the tokens are read off the canvas's own style. The theme can change while
    // a document is open, and the overlay is the one surface holding its colours in JavaScript.
    this.readPalette(canvas)
    this.stopPaletteWatch = onPaletteChange(() => this.readPalette(canvas))

    // React pushed the state while `init` was still in flight — it always does, the effect that
    // pushes it runs in the same flush as the one that mounts. Reconciling directly rather than
    // through `apply`, whose guard would see the state it already holds and do nothing: that is
    // the difference between a document that opens paintable and one that opens empty.
    this.reconcile()
    this.render()
  }

  /**
   * A float picture's engine set up to hold it in the floats the page can (`floatSupport`): its
   * own, else halves — where full floats neither blend nor filter, a sky's light kept to three
   * digits —, its passes drawn in textures of that format (`renderInFormat`), and the screen shown
   * through the view's exposure and tone map (`viewTransform`) — on the clip around the world,
   * never on the world, which a save and a read draw. Where no float draws, or where Pixi's pool is
   * no longer what the passes are kept apart in (`poolHeld`), it is held in bytes of sRGB, shown cut
   * at 1, and every write and save refused (`paintNoFloat`), the reason said once.
   */
  private holdFloats(app: Application): void {
    const asked = this.surfaceFormat
    if (!isFloatFormat(asked)) return
    const pooled = poolHeld()
    const held = [asked, surfaceFormatOf('half')].find(one => floatSupport(app.renderer, one))
    const format = pooled ? held : undefined
    if (format !== asked) this.heldIn = format ?? BYTES
    // Held in bytes, it is held in sRGB (`bytesOfLight`): no light for the view to show.
    if (!format) return this.options.onNoFloat(pooled ? 'page' : 'library')
    renderInFormat(app.renderer, format)
    this.viewing = viewTransform()
    this.viewing.show(this.view.exposure, this.view.toneMap)
    this.viewScreen(true)
  }

  /**
   * Lays the engine's surface into `host` — its canvas, then the overlay that draws over it — and
   * listens there: the pointer, the wheel, the element's size. What mounting and moving share.
   */
  protected attachHost(host: HTMLElement): void {
    const app = this.app
    if (!app) return
    host.appendChild(app.canvas)
    this.overlay.mount(host)
    host.addEventListener('pointerdown', this.onPointerDown)
    host.addEventListener('dblclick', this.onDoubleClick)
    host.addEventListener('pointermove', this.onPointerMove)
    host.addEventListener('pointerleave', this.onPointerLeave)
    host.addEventListener('wheel', this.onWheel, { passive: false })
    this.host = host
    app.resizeTo = host
    this.resizer?.disconnect()
    this.resizer = new ResizeObserver(() => this.measure())
    this.resizer.observe(host)
    this.measure()
  }

  /** Stops listening on the element the engine filled — `attachHost` undone, but the canvas. */
  protected detachHost(host: HTMLElement | null): void {
    host?.removeEventListener('pointerdown', this.onPointerDown)
    host?.removeEventListener('dblclick', this.onDoubleClick)
    host?.removeEventListener('pointermove', this.onPointerMove)
    host?.removeEventListener('pointerleave', this.onPointerLeave)
    host?.removeEventListener('wheel', this.onWheel)
    this.resizer?.disconnect()
    this.resizer = null
  }

  /** Reflects a state it never computes: layers appear, reorder and fade from here only. */
  apply(state: CanvasState): void {
    const previous = this.state
    const resized = previous?.width !== state.width || previous?.height !== state.height
    this.state = state
    this.overlay.invalidate()
    if (resized) this.frameMask.clear().rect(0, 0, state.width, state.height).fill(0xffffff)

    // Above the guard below on purpose: arming another layer keeps `layers` identical, so this
    // is the one path a box can move under a still pointer without the tree changing at all.
    if (previous !== state) this.forgetHover()

    // Dragging a guide rewrites the state sixty times a second and touches no pixel: walking the
    // tree and re-rendering the stage for it would be a full GPU frame per pointer move.
    if (previous && previous.layers === state.layers && !resized) return

    // A frame is placed against a document that no longer exists: a quarter turn or a resample
    // under it would leave ⏎ cropping to a rectangle outside the picture, which recuts every
    // surface to nothing and throws the undo tiles away with them.
    this.applyDocumentChange(previous, state, resized)
  }

  private applyDocumentChange(
    previous: CanvasState | null,
    state: CanvasState,
    resized: boolean,
  ): void {
    if (resized) this.dropCrop()
    // What no edit recut first keeps its corner — an undo of a canvas that only grew, which kept
    // nothing to pour back, hands the room it added back this way.
    if (previous && resized) this.resurface(state, () => NO_MAP)
    this.reconcile()
    if (resized && this.framed) this.frameDocument()
    this.render()
  }

  /**
   * Rebuilds every surface at the document's new size, masks included, and carries the old picture
   * into it. Until this existed a texture was allocated once, at whatever size the document had
   * when the layer was born, and never grew: a quarter turn left the layers outside the frame,
   * and merging or flattening had nowhere document-sized to compose into.
   *
   * `carry` says where each surface's old texels land in its new texture: where a crop recuts it
   * (`reframed`), stretched across it for Image size, at the same place otherwise. It has to be
   * carried here rather than through the layer transforms alone: a surface is document-sized, so
   * the new one only has room for the part that is kept.
   *
   * A surface already at that size is left alone: the crop recuts the pixels before the command
   * that reports the new frame, and the `apply` that follows must not undo its work.
   *
   * Shrinking loses what falls outside, and the undo tiles go with it: the frame comes back on
   * ⌘Z, the pixels it cut away do not — unless the edit kept them (`keepSurfaces`).
   */
  protected resurface(size: Size, carry: (key: string, old: Size) => Affine): void {
    if (!this.app || this.surfaces.size === 0) return

    let recut = false
    for (const [key, surface] of this.surfaces) {
      if (sameSize(surface.texture, size)) continue
      recut = true
      const into = carry(key, surface.texture)
      this.retexture(key, surface, size, carried => carried.setFromMatrix(matrixOf(into)))
    }

    if (recut) {
      this.dropRecordings()
      this.forgetHeld()
      // A caption and a shape are drawn again from their state at their own place, which a crop
      // moves with the frame (`reframed`): the recut copy of their old drawing is not kept.
      this.drawings.clear()
    }
  }

  /**
   * Gives a surface a new texture of `size`, drawn from its old one by `carry` — or left clear for
   * the caller to fill — and frees the old: a recut, a resample, a quarter turn, a crop undone.
   */
  protected retexture(
    key: string,
    surface: LayerSurface,
    size: Size,
    carry?: (carried: Sprite) => void,
  ): void {
    const renderer = this.app?.renderer
    if (!renderer) return
    this.abandonStroke()
    const texture = textureLike(surface.texture, size)
    if (carry) pour(renderer, surface.texture, texture, carry)
    surface.sprite.texture = texture
    surface.texture.destroy(true)
    surface.texture = texture
    this.wrote(key)
  }

  /**
   * Cuts the stroke under way short before a surface is rebuilt under it — a crop, a resample, a
   * quarter turn, an undo of one: its coverage and its recording name tiles of the old surface,
   * which is let go, and laid again over the new one they wrote those tiles in the wrong place.
   * What it laid is carried with the surface. Its recording is thrown away rather than ended: ended,
   * it would add an entry from inside the edit being applied, over tiles of a texture let go. The
   * hand's later moves lay nothing, and its release records nothing.
   */
  protected abandonStroke(): void {
    if (!this.stroking) return
    this.dropStroke()
    this.patches?.cancel()
  }

  /**
   * Throws every recording away (`PixelPatches.dropAll`), the stroke under way cut short first:
   * its buffer lays the open recording's photographs back, and they go with it.
   */
  protected dropRecordings(): void {
    this.abandonStroke()
    this.patches?.dropAll()
  }
}

/**
 * A plain map as the matrix Pixi places a node by — written into `into` when given: a node copies
 * the matrix it is placed by, so a dab reuses one. Here rather than beside `Affine`: `layerSpace`
 * is arithmetic the menus read too, and must not pull Pixi in with it.
 */
export function matrixOf(map: Affine, into = new Matrix()): Matrix {
  into.set(map.a, map.b, map.c, map.d, map.tx, map.ty)
  return into
}
