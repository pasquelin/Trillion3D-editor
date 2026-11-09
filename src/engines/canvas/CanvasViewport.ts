import { Assets, Container, Sprite, Texture } from 'pixi.js'
import { type GroupLayer, type PixelLayer, type Transform } from './canvasState'
import { sameSize, type Size } from '../core/geometry'
import type { CanvasTool } from './canvasTool'
import { laidIn, sameViewport, type CanvasView, type Viewport } from './viewport'
import { hangPasses, lease } from './canvasEngineSupport2'
import { CanvasLayerGradings } from './CanvasLayerGradings'
import { isMaskKey } from './compositor'
import { BYTES, formatOf } from './surfaceFormat'

export abstract class CanvasViewport extends CanvasLayerGradings {
  protected abstract place(target: Container, transform: Transform, box: Size): void

  protected abstract render(): void

  protected abstract forgetHover(): void

  public abstract dropCrop(): void

  protected abstract closeStroke(): void

  protected syncGroup(layer: GroupLayer, box: Size): void {
    let container = this.groups.get(layer.id)
    if (!container) {
      container = new Container({ label: layer.id })
      this.groups.set(layer.id, container)
    }

    container.visible = layer.visible
    // A group composites on itself before the stack sees it, which is what an offscreen pass
    // does — and a pass is the only way v8 offers to ask for one. Without it a container's
    // `blendMode` is merely inherited, and every child overwrites it with its own.
    //
    // Only where it would show, because the pass costs a render target per group.
    const composed = layer.isolation === 'isolate' || layer.blend !== 'normal'
    // Its adjustments grade what it composes, its opacity fades the composite, and its blend lays
    // it over what is under it — passes, since Pixi lays a node's passes in the passes' own blend
    // and never in the node's. Each is that offscreen pass already. Neither its blend nor its
    // opacity is written on the node: the nodes inside that inherit its blend — a clip's host, a
    // layer drawn apart — would take it, and its alpha multiplies into each child, so two
    // overlapping layers of a group at 50 % showed through each other.
    container.alpha = 1
    const graded = this.gradingsOf(layer)
    const fade = this.fadeOf(layer)
    const blend = this.blendPassOf(layer.blend)
    const own = [...graded, ...(fade ? [fade] : []), ...(blend ? [blend] : [])]
    hangPasses(container, own.length > 0 ? own : composed ? [this.isolationPass()] : [])
    // A group holds no texture, so the document is the box its origin is a fraction of.
    this.place(container, layer.transform, box)
  }

  /**
   * Draws a picture into a layer's texture, laid inside the document without deforming it.
   *
   * `url` is a project file (`/@project/<project id>/<path>`, which the page's service worker
   * answers from that project) or a blob URL of saved pixels: the engine knows no file system of its
   * own.
   *
   * The version it wrote when the picture filled the surface pixel for pixel — a saved layer read
   * back, whose bytes then stand for it until it is painted on — else null. `fit` is the layer's
   * (`laidIn`): shrunk to fit, at its own size, or stretched over the whole document.
   */
  async loadInto(
    layerId: string,
    url: string,
    clear = false,
    fit?: PixelLayer['fit'],
  ): Promise<number | null> {
    const mounting = this.mounting
    const surface = this.surfaces.get(layerId)
    if (!surface || !this.app || !this.state) return null

    // The scheme carries no extension, so nothing in the URL tells Pixi what to make of it.
    const texture = await Assets.load({ src: url, parser: 'texture' })
    // Leased only by a mounting still up: one disposed during the load released its leases
    // already, and a lease taken now would keep the window's cache holding it for good.
    if (mounting !== this.mounting) return null
    if (!this.loaded.has(url)) {
      this.loaded.add(url)
      lease(url)
    }
    if (this.surfaces.get(layerId) !== surface) return null
    const renderer = this.app?.renderer
    if (!renderer || !this.state) return null
    return this.drawLoadedTexture(layerId, texture, { clear, fit }, renderer, surface)
  }

  /**
   * A picture already decoded — reduced past the largest side a picture has (`fitted`) — drawn into
   * a layer's surface as `loadInto` lays one, then let go: no cache holds it.
   */
  protected drawBitmap(layerId: string, bitmap: ImageBitmap, fit: PixelLayer['fit']): void {
    const surface = this.surfaces.get(layerId)
    const renderer = this.app?.renderer
    try {
      if (!surface || !renderer) return
      const texture = Texture.from(bitmap, true)
      try {
        this.drawLoadedTexture(layerId, texture, { clear: false, fit }, renderer, surface)
      } finally {
        texture.destroy(true)
      }
    } finally {
      bitmap.close()
    }
  }

  /**
   * Draws a loaded picture into a layer's surface, laid as `loadInto` says — on a float picture's
   * light, bytes in sRGB laid as the light they show. The version written when it filled the
   * surface pixel for pixel, else null.
   */
  protected drawLoadedTexture(
    layerId: string,
    texture: Texture,
    { clear, fit }: { clear: boolean; fit?: PixelLayer['fit'] },
    renderer: NonNullable<NonNullable<typeof this.app>['renderer']>,
    surface: NonNullable<ReturnType<typeof this.surfaces.get>>,
  ): number | null {
    if (!this.state) return null
    const laid = clear
      ? { x: 0, y: 0, width: texture.width, height: texture.height }
      : laidIn(texture, { width: this.state.width, height: this.state.height }, fit)
    this.contents.set(layerId, laid)
    this.corners = { of: null, tool: null, box: null }
    this.overlay.invalidate()
    const sprite = new Sprite(texture)
    sprite.position.set(laid.x, laid.y)
    sprite.setSize(laid.width, laid.height)
    // Bytes in sRGB on a float picture's light: laid as the light they show (`linearPass`).
    if (this.linear && !isMaskKey(layerId) && formatOf(texture) === BYTES)
      sprite.filters = [this.linearizing]

    renderer.render({ container: sprite, target: surface.texture, clear })
    sprite.destroy()
    const version = this.wrote(layerId)
    this.render()
    return clear && sameSize(texture, surface.texture) ? version : null
  }

  /**
   * What the rulers are graduated in. Pushed like the view rather than read off
   * `documentElement.lang`: that attribute is a projection written for screen readers, and it
   * carries no notification — the rulers would keep the language they were mounted in while the
   * inspector beside them changed.
   */
  setLanguage(language: string): void {
    if (language === this.language) return
    this.language = language
    this.overlay.invalidate()
  }

  /** Pan, zoom, and what the overlay shows. Pushed in, never read out: React owns it. */
  setView(view: CanvasView): void {
    // Only the engine's own viewport coming back is stale — taking it would snap the canvas to
    // where the pan was a frame ago. Anything else is a command (⌘0 during a trackpad glide,
    // typically), and swallowing it would lose it in both the engine and the store.
    const echo = this.published !== null && sameViewport(view.viewport, this.published)
    const viewing = this.viewing
    const exposed =
      viewing !== null &&
      (view.exposure !== this.view.exposure || view.toneMap !== this.view.toneMap)
    this.view = { ...view, viewport: echo ? (this.publishing ?? view.viewport) : view.viewport }
    // A float picture's exposure or tone map: what shows its light is drawn again, no pixel written.
    if (exposed) {
      viewing.show(view.exposure, view.toneMap)
      this.exposureChanged()
    }
    // The overlay hears about EVERY view, not only the ones that move the world: the rulers, the
    // guides and the snapping live in this same object, and they change with the viewport still.
    this.overlay.invalidate()
    // Drawn once: by the move when the viewport moved too, else for the exposure alone.
    if (!this.applyViewport() && exposed) this.render()
  }

  /**
   * A float picture's exposure or tone map changed: what shows its light through the view hears it
   * — the screen is drawn again by `setView` itself.
   */
  protected exposureChanged(): void {}

  /** Moves the world to the view's viewport, and draws it there; false when it had not moved. */
  protected applyViewport(): boolean {
    const shown = this.view.viewport
    // Nothing moved since it was last APPLIED, so nothing is redrawn: every frame of a pan comes
    // through here twice — the pointer, then the store's echo — and the second composited the
    // whole document again over identical numbers. Against what was APPLIED and not against the
    // node, whose default a mount already matches.
    if (this.applied && sameViewport(this.applied, shown)) return false
    this.applied = shown

    this.world.position.set(shown.x, shown.y)
    this.world.scale.set(shown.scale)
    this.frameMask.position.set(shown.x, shown.y)
    this.frameMask.scale.set(shown.scale)
    // A zoom slides the grips out from under a still hand. Not while a gesture is open: that one
    // owns the cursor — a pan holds `grabbing` across every frame it moves the view by.
    if (this.gesture.kind === 'none') this.forgetHover()
    this.overlay.invalidate()
    this.render()
    return true
  }

  /**
   * Moves the view now and tells React once a frame. Routing every pointer move through the store
   * and back would put a React commit between the gesture and the pixels it moves — the zoom
   * readout is the only thing that needs to hear about it, and it can hear about it a frame later.
   */
  protected moveTo(viewport: Viewport): void {
    this.view = { ...this.view, viewport }
    this.applyViewport()

    this.publishing = viewport
    if (this.publishFrame === 0) this.publishFrame = requestAnimationFrame(this.publish)
  }

  protected readonly publish = (): void => {
    this.publishFrame = 0
    const viewport = this.publishing
    this.publishing = null
    if (!viewport) return

    this.published = viewport
    this.options.onViewport(viewport)
  }

  setTool(tool: CanvasTool): void {
    // A frame belongs to the tool that placed it: leaving it up under the brush would keep ⏎
    // bound to a crop nothing on screen still explains.
    if (tool !== 'crop') this.dropCrop()
    // A stroke belongs to the tool that began it: it would go on laying that tool's dabs — the
    // clone stamp's copy, say — under a bar that shows another.
    if (tool !== this.tool) this.closeStroke()
    this.tool = tool
    // The chrome belongs to the tool that draws it: without this the move tool's grips stayed on
    // screen under the brush until something else happened to invalidate.
    this.forgetHover()
  }
}
