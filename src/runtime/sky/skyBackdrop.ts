import type { Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { partsOf } from '@/model/skyParts'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import { TO_DEGREES } from '@shared/vec3'
import { gradeForDisplay, gradeLinear, samePixels, type GradeScratch } from './grading'
import { isLinear, type LinearPanorama, type PanoramaImage } from './panorama'
import {
  readableContext,
  videoFramePixels,
  type PanoramaSource,
  type PanoramaVideo,
} from './panoramaSource'

/**
 * A panorama as the sky module's backdrop (`scene.sky = { backdrop }`, the engine's HDRI Backdrop):
 * drawn at infinity behind every surface, with no mesh, the fog and the clouds laid over it — it
 * shows what the file holds. A picture is graded onto a canvas; a picture of range (HDR, EXR) is
 * graded in linear light into float texels the engine takes as they are (`texture.data`,
 * `rgba32f`), so what is past white stays past white; a video with nothing to grade goes
 * straight to the engine's live texture, and a graded one is redrawn onto a smaller canvas at each
 * new frame. Its owner writes `part()` into `scene.sky` each time it is told it changed.
 */
type SkyBackdrop = {
  /** The backdrop part `scene.sky` is given; none while no picture is worn. */
  part(): BackdropPart | null
  /**
   * Hangs a source, which stays the caller's to release; `null` takes the picture down. Under
   * `adjustments` when given: what lands is painted once, under the grade it is meant to wear, on
   * the canvas the last picture held when it is of the same size.
   */
  hang(source: PanoramaSource | null, adjustments?: AdjustmentStack): void
  /** Turns the picture at once, and regrades only when the pixels would change. */
  setAdjustments(stack: AdjustmentStack): void
  /** Multiplies what the backdrop shows, as a scene's background intensity does. */
  setIntensity(intensity: number): void
  /** Hidden, it grades nothing: what moved meanwhile is graded once read, painted once shown. */
  setVisible(visible: boolean): void
  /** The picture as shown, for what draws it elsewhere; a video's current frame is read here. */
  shown(): PanoramaImage | null
  /** Moves on every new pixel: what caches what it drew from `shown` compare. */
  version(): number
  /** What holds the picture as shown, for a flat view that draws it whole. */
  drawable(): OffscreenCanvas | HTMLVideoElement | null
  dispose(): void
}

/** The sky module's backdrop part, as `scene.sky` takes it (`BACKDROP_RULES`): degrees. */
export type BackdropPart = { map: Texture; intensity: number; rotation: number; visible: boolean }

/**
 * Degrees the backdrop turns by under a picture not turned: the engine faces a picture's centre to
 * -z (`atan2(x, -z)`), AI Desktop Studio's mapping to +x (`atan2(z, x)`, `panorama.ts`), a quarter
 * of a turn the same way round: no mirror.
 */
const BASE_TURN = -90

/** The backdrop's turn for a picture turned `rotationY` radians, as the light's cube reads it. */
const turnOf = (rotationY: number) => rotationY * TO_DEGREES + BASE_TURN

/**
 * `sky`, what `scene.sky` is given, with `part` as its backdrop: the module switched on for it
 * alone where `sky` switches every part off — never for a picture hidden. `sky` as it is with none.
 */
export function withBackdrop<T extends object>(sky: boolean | T, part: BackdropPart | null) {
  if (!part || (sky === false && !part.visible)) return sky
  return { ...(typeof sky === 'boolean' ? partsOf(sky) : sky), backdrop: part }
}

/**
 * When a sky's owner writes `scene.sky`, which rebuilds the module and has the engine read its
 * light's whole cube again (`ecarts-moteur.md`): on a change only — the cube and the picture by
 * identity, a million numbers saying nothing a key could hold, the rest by value —, and once for
 * changes made together (`together`), as a level's sky worn moves its light, picture and grade.
 */
export function createSkyWrites(write: () => void) {
  let last: { key: string; cube: object | null; map: Texture | null } | null = null
  let holding = 0
  return {
    /** Something moved: written now, or once the changes made together are done. */
    request() {
      if (holding === 0) write()
    },
    together(change: () => void) {
      holding++
      try {
        change()
      } finally {
        // Written whatever came of it: what moved before a throw still reaches the sky.
        holding--
        if (holding === 0) write()
      }
    },
    /** Whether `settings`, `cube` and `part` moved since the last write; noted as written. */
    due(settings: unknown, cube: object | null, part: BackdropPart | null): boolean {
      const map = part?.map ?? null
      const key = JSON.stringify([settings, part && { ...part, map: null }])
      if (last && last.key === key && last.cube === cube && last.map === map) return false
      last = { key, cube, map }
      return true
    },
    /** Lets go of what was last written, its cube and its picture with it. */
    forget() {
      last = null
    },
  }
}

/** How wide a graded video is redrawn: a frame must fit in a video frame's time. */
const VIDEO_WIDTH = 1280

/**
 * A canvas and the texture that shows it, made once the canvas is the backdrop's map (a picture
 * of range paints its canvas for flat views alone). Of one size: the engine keeps a texture's
 * first size.
 */
type GradedSurface = { context: OffscreenCanvasRenderingContext2D; texture: Texture | null }

/**
 * The float texels of a picture of range and the texture that reads them. Of one size, as a data
 * texture's first size is kept: the engine copies the texels again at `needsUpdate`.
 */
type FloatSurface = LinearPanorama & { texture: Texture }

export function createSkyBackdrop(
  engine: Engine,
  options: {
    /** A video presented a frame: the world has one more to draw. */
    onFrame: () => void
    /** The part moved — another texture, a turn, an intensity, shown or not —: `part()` anew. */
    onChange: () => void
    /**
     * A still is regraded once the hand settles, not at each step of a drag: its buffer of linear
     * light, four times the picture, goes once it is painted.
     */
    settleGrade?: boolean
  },
): SkyBackdrop {
  let map: Texture | null = null
  let intensity = 1

  let surface: GradedSurface | null = null
  let floats: FloatSurface | null = null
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
  /** `graded` lags the source or the grade, moved while the backdrop hid: graded once read. */
  let gradeStale = false
  /** The canvas lags: painted once the backdrop shows or a flat view draws it, not for `shown`. */
  let canvasStale = false
  /** The float texels lag the source or the grade: written once the backdrop shows. */
  let floatStale = false

  // The owner reads `part()` and writes it (`createSkyWrites`): told only when something moved, as
  // a graded film paints the same texture at each frame.
  const changed = options.onChange

  const wear = (next: Texture | null) => {
    if (map === next) return
    map = next
    changed()
  }

  const surfaceOf = (width: number, height: number): GradedSurface => {
    surface ??= { context: readableContext(width, height), texture: null }
    // A canvas of another size: the engine reads it again, size included, at the next update.
    const { canvas } = surface.context
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    return surface
  }

  /** The picture of range the source is: the backdrop shows its float texels, the canvas is for
   *  flat views. Null for any other source. */
  const rangeImage = (): LinearPanorama | null =>
    source?.kind === 'picture' && isLinear(source.image) ? source.image : null
  const isRange = () => rangeImage() !== null

  /** The canvas's texture, let go once the map is the floats. */
  const dropCanvasTexture = () => {
    surface?.texture?.dispose()
    if (surface) surface.texture = null
  }

  /** The float texels, let go once the map is another. */
  const dropFloats = () => {
    floats?.texture.dispose()
    floats = null
  }

  /** `graded` on the canvas: the backdrop's map, unless a picture of range wears the floats. */
  const paintGraded = () => {
    canvasStale = false
    if (!graded) return
    const held = surfaceOf(graded.width, graded.height)
    held.context.putImageData(new ImageData(graded.pixels, graded.width), 0, 0)
    if (isRange()) return
    if (held.texture) held.texture.needsUpdate = true
    else held.texture = engine.texture.canvas(held.context.canvas)
    wear(held.texture)
    dropFloats()
  }

  /**
   * The source graded in linear light into the float texels, the backdrop's map: no byte between,
   * so light past white reaches the sky. Written in place for a picture of the same size, which
   * is how a live retouch lands.
   */
  const paintFloats = () => {
    floatStale = false
    const image = rangeImage()
    if (!image) return
    const { width, height } = image
    if (floats && floats.width === width && floats.height === height) {
      gradeLinear(image, stack, floats.pixels)
      floats.texture.needsUpdate = true
      wear(floats.texture)
      return
    }
    const pixels = gradeLinear(image, stack)
    const previous = floats
    const texture = engine.texture.data(pixels, width, height, 'rgba32f')
    // The rows come top first, as the canvas backdrop's do: read turned like it (the engine reads
    // a data texture unturned, `flipY` false), or the sky stands upside down.
    texture.flipY = true
    floats = { pixels, width, height, texture }
    wear(floats.texture)
    previous?.texture.dispose()
    // The canvas a picture before this one showed is the flat views' alone now: no texture of it.
    dropCanvasTexture()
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
   * them: after the backdrop's map is another, so the sky never reads a texture that was forgotten.
   */
  const dropGraded = () => {
    surface?.texture?.dispose()
    surface = null
    graded = null
    gradeStale = false
    canvasStale = false
    floatStale = false
    dropFloats()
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
  const bytesCatchUp = () => {
    if (gradeStale) gradeSource()
    if (canvasStale) paintGraded()
  }

  /** What the backdrop shows: the floats of a picture of range, the canvas otherwise. */
  const catchUp = () => {
    if (!isRange()) return bytesCatchUp()
    if (floatStale) paintFloats()
  }

  /**
   * New pixels to show. Behind a hidden backdrop they wait for `setVisible`, `shown`, `drawable`: a
   * level's sky at 4096, or a film at each frame, graded for nobody is time a frame does not have.
   */
  const regrade = () => {
    serial++
    gradeStale = true
    canvasStale = true
    floatStale = true
    // A picture of range shows its floats: its bytes wait for a flat view (`shown`, `drawable`).
    if (wanted) catchUp()
  }

  const frameArrived = () => {
    if (source?.kind !== 'video') return
    frameRequest = source.video.requestVideoFrameCallback(frameArrived)
    if (live()) serial++
    else regrade()
    options.onFrame()
  }

  /** The backdrop's map for the source and the stack as they stand. */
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
  }

  const dropVideo = () => {
    if (frameRequest !== null && source?.kind === 'video') {
      source.video.cancelVideoFrameCallback(frameRequest)
    }
    frameRequest = null
    // Taken off first: what replaces it may wait for the backdrop to show, and the sky never reads
    // a texture that was forgotten.
    if (videoTexture && map === videoTexture) wear(null)
    videoTexture?.dispose()
    videoTexture = null
  }

  return {
    part: () =>
      map && {
        map,
        intensity,
        rotation: turnOf(stack.rotationY),
        visible: wanted && source !== null,
      },
    hang(next, adjustments = stack) {
      dropVideo()
      source = next
      graded = null
      stack = adjustments
      // The film's reader is worth keeping only while a film hangs.
      if (next?.kind !== 'video') reader = null
      show()
      if (next?.kind === 'video') {
        frameRequest = next.video.requestVideoFrameCallback(frameArrived)
      }
      // Its turn and whether it shows moved too, painted or not behind a hidden backdrop.
      changed()
    },
    setAdjustments(next) {
      const moved = !samePixels(stack, next)
      stack = next
      if (moved && source) show()
      changed()
    },
    setIntensity(next) {
      if (next === intensity) return
      intensity = next
      changed()
    },
    setVisible(visible) {
      const moved = visible !== wanted
      wanted = visible
      if (visible) catchUp()
      if (moved) changed()
    },
    shown() {
      if (source?.kind === 'video' && live()) return frameOf(source)
      // A flat view reads the pixels, never the hidden backdrop's canvas: it waits until it shows.
      if (gradeStale) gradeSource()
      return graded
    },
    version: () => serial,
    drawable() {
      if (!source) return null
      if (source.kind === 'video' && live()) return source.video
      // A flat view draws the bytes: the hidden backdrop's map waits until it shows.
      bytesCatchUp()
      return surface?.context.canvas ?? null
    },
    dispose() {
      dropVideo()
      source = null
      // Off the sky first: it never reads a texture that was forgotten.
      wear(null)
      dropGraded()
    },
  }
}
