import { messageOf } from '@shared/guards'
import { directionFromAngles, type SphericalAngles } from '@shared/domain/angles'
import { NEUTRAL_ADJUSTMENTS, type AdjustmentStack } from '@shared/domain/adjustments'
import {
  CUBE_FACES,
  DEFAULT_FIELD_OF_VIEW,
  DEFAULT_SUN,
  type SkyboxContent,
  type SkyboxView,
} from '@shared/domain/skybox'
import type { Engine } from '@/engine/loadEngine'
import { createPreviewStage } from '@/engine/previewStage'
import { turnOf } from '@/runtime/sky/grading'
import {
  createHungPanorama,
  type PaintedSkies,
  type PanoramaProblem,
} from '@/runtime/sky/hungPanorama'
import { faceTables, type PanoramaImage } from '@/runtime/sky/panorama'
import { createSkyWrites, withBackdrop } from '@/runtime/sky/skyBackdrop'
import { panoramaSky, type SkyCube } from '@/runtime/sky/skyLight'
import { createSkySun } from '@/runtime/sky/skySun'
import { createSkyboxPointer } from './skyboxPointer'
import { createSkyboxProbes } from './skyboxProbes'
import {
  fitted,
  LAYOUT_ASPECT,
  layoutOf,
  sampleFace,
  turnedSlices,
  type FlatView,
} from './skyboxProjection'

/**
 * A skybox, seen from the inside — AI Desktop Studio's `SkyboxRenderer` on the engine. The
 * environment is the subject, not the decor: the camera stands at the centre and the spheres are
 * probes for judging what the sky lights. Nothing it shows is ever written to a file.
 */
type SkyboxStage = {
  /** Sun, grading, environment, source; each section skipped when it is the same object. */
  apply(content: SkyboxContent): void
  setView(view: SkyboxView): void
  setFieldOfView(degrees: number): void
  setProbesVisible(visible: boolean): void
  resize(): void
  dispose(): void
}

/** Eye height, so the ground reads as a floor rather than as a wall through the camera. */
const EYE_HEIGHT = 1.6
/** How far in front the probes float: clear of the camera, close enough to read. */
const PROBE_DISTANCE = 5
/** ADS's cap on a graded sky: its viewport works no finer than this. */
const WORKING_WIDTH = 2048
/** A cell of a flat view is worth no more than a quarter of the working width. */
const CELL_LIMIT = WORKING_WIDTH / 4
/** Cells are computed on this grid: a window being resized costs no table per pixel of its edge. */
const CELL_STEP = 64
/**
 * A playing film's faces are laid out again at most this often: a layout costs tens of
 * milliseconds, and a film brings a frame every sixteen.
 */
const FILM_ATLAS_MS = 100

export function createSkyboxStage(
  engine: Engine,
  canvas: HTMLCanvasElement,
  flat: HTMLCanvasElement,
  options: {
    readFile: (path: string) => Promise<Uint8Array>
    /** Told a path whose file was written or taken away: the picture is read again when it is it. */
    watch: (listen: (path: string) => void) => () => void
    /** The float pictures painted unsaved, which the sky shows as painted. */
    painted?: PaintedSkies
    onSunChange: (angles: SphericalAngles) => void
    onProblem: (message: string) => void
    /**
     * What became of the file the sky names, said to the person, since the stage knows no words: a
     * problem, or null once it hangs or none is named.
     */
    onSourceProblem: (problem: PanoramaProblem | null) => void
  },
): SkyboxStage {
  // The preview's world, lit by the sky instead of its own sun and fill.
  const stage = createPreviewStage(engine, canvas, {
    sun: { at: [0, 1, 0], shadows: false },
    fill: 0,
    followsStats: true,
    exposure: 1,
  })
  const { world } = stage
  world.scene.remove(stage.lights)
  world.controls.kind = 'none'
  // The picture as the file holds it, to within a level or two of each byte (measured): no curve,
  // no vignette, no pass, and none of the local exposure that flattens a sky's contrast by default.
  world.toneMapping = 'none'
  world.vignette = 0
  world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
  for (const pass of [...world.effects.passes]) world.effects.remove(pass)
  world.camera.fov = DEFAULT_FIELD_OF_VIEW
  world.camera.position.set(0, EYE_HEIGHT, 0)

  const sunLight = createSkySun(engine, world.scene)
  const report = (error: unknown) => options.onProblem(messageOf(error))
  const probes = createSkyboxProbes(engine, world.scene, {
    probeDistance: PROBE_DISTANCE,
    onChange: () => world.invalidate(),
    onProblem: report,
  })
  /** Set as the stage goes: the sky is written without the panorama, before it is let go. */
  let closing = false
  /** Written when it moved (`createSkyWrites`); read when called, the panorama made below. */
  function writeSky() {
    const cube: SkyCube | null = closing ? null : panorama.cube()
    const { rotationY } = stack
    const part = closing ? null : backdrop.part()
    if (!writes.due(cube && { intensity, rotationY }, cube, part)) return
    world.scene.sky = withBackdrop(cube ? panoramaSky(cube, { intensity, rotationY }) : false, part)
    world.invalidate()
  }
  const writes = createSkyWrites(writeSky)
  const panorama = createHungPanorama(engine, {
    maxWidth: WORKING_WIDTH,
    read: options.readFile,
    watch: options.watch,
    painted: options.painted,
    // A film behind a hidden backdrop has nothing to draw there; a flat view draws it itself, its
    // faces only as often as they are laid out again.
    onFrame: () => {
      if (backdrop.part()?.visible) world.invalidate()
      if (view === 'equirect' || (view !== 'immersive' && filmAtlasDue(performance.now())))
        queueFlat()
    },
    onHung: () => {
      syncView()
      options.onSourceProblem(null)
    },
    onLight: writes.request,
    onBackdrop: writes.request,
    // The document names a file that cannot be shown: the previous sky came down first.
    onProblem: (_path, problem, message) => {
      options.onProblem(message)
      options.onSourceProblem(problem)
    },
  })
  const { backdrop } = panorama

  let look: SphericalAngles = { elevation: 0, azimuth: 0 }
  let sun: SphericalAngles = { elevation: DEFAULT_SUN.elevation, azimuth: DEFAULT_SUN.azimuth }
  /** What the setting asks for; what is shown is this AND a sky to judge. */
  let probesWanted = true
  let view: SkyboxView = 'immersive'
  /** What the document asks of the backdrop. A flat view turns it off without forgetting it. */
  let backgroundWanted = true
  /** What the last `apply` was given: an edit replaces the section it touches. */
  let applied: SkyboxContent | null = null
  let stack: AdjustmentStack = NEUTRAL_ADJUSTMENTS
  let intensity = 1

  const aimCamera = () => {
    const { x, y, z } = directionFromAngles(look)
    world.camera.lookAt(x, EYE_HEIGHT + y, z)
    world.invalidate()
  }

  /** Shown when the setting asks for them AND there is a sky to judge, in the immersive view. */
  const syncProbes = () => {
    probes.setVisible(view === 'immersive' && probesWanted && panorama.source() !== null)
  }

  /** What the scene is worth drawing under the current view, and what is drawn over it. */
  const syncView = () => {
    const immersive = view === 'immersive'
    syncProbes()
    // Off behind a flat view on purpose: the immersive sky in the bars of the letterbox would read
    // as part of what is being judged.
    backdrop.setVisible(immersive && backgroundWanted)
    flat.style.display = immersive ? 'none' : ''
    if (!immersive) queueFlat()
    world.invalidate()
  }

  // —— The flat views ——

  let flatQueued: number | null = null
  let flatContext: CanvasRenderingContext2D | null = null
  /** The faces laid out for the current layout, at the size of a cell, until the picture moves. */
  const atlas = new OffscreenCanvas(1, 1)
  const atlasContext = atlas.getContext('2d')
  let atlasPixels: ImageData | null = null
  let atlasKey = ''
  let atlasVersion = -1
  let atlasAt = 0
  let tables: { cell: number; tables: Float32Array[] } | null = null

  /** Whether a film's faces have waited long enough to be laid out again. */
  function filmAtlasDue(now: number): boolean {
    return now - atlasAt >= FILM_ATLAS_MS
  }

  const tablesFor = (cell: number) => {
    if (tables?.cell !== cell) tables = { cell, tables: faceTables(cell) }
    return tables.tables
  }

  const paintAtlas = (
    flatView: Exclude<FlatView, 'equirect'>,
    cell: number,
    shown: PanoramaImage,
  ) => {
    const { columns, rows, cells } = layoutOf(flatView)
    const width = columns * cell
    const height = rows * cell
    if (atlasPixels?.width !== width || atlasPixels.height !== height) {
      atlasPixels = new ImageData(width, height)
      atlas.width = width
      atlas.height = height
    }
    const out = atlasPixels.data
    // The holes of the cross stay clear, whichever layout was here before.
    out.fill(0)
    const faces = tablesFor(cell)
    const turn = turnOf(stack)
    for (const { face, column, row } of cells) {
      sampleFace(shown, faces[CUBE_FACES.indexOf(face)], turn, out, {
        size: cell,
        start: (row * width + column) * cell * 4,
        stride: width * 4,
        alpha: 255,
      })
    }
    atlasContext?.putImageData(atlasPixels, 0, 0)
  }

  const drawFlat = () => {
    flatQueued = null
    if (view === 'immersive') return
    const ratio = window.devicePixelRatio || 1
    const frameWidth = Math.round(flat.clientWidth * ratio)
    const frameHeight = Math.round(flat.clientHeight * ratio)
    if (frameWidth === 0 || frameHeight === 0) return
    if (flat.width !== frameWidth || flat.height !== frameHeight) {
      flat.width = frameWidth
      flat.height = frameHeight
    }
    flatContext ??= flat.getContext('2d')
    if (!flatContext) return
    flatContext.clearRect(0, 0, frameWidth, frameHeight)
    const box = fitted(frameWidth, frameHeight, LAYOUT_ASPECT[view])

    if (view === 'equirect') {
      const drawable = backdrop.drawable()
      if (!drawable) return
      const sourceWidth =
        drawable instanceof HTMLVideoElement ? drawable.videoWidth : drawable.width
      const sourceHeight =
        drawable instanceof HTMLVideoElement ? drawable.videoHeight : drawable.height
      for (const { from, to, width } of turnedSlices(turnOf(stack))) {
        flatContext.drawImage(
          drawable,
          from * sourceWidth,
          0,
          width * sourceWidth,
          sourceHeight,
          box.x + to * box.width,
          box.y,
          width * box.width,
          box.height,
        )
      }
      return
    }

    const { columns } = layoutOf(view)
    const wanted = Math.ceil(box.width / columns / CELL_STEP) * CELL_STEP
    const cell = Math.max(CELL_STEP, Math.min(CELL_LIMIT, wanted))
    const key = `${view}:${cell}:${turnOf(stack)}`
    const version = backdrop.version()
    const now = performance.now()
    // A new frame of a film waits its turn; anything else is laid out at once.
    const due =
      version !== atlasVersion && (panorama.source()?.kind !== 'video' || filmAtlasDue(now))
    if (key !== atlasKey || due) {
      const shown = backdrop.shown()
      if (!shown) return
      paintAtlas(view, cell, shown)
      atlasKey = key
      atlasVersion = version
      atlasAt = now
    }
    flatContext.drawImage(atlas, box.x, box.y, box.width, box.height)
  }

  /** A slider's drag and a window's edge ask many times a frame; one draw answers them all. */
  function queueFlat() {
    if (flatQueued === null) flatQueued = requestAnimationFrame(drawFlat)
  }

  // —— The pointer ——

  const pointer = createSkyboxPointer({
    canvas,
    rayThrough: (x, y) => {
      if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return null
      const { direction } = engine.canvasRay(world.camera, canvas, { x, y })
      const length = Math.hypot(direction.x, direction.y, direction.z)
      if (length === 0) return null
      return { x: direction.x / length, y: direction.y / length, z: direction.z / length }
    },
    active: () => view === 'immersive',
    sun: () => sun,
    look: () => look,
    onSunChange: next => options.onSunChange(next),
    onLookChange: next => {
      look = next
      aimCamera()
    },
  })

  aimCamera()
  syncView()

  return {
    apply(content) {
      const previous = applied
      applied = content

      if (previous?.sun !== content.sun) {
        sun = { elevation: content.sun.elevation, azimuth: content.sun.azimuth }
        sunLight.apply(content.sun)
        world.invalidate()
      }

      // One sky for all of it, its light's intensity included: each write has the engine read the
      // light's whole cube again.
      writes.together(() => {
        const environmentMoved = previous?.environment !== content.environment
        if (environmentMoved) {
          intensity = content.environment.intensity
          backgroundWanted = content.environment.showBackground
          backdrop.setIntensity(intensity)
        }

        const graded = previous?.adjustments !== content.adjustments
        if (graded) stack = content.adjustments

        // Before `syncView`, which reads the sky through the probes.
        const skyMoved = panorama.load(content.source?.path ?? null)

        if (environmentMoved || skyMoved) syncView()

        // Instant on the picture; what the surfaces receive catches up once the hand settles.
        if (graded) {
          panorama.grade(stack)
          world.invalidate()
          if (view !== 'immersive') queueFlat()
        }
      })
    },
    setView(next) {
      if (next === view) return
      view = next
      syncView()
    },
    setFieldOfView(degrees) {
      world.camera.fov = degrees
      world.invalidate()
    },
    setProbesVisible(visible) {
      probesWanted = visible
      syncProbes()
    },
    resize() {
      stage.resize()
      if (view !== 'immersive') queueFlat()
    },
    dispose() {
      if (flatQueued !== null) cancelAnimationFrame(flatQueued)
      pointer.dispose()
      // The world's own dispose may still read its sky: written bare, then the textures go.
      closing = true
      writeSky()
      panorama.dispose()
      sunLight.dispose()
      probes.dispose()
      stage.dispose()
    },
  }
}
