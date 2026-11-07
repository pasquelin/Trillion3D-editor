import type { Material, Mesh, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import { gradeForDisplay, samePixels, type GradeScratch } from './grading'
import type { PanoramaImage } from './panorama'
import {
  readableContext,
  videoFramePixels,
  type PanoramaSource,
  type PanoramaVideo,
} from './panoramaSource'

/**
 * A panorama on a great sphere seen from inside, as the engine's own examples hang a picture or a
 * 360° video: it shows what the file holds. A sky material, so the engine draws it as its sky: the
 * atmosphere adds none of its own there, fog and clouds lie over it, and the real-time sky light
 * sees it. A picture is graded onto a canvas; a video with nothing to grade goes straight to the
 * engine's live texture, and a graded one is redrawn onto a smaller canvas at each new frame.
 */
type SkyDome = {
  /** Take it into the scene; a pick that must pass through the sky names it in its `skip`. */
  readonly mesh: Mesh
  /**
   * Hangs a source, which stays the caller's to release; `null` takes the picture down. Under
   * `adjustments` when given: what lands is painted once, under the grade it is meant to wear, on
   * the canvas the last picture held when it is of the same size.
   */
  hang(source: PanoramaSource | null, adjustments?: AdjustmentStack): void
  /** Turns the dome at once, and regrades only when the pixels would change. */
  setAdjustments(stack: AdjustmentStack): void
  /** Multiplies what the dome shows, as a scene's background intensity does. */
  setIntensity(intensity: number): void
  /** Hidden, it grades nothing: what moved meanwhile is graded once read, painted once shown. */
  setVisible(visible: boolean): void
  /** Centres it on the camera, so it never comes closer or goes farther. */
  follow(x: number, y: number, z: number): void
  /** The picture as shown, for what draws it elsewhere; a video's current frame is read here. */
  shown(): PanoramaImage | null
  /** Moves on every new pixel: what caches what it drew from `shown` compare. */
  version(): number
  /** What holds the picture as shown, for a flat view that draws it whole. */
  drawable(): OffscreenCanvas | HTMLVideoElement | null
  dispose(): void
}

/** Half a turn: the engine's sphere lays the picture half a turn from AI Desktop Studio's mapping. */
const DOME_BASE_TURN = Math.PI

const DOME_SEGMENTS: readonly [number, number] = [96, 48]

/** How wide a graded video is redrawn: a frame must fit in a video frame's time. */
const VIDEO_WIDTH = 1280

/** A canvas and the texture that shows it. Of one size: the engine keeps a texture's first size. */
type GradedSurface = { context: OffscreenCanvasRenderingContext2D; texture: Texture }

export function createSkyDome(
  engine: Engine,
  options: {
    /** Metres. Inside the camera's far plane, and past everything the sky stands behind. */
    radius: number
    /** A video presented a frame: the world has one more to draw. */
    onFrame: () => void
    /**
     * A still is regraded once the hand settles, not at each step of a drag: its buffer of linear
     * light, four times the picture, goes once it is painted.
     */
    settleGrade?: boolean
  },
): SkyDome {
  const material: Material = engine.material.meshBasic({ sky: true, side: engine.side.back })
  const geometry = engine.geometry.sphere(options.radius, ...DOME_SEGMENTS)
  const mesh = engine.object.mesh(geometry, material)
  mesh.castShadow = false
  // A shell around everything must not stand between a surface and the sky light in its fields.
  mesh.affectDistanceFieldLighting = false
  mesh.visible = false
  mesh.rotation.y = DOME_BASE_TURN

  let surface: GradedSurface | null = null
  let reader: OffscreenCanvasRenderingContext2D | null = null
  let source: PanoramaSource | null = null
  let videoTexture: Texture | null = null
  let frameRequest: number | null = null
  let stack: AdjustmentStack = NEUTRAL_ADJUSTMENTS
  let wanted = true
  /** The picture as shown: bytes, as a canvas holds them. */
  let graded: (PanoramaImage & { pixels: Uint8ClampedArray<ArrayBuffer> }) | null = null
  const scratch: GradeScratch = {}
  let serial = 0
  /** `graded` lags the source or the grade, moved while the dome was hidden: graded once read. */
  let gradeStale = false
  /** The canvas lags: painted once the dome shows or a flat view draws it, never for `shown`. */
  let canvasStale = false

  const wear = (map: Texture | null) => {
    if (material.map !== map) material.map = map
  }

  const reveal = () => {
    mesh.visible = wanted && source !== null
  }

  const surfaceOf = (width: number, height: number): GradedSurface => {
    const held = surface?.context.canvas
    if (surface && held?.width === width && held.height === height) return surface
    const context = readableContext(width, height)
    const made = { context, texture: engine.texture.canvas(context.canvas) }
    const previous = surface
    surface = made
    // Worn first, then let go: a material never reads a texture that was forgotten.
    if (previous) {
      wear(made.texture)
      previous.texture.dispose()
    }
    return made
  }

  /** `graded` on the canvas, and the material wearing it. */
  const paintGraded = () => {
    canvasStale = false
    if (!graded) return
    const { context, texture } = surfaceOf(graded.width, graded.height)
    context.putImageData(new ImageData(graded.pixels, graded.width), 0, 0)
    texture.needsUpdate = true
    wear(texture)
  }

  /** The working size of a video, and a frame of it read at that size. */
  const frameOf = (video: PanoramaVideo): PanoramaImage => {
    const width = Math.min(VIDEO_WIDTH, video.width)
    const height = Math.max(1, Math.round((width * video.height) / video.width))
    if (reader?.canvas.width !== width || reader.canvas.height !== height) {
      reader = readableContext(width, height)
    }
    return videoFramePixels(video.video, reader, width, height)
  }

  /**
   * The graded canvas, its texture and the grade's buffers, let go once nothing is painted on
   * them: after what the material wears instead, which never reads a texture that was forgotten.
   */
  const dropGraded = () => {
    surface?.texture.dispose()
    surface = null
    graded = null
    gradeStale = false
    canvasStale = false
    scratch.bytes = undefined
    scratch.linear = undefined
  }

  /** A video shows its frames itself while there is nothing to grade on them. */
  const live = () => source?.kind === 'video' && samePixels(stack, NEUTRAL_ADJUSTMENTS)

  /** The source graded into `graded`: a still, or the frame a film shows now. */
  const gradeSource = () => {
    gradeStale = false
    const image =
      source?.kind === 'picture' ? source.image : source?.kind === 'video' ? frameOf(source) : null
    if (!image) return
    const pixels = gradeForDisplay(image, stack, scratch)
    graded = { width: image.width, height: image.height, pixels }
    if (source?.kind === 'picture' && options.settleGrade) scratch.linear = undefined
  }

  /** What lags caught up: the grade, then the canvas. */
  const catchUp = () => {
    if (gradeStale) gradeSource()
    if (canvasStale) paintGraded()
  }

  /**
   * New pixels to show. Behind a hidden dome they wait for `setVisible`, `shown` or `drawable`: a
   * level's sky at 4096, or a film at each frame, graded for nobody is time a frame does not have.
   */
  const regrade = () => {
    serial++
    gradeStale = true
    canvasStale = true
    if (wanted) catchUp()
  }

  const frameArrived = () => {
    if (source?.kind !== 'video') return
    frameRequest = source.video.requestVideoFrameCallback(frameArrived)
    if (live()) serial++
    else regrade()
    options.onFrame()
  }

  /** What the material wears for the source and the stack as they stand. */
  const show = () => {
    if (source?.kind === 'video' && live()) {
      videoTexture ??= engine.texture.video(source.video)
      wear(videoTexture)
      dropGraded()
      serial++
    } else if (source) {
      regrade()
    } else {
      wear(null)
      dropGraded()
    }
    reveal()
  }

  const dropVideo = () => {
    if (frameRequest !== null && source?.kind === 'video') {
      source.video.cancelVideoFrameCallback(frameRequest)
    }
    frameRequest = null
    // Taken off first: what replaces it may wait for the dome to show, and a material never reads
    // a texture that was forgotten.
    if (videoTexture && material.map === videoTexture) wear(null)
    videoTexture?.dispose()
    videoTexture = null
  }

  return {
    mesh,
    hang(next, adjustments = stack) {
      dropVideo()
      source = next
      graded = null
      stack = adjustments
      mesh.rotation.y = DOME_BASE_TURN + adjustments.rotationY
      // The film's reader is worth keeping only while a film hangs.
      if (next?.kind !== 'video') reader = null
      show()
      if (next?.kind === 'video') {
        frameRequest = next.video.requestVideoFrameCallback(frameArrived)
      }
    },
    setAdjustments(next) {
      const changed = !samePixels(stack, next)
      stack = next
      mesh.rotation.y = DOME_BASE_TURN + next.rotationY
      if (changed && source) show()
    },
    setIntensity(intensity) {
      material.color.setRGB(intensity, intensity, intensity)
    },
    setVisible(visible) {
      wanted = visible
      if (visible) catchUp()
      reveal()
    },
    follow(x, y, z) {
      mesh.position.set(x, y, z)
    },
    shown() {
      if (source?.kind === 'video' && live()) return frameOf(source)
      // A flat view reads the pixels, never the hidden dome's canvas: that waits until it shows.
      if (gradeStale) gradeSource()
      return graded
    },
    version: () => serial,
    drawable() {
      if (!source) return null
      if (source.kind === 'video' && live()) return source.video
      catchUp()
      return surface?.context.canvas ?? null
    },
    dispose() {
      dropVideo()
      source = null
      mesh.destroy()
      material.dispose()
      geometry.dispose()
      surface?.texture.dispose()
    },
  }
}
