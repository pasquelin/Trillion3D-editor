import { Assets } from 'pixi.js'
import { colourOf } from '@shared/domain/color'
import { tokenAsFont } from '../core/palette'
import { type Rect } from './canvasState'
import { selectionOutlines } from './canvasSelection'
import { type Corners } from './handles'
import type { Point } from '../core/geometry'
import {
  RULER_SIZE,
  type OverlayScene,
  type PathChrome,
  type PendingShape,
  type SliceChrome,
  type ToolChrome,
} from './CanvasOverlay'
import { fitTo, toDocument } from './viewport'
import { shapePaint } from './shapeGeometry'
import { RULER_FAMILY, RULER_FONT_SIZE, readColors, released } from './canvasEngineSupport2'
import { CanvasEditing } from './CanvasEditing'

export abstract class CanvasSurface extends CanvasEditing {
  protected abstract readonly onPointerDown: (event: PointerEvent) => void

  protected abstract readonly onDoubleClick: (event: MouseEvent) => void

  protected abstract readonly onPointerMove: (event: PointerEvent) => void

  protected abstract readonly onPointerLeave: () => void

  protected abstract readonly onWheel: (event: WheelEvent) => void

  protected abstract readonly onPointerUp: (event: PointerEvent) => void

  protected abstract readonly onKeyDown: (event: KeyboardEvent) => void

  protected abstract readonly onKeyUp: (event: KeyboardEvent) => void

  protected abstract readonly onBlur: () => void

  protected abstract setCropping(rect: Rect | null): void

  protected abstract dropClipping(): void

  protected abstract render(): void

  protected abstract activeCorners(): Corners | null

  protected abstract refuses(): boolean

  /** The paths the overlay shows, with the anchors of the one the pen edits. */
  protected abstract pathChrome(): PathChrome[]

  protected abstract sliceChrome(): SliceChrome[]

  /**
   * The first sight of a document, and the reframing a resized frame calls for. ⌘0 does NOT come
   * through here: it is a command, and it goes through the same store path as the zoom bar.
   */
  protected frameDocument(): void {
    if (!this.state || this.hostSize.width === 0) return
    this.framed = true
    const document = { width: this.state.width, height: this.state.height }
    const inset = this.view.rulers ? RULER_SIZE : 0
    this.moveTo(fitTo(document, this.hostSize, inset))
  }

  dispose(): void {
    this.mounting += 1
    this.detachHost(this.host)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.stopPaletteWatch?.()
    this.stopPaletteWatch = null
    cancelAnimationFrame(this.publishFrame)
    cancelAnimationFrame(this.selectionFrame)
    cancelAnimationFrame(this.cropFrame)
    this.overlay.dispose()
    this.patches?.dispose()
    this.patches = null
    this.releaseLoadedPictures()
    this.disposeSurfaces()
    this.disposeCanvasState()
    this.app?.destroy({ removeView: true }, { children: true, texture: true, textureSource: true })
    this.app = null
    this.host = null
  }

  private releaseLoadedPictures(): void {
    for (const url of this.loaded) {
      if (released(url)) void this.releasePicture(url)
    }
    this.loaded.clear()
  }

  private async releasePicture(url: string): Promise<void> {
    try {
      await Assets.unload(url)
    } catch (error) {
      this.options.onProblem(url, error)
    }
  }

  private disposeSurfaces(): void {
    this.applied = null
    for (const surface of this.surfaces.values()) surface.texture.destroy(true)
    this.surfaces.clear()
    this.forgetHeld()
    this.contents.clear()
    this.stacking = ''
    this.setCropping(null)
    for (const container of this.groups.values()) container.destroy()
    this.groups.clear()
    for (const pass of this.adjustments.values()) {
      pass.filter.destroy()
      pass.destroy()
    }
    this.adjustments.clear()
    for (const clip of this.clips.values()) this.destroyClip(clip)
    this.clips.clear()
  }

  private disposeCanvasState(): void {
    this.pendingMaskFills.clear()
    this.pendingSnapshots.clear()
    for (const picture of this.pendingPictures.values()) picture.destroy(true)
    this.pendingPictures.clear()
    this.drawings.clear()
    this.dropClipping()
    this.dropSampling()
    this.dropLocking()
    this.isolation?.destroy()
    this.isolation = null
    this.stamp.destroy()
    // The filter is not the stamp's to free: it is held here, and a destroyed Graphics takes
    // only what it made itself.
    for (const pass of this.softener) pass.destroy()
  }

  /** Lets go of what a gesture's writes put the alpha back with, the gesture being over. */
  protected dropLocking(): void {
    const locking = this.locking
    this.locking = null
    if (!locking) return
    // The reader's texture is a surface: not its to free.
    locking.sheet.destroy({ children: true, texture: false, textureSource: false })
    locking.reader.destroy({ texture: false, textureSource: false })
    locking.pass.destroy()
    locking.before?.destroy(true)
    locking.after?.destroy(true)
  }

  /**
   * Lets go of what a stroke that reads its surface laid its dabs with — its nodes, its textures,
   * the pass it drew through — the stroke being over.
   */
  protected dropSampling(): void {
    const sampling = this.sampling
    this.sampling = null
    if (!sampling) return
    // The textures are not the sprites' to free — the reader's is the surface itself: they go
    // below, each once.
    const nodes = { children: true, texture: false, textureSource: false }
    sampling.masked.destroy(nodes)
    sampling.content.destroy(nodes)
    sampling.reader.destroy(nodes)
    sampling.cut?.destroy()
    for (const filter of sampling.rework?.filters ?? []) filter.destroy()
    for (const held of [sampling.scratch, sampling.disc, sampling.patch]) held?.destroy(true)
  }

  protected readPalette(canvas: HTMLCanvasElement): void {
    this.colors = readColors(canvas)
    this.rulerFont = tokenAsFont(canvas, '--text-micro', RULER_FONT_SIZE, RULER_FAMILY)
    this.overlay.invalidate()
  }

  protected measure(): void {
    const host = this.host
    if (!host) return

    // Before anything reads the box: Pixi honours `resizeTo` through a `window.resize` listener
    // and nothing else, so a Dockview splitter, which resizes no window, left the picture at its
    // mounted size while the overlay, which observes the host, followed. The handles then sat
    // beside the layer they belong to. Here rather than in a second observer so the order is
    // stated: the renderer takes the new box, then the overlay is measured against it.
    this.app?.resize()

    this.bounds = host.getBoundingClientRect()
    this.hostSize = { width: host.clientWidth, height: host.clientHeight }
    this.overlay.resize(this.hostSize)
    this.options.onHost(this.hostSize)
    // The document has never been framed, and now there is something to frame it in.
    if (!this.framed && this.hostSize.width > 0) this.frameDocument()
    this.render()
  }

  private toolChrome(): ToolChrome {
    return {
      crop: this.cropping,
      handles: this.activeCorners(),
      lit: this.hover?.kind === 'handle' ? this.hover.id : null,
      pending: this.pendingShape(),
      textBox: this.textBox,
      overflowing: this.overflowing.has(this.state?.activeLayerId ?? ''),
      selection: this.selection,
      marquee: this.marquee,
      brushMark: this.pointer && this.ringed() && !this.refuses() ? this.brushMark() : null,
      gradient: this.gesture.kind === 'gradient' ? this.gesture : null,
      cloneSource: this.cloneMark(),
      paths: this.pathChrome(),
      slices: this.sliceChrome(),
    }
  }

  /**
   * Where the clone stamp reads: the point read last while a stroke runs; else, once a stroke has
   * fixed the offset, where the next press would read from under the hand; else the source.
   */
  private cloneMark(): Point | null {
    if (this.tool !== 'clone') return null
    if (this.sampling) return this.sampling.at
    const offset = this.cloneOffset
    if (!offset || !this.pointer) return this.cloneSource
    const under = toDocument(this.view.viewport, this.pointer)
    return { x: under.x + offset.x, y: under.y + offset.y }
  }

  protected scene(): OverlayScene | null {
    if (!this.state) return null

    return {
      viewport: this.view.viewport,
      host: this.hostSize,
      document: { width: this.state.width, height: this.state.height },
      showRulers: this.view.rulers,
      showGuides: this.view.guides,
      showGrid: this.view.grid,
      resolution: this.app?.renderer.resolution ?? window.devicePixelRatio,
      guides: this.state.guides,
      activeGuideId: this.gesture.kind === 'guide' ? this.gesture.id : null,
      pointer: this.pointer,
      colors: this.colors,
      rulerFont: this.rulerFont,
      language: this.language,
      marching: this.marching(),
      // Handed over whole rather than gated here: every painter already returns on nothing to
      // draw, and a gate repeating those guards is one a new decoration gets forgotten from —
      // silently, since nothing would fail, it would simply never appear.
      tools: this.toolChrome(),
    }
  }

  /**
   * Whether anything on screen is dashed, which is what keeps the overlay's frame loop alive.
   * Kept beside what draws the ants: a fifth dashed surface that forgot to say so would simply
   * stand still.
   */
  protected marching(): boolean {
    return (
      selectionOutlines(this.selection).length > 0 ||
      selectionOutlines(this.marquee).length > 0 ||
      this.cropping !== null ||
      this.textBox !== null
    )
  }

  /**
   * The shape under the hand, dressed in the paint it will be committed with (`shapePaint`) — the
   * overlay draws what will land, not a marquee around where it will.
   */
  protected pendingShape(): PendingShape | null {
    const shape = this.pending
    if (!shape) return null

    const { fill, stroke } = shapePaint(shape.kind, this.brush.color, this.brush.size)
    return {
      shape,
      fill: fill === null ? null : colourOf(fill),
      stroke: stroke && { color: colourOf(stroke.color), width: stroke.width },
    }
  }
}
