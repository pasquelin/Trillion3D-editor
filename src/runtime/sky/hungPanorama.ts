import { messageOf } from '@shared/guards'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import type { FloatImage } from '@shared/domain/floatPicture'
import { isAtOrUnder } from '@shared/domain/folder'
import type { Engine } from '@/engine/loadEngine'
import { gradeLinear, reduceLinear, sameColours, samePixels } from './grading'
import type { LinearPanorama } from './panorama'
import {
  openPanorama,
  paintedPanorama,
  readableContext,
  videoFramePixels,
  type PanoramaSource,
} from './panoramaSource'
import { createSkyBackdrop } from './skyBackdrop'
import { panoramaCube, PICTURE_CUBE_SIZE, type SkyCube } from './skyLight'

/** What the light is computed from: a cube of 256 reads no finer than this, and it is quick. */
const LIGHT_WIDTH = 512
/** A video's light, read from a small frame and only so often: it follows the film, not each frame. */
const VIDEO_LIGHT_WIDTH = 128
const VIDEO_LIGHT_CUBE_SIZE = 32
const VIDEO_LIGHT_MS = 1000
const NEVER = Number.NEGATIVE_INFINITY
/** ADS's quiet before what the surfaces receive catches up with the picture a slider moved. */
const LIGHT_QUIET_MS = 120

export type HungPanorama = ReturnType<typeof createHungPanorama>

/**
 * What a backdrop reads the editor's painted float pictures through: a picture's light as
 * painted, or nothing (its file then); and each path it hangs, held until the release it answers.
 */
export type PaintedSkies = {
  lightOf: (path: string) => FloatImage | undefined
  /** `path` hung by a backdrop, until the release it answers. */
  hang: (path: string) => () => void
}

/** Why a file does not hang: it could not be read, or what it holds could not be opened. */
export type PanoramaProblem = 'missing' | 'unreadable'

/**
 * A file hung as the sky's backdrop and the cube it lights with, as the sky's viewer and a level
 * both hang one: the file opened and let go, read again when it is written or taken away, a late
 * read landing nowhere, the light following the grade once the hand settles and a film about once
 * a second.
 */
export function createHungPanorama(
  engine: Engine,
  options: {
    /** What a picture is reduced to before it is graded and shown. */
    maxWidth: number
    read: (path: string) => Promise<Uint8Array>
    /** A video presented a frame: the world has one more to draw. */
    onFrame: () => void
    /** The backdrop part moved: `backdrop.part()` is written into `scene.sky` again. */
    onBackdrop: () => void
    /** A source landed, or went. */
    onHung: () => void
    /** The cube moved, or the quiet after a grade ended and its angle may have. */
    onLight: () => void
    /** The file cannot be shown, told after the previous sky came down so as not to stand for it. */
    onProblem: (path: string, problem: PanoramaProblem, message: string) => void
    /**
     * Told a path whose file was written, or taken away alone or with its folder. A game's files
     * do not change: it passes none.
     */
    watch?: (listen: (path: string) => void) => () => void
    /**
     * The picture regraded once the hand settles, with the light, rather than at each step; it
     * turns at once. For a level's backdrop, twice as wide as the sky's tab whose sliders move it.
     */
    settleGrade?: boolean
    /**
     * The editor's float pictures painted unsaved: each path hung is held (`hang`) — what is worth
     * painting live — and one painted is hung as painted (`lightOf`, `paintedPanorama`), no file
     * written and read between. A game passes none.
     */
    painted?: PaintedSkies
  },
) {
  /**
   * While a source is hung, the backdrop's changes and the light's wait (`together`) and reach the
   * owner once, as a light when it was made and as a backdrop otherwise, rather than a sky written
   * for each. After `dispose` nothing is told: the owner that let go writes the sky itself when
   * the world stays, and a world that goes needs no write.
   */
  let deferring = false
  let missed: 'backdrop' | 'light' | null = null
  let gone = false
  const tellBackdrop = () => {
    if (gone) return
    if (deferring) missed ??= 'backdrop'
    else options.onBackdrop()
  }
  const tellLight = () => {
    if (gone) return
    if (deferring) missed = 'light'
    else options.onLight()
  }
  const backdrop = createSkyBackdrop(engine, {
    onFrame: () => {
      options.onFrame()
      followFilm()
    },
    onChange: tellBackdrop,
    settleGrade: options.settleGrade,
  })
  /** `change` made with what it tells held, and told once after it. */
  const together = (change: () => void) => {
    deferring = true
    try {
      change()
    } finally {
      deferring = false
      const told = missed
      missed = null
      if (told === 'light') options.onLight()
      else if (told === 'backdrop') options.onBackdrop()
    }
  }

  let path: string | null = null
  /** The painted picture this backdrop holds hung, and how to let it go. */
  let held: { path: string; letGo: () => void } | null = null
  let source: PanoramaSource | null = null
  /** Bumped by every request for a source, and by `dispose`: an older read lands nowhere. */
  let serial = 0
  let landing: Promise<void> = Promise.resolve()

  let stack: AdjustmentStack = NEUTRAL_ADJUSTMENTS
  /** The grade the backdrop shows: behind `stack` while a settling grade waits for the quiet. */
  let shownStack: AdjustmentStack = NEUTRAL_ADJUSTMENTS
  /** The picture reduced for the light, once a source; its cube, once a grade. */
  let lightImage: LinearPanorama | null = null
  let cube: SkyCube | null = null
  let cubeStack: AdjustmentStack | null = null
  let quiet: ReturnType<typeof setTimeout> | undefined
  /**
   * A file is being read to replace what hangs: a grade meanwhile waits for it, for what lands is
   * painted and lit under it (`hang`), and the picture on its way out is worth no regrade.
   */
  let awaited = false
  /** When a film's light was last read: `NEVER`, so a film hung has its first frame read now. */
  let filmReadAt = NEVER
  let filmContext: OffscreenCanvasRenderingContext2D | null = null

  const showGrade = (next: AdjustmentStack) => {
    shownStack = next
    backdrop.setAdjustments(next)
  }

  /**
   * The cube as the stack colours it, made again only when the colours moved; a grade left waiting
   * reaches the picture first. What ends the quiet, and what a film's light calls between.
   */
  const remakeLight = () => {
    clearTimeout(quiet)
    if (shownStack !== stack) showGrade(stack)
    if (!lightImage) {
      cube = null
    } else if (!cube || !cubeStack || !sameColours(cubeStack, stack)) {
      cubeStack = stack
      // The blur softens the picture, never what it lights: ADS's `setBackgroundBlur`.
      const lit = gradeLinear(lightImage, { ...stack, blur: 0 })
      const size = source?.kind === 'video' ? VIDEO_LIGHT_CUBE_SIZE : PICTURE_CUBE_SIZE
      cube = panoramaCube({ ...lightImage, pixels: lit }, size)
    }
    tellLight()
  }

  /** Follows a playing film, as often as the light is worth redoing. */
  function followFilm() {
    if (source?.kind !== 'video') return
    const now = performance.now()
    if (now - filmReadAt < VIDEO_LIGHT_MS) return
    filmReadAt = now
    filmContext ??= readableContext(VIDEO_LIGHT_WIDTH, VIDEO_LIGHT_WIDTH / 2)
    const frame = videoFramePixels(
      source.video,
      filmContext,
      VIDEO_LIGHT_WIDTH,
      VIDEO_LIGHT_WIDTH / 2,
    )
    lightImage = reduceLinear(frame, VIDEO_LIGHT_WIDTH)
    cube = null
    remakeLight()
  }

  const hang = (next: PanoramaSource | null) => {
    const previous = source
    source = next
    awaited = false
    // What lands is painted once, under the grade asked for, not the one the last picture wore.
    shownStack = stack
    together(() => {
      backdrop.hang(next, stack)
      previous?.release()
      cube = null
      filmReadAt = NEVER
      lightImage = next?.kind === 'picture' ? reduceLinear(next.image, LIGHT_WIDTH) : null
      if (next?.kind === 'video') followFilm()
      else remakeLight()
    })
    options.onHung()
  }

  const open = async (wanted: string, made: number) => {
    const fail = (problem: PanoramaProblem, error: unknown) => {
      if (made !== serial) return
      hang(null)
      options.onProblem(wanted, problem, messageOf(error))
    }
    const light = options.painted?.lightOf(wanted)
    if (light) return hang(paintedPanorama(light))
    let bytes: Uint8Array
    try {
      bytes = await options.read(wanted)
    } catch (error) {
      return fail('missing', error)
    }
    try {
      const opened = await openPanorama(wanted, bytes, options.maxWidth)
      if (made === serial) hang(opened)
      else opened.release()
    } catch (error) {
      fail('unreadable', error)
    }
  }

  /** Holds `wanted` hung for the painted pictures, the one held before let go. */
  const holdPainted = (wanted: string | null) => {
    if (held?.path === wanted) return
    held?.letGo()
    held = wanted && options.painted ? { path: wanted, letGo: options.painted.hang(wanted) } : null
  }

  const request = (wanted: string | null) => {
    path = wanted
    holdPainted(wanted)
    const made = ++serial
    if (!wanted) return hang(null)
    // The quiet would regrade and relight the picture on its way out: `hang` does it for the next.
    clearTimeout(quiet)
    awaited = true
    landing = open(wanted, made)
  }

  // A file written again keeps its path, so `load` alone would never read it again; one taken away,
  // alone or with its folder, must stop showing.
  const stopWatching = options.watch?.(changed => {
    if (path && isAtOrUnder(path, changed)) request(path)
  })

  return {
    backdrop,
    /** Hangs the file at `wanted`, or nothing; `false` when it is what already hangs. */
    load(wanted: string | null): boolean {
      if (wanted === path) return false
      request(wanted)
      return true
    },
    /** What hangs now. */
    source: () => source,
    /**
     * Instant on the picture, or only its turn under `settleGrade`; what the surfaces receive
     * catches up once the hand settles. While another file is read, it waits for that one.
     */
    grade(next: AdjustmentStack) {
      stack = next
      if (awaited) return
      if (options.settleGrade && source && !samePixels(shownStack, next)) {
        showGrade({ ...shownStack, rotationY: next.rotationY })
      } else {
        showGrade(next)
      }
      clearTimeout(quiet)
      quiet = setTimeout(remakeLight, LIGHT_QUIET_MS)
    },
    /** The light of what hangs, `null` while nothing does. */
    cube: () => cube,
    /** Once the last file asked for has landed or failed. */
    settled: () => landing,
    dispose() {
      serial++
      gone = true
      holdPainted(null)
      stopWatching?.()
      clearTimeout(quiet)
      backdrop.dispose()
      source?.release()
      source = null
      lightImage = null
      cube = null
      cubeStack = null
    },
  }
}
