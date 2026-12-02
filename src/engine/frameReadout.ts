import { useEffect, useState } from 'react'
import type { World } from 'trillion3d'
import type { Engine } from './loadEngine'
import { sameValues } from '@/helpers/objects'
import { useEditorStore } from '@/stores/editor'

/** What the header reads of the engine and of the page, over the last window. */
export type FrameReadout = {
  /** The last image's rate: a second over the interval it took, whole; null while none is drawn
   *  (a world draws only when something changed). */
  fps: number | null
  /** Images a second over the window, whole: a second over the mean of their intervals. */
  meanFps: number | null
  /** The time an image takes to make, ms to a tenth, over the window; null at rest. The larger of
   *  the engine's main-thread time (`cpuFrameMs`), mean over the images, and the device's
   *  (`gpuFrameMs`, while the engine times the device: its automatic render scale does), mean over
   *  the images it sampled, since the page is often bound by the device. */
  ms: number | null
  /** That work against the time the engine gives each shown image (`ImagePace`); null at rest. */
  pace: ImagePace | null
  /** What the page holds in its JavaScript heap, mean over the window, to the mebibyte; null
   *  where the browser does not say. */
  heapBytes: number | null
}

/** How an image keeps to its time: well inside it, near its end, past it. */
export type ImagePace = 'fits' | 'near' | 'late'

/** The share of an image's time its work may take before little of it is left. */
const NEAR_BUDGET = 0.8

/** The window the figures are read over, and the readout refreshed at: five times a second. */
const READOUT_WINDOW_MS = 200

const MEBIBYTE = 1024 * 1024

/** The frames' figures while no image is drawn. */
const AT_REST: Omit<FrameReadout, 'heapBytes'> = {
  fps: null,
  meanFps: null,
  ms: null,
  pace: null,
}

const NOTHING: FrameReadout = { ...AT_REST, heapBytes: null }

/** A world's drawn images since the last read. */
type Watched = {
  frames: number
  intervalMs: number
  lastIntervalMs: number
  cpuMs: number
  /** The device's time over the images it sampled, and those images. */
  gpuMs: number
  gpuImages: number
  /** The time the engine gives each shown image: the display's refresh, times the refreshes its
   *  pace holds them apart (`cadenceTicks`). Null until it measured the refresh. */
  budgetMs: number | null
  /** Seconds of the frames held empty since the last image: the next one waited for them too. */
  owed: number
}
const watched = new Set<Watched>()

/** The heap's samples since the last read: one per image drawn, one per read. */
const heap = { bytes: 0, samples: 0 }

const sampleHeap = () => {
  // `as`: Chromium's own measure, which lib.dom does not declare.
  const bytes = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
    ?.usedJSHeapSize
  if (bytes === undefined) return
  heap.bytes += bytes
  heap.samples += 1
}

/** The engine's own panel of statistics on `world`, or none. */
export function showEngineStats(
  world: Pick<World, 'modules' | 'invalidate'>,
  shown: boolean,
): void {
  if (shown) world.modules.set('stats', true)
  else world.modules.clear('stats')
  world.invalidate()
}

/**
 * Keeps the engine's panel on `world` as the editor's switch says, for as long as it stands. The
 * engine mounts it beside the canvas where it stands then; `rehome` mounts it again where the
 * canvas is now.
 */
export function followEngineStats(world: Pick<World, 'modules' | 'invalidate'>) {
  if (useEditorStore.getState().engineStats) showEngineStats(world, true)
  return {
    stop: useEditorStore.subscribe((state, before) => {
      if (state.engineStats !== before.engineStats) showEngineStats(world, state.engineStats)
    }),
    rehome() {
      if (!useEditorStore.getState().engineStats) return
      showEngineStats(world, false)
      showEngineStats(world, true)
    },
  }
}

/**
 * Counts a world's frames that drew an image for the readout — in its own view, or in a view drawn
 * beside it (`world.addView`: a sequence's tab's view of the scene, the quad layout's three
 * others), which draws while the world's own holds —, with the interval each took and its
 * work; the returned function stops it, with the world. `engine` names the verdicts
 * of a view whose image is shown, and of one held empty on what the device still owes.
 */
export function watchFrames(
  world: Pick<World, 'onFrame'>,
  engine: Pick<Engine, 'SHOWN_FRAME_VERDICTS' | 'HELD_EMPTY_VERDICTS'>,
): () => void {
  const entry: Watched = {
    frames: 0,
    intervalMs: 0,
    lastIntervalMs: 0,
    cpuMs: 0,
    gpuMs: 0,
    gpuImages: 0,
    budgetMs: null,
    owed: 0,
  }
  watched.add(entry)
  const shown = engine.SHOWN_FRAME_VERDICTS
  const empty = engine.HELD_EMPTY_VERDICTS
  const stop = world.onFrame(({ metrics, realDelta }) => {
    if (metrics.displayRefreshMs)
      entry.budgetMs = metrics.displayRefreshMs * (metrics.cadenceTicks ?? 1)
    const verdict = metrics.frameVerdict
    // An image counts once on the canvas: a held frame shows the last one again, and one drawn
    // unseen (`withheld`, a scene loading) leaves it there. One held empty — a compile, a buffer
    // the device still owes — delays the next image, which takes its time; a still one is a scene
    // at rest, and no slow image.
    if (
      !(verdict && shown.has(verdict)) &&
      !metrics.views?.some(view => shown.has(view.frameVerdict))
    ) {
      entry.owed = verdict && empty.has(verdict) ? entry.owed + realDelta : 0
      return
    }
    // The engine's real interval, one running interval after a pause of its loop: a still scene
    // slept through is no slow image. None on the world's first frame.
    if (!(realDelta > 0)) return
    entry.frames += 1
    entry.lastIntervalMs = (entry.owed + realDelta) * 1000
    entry.owed = 0
    entry.intervalMs += entry.lastIntervalMs
    entry.cpuMs += metrics.cpuFrameMs
    // With its timer closed (`Infinity`: the automatic scale off and no reader), the engine still
    // hands the device's last sample, however old: not this image's (`ecarts-moteur.md`).
    // The device draws the views beside the main one in the same frame, each timed apart; an
    // image none of them was sampled for is left out, not counted as free.
    if (metrics.gpuTimer?.sampleEveryFrames !== Infinity) {
      let deviceMs: number | null = metrics.gpuFrameMs ?? null
      for (const view of metrics.views ?? [])
        if (shown.has(view.frameVerdict) && view.gpuFrameMs !== null)
          deviceMs = (deviceMs ?? 0) + view.gpuFrameMs
      if (deviceMs !== null) {
        entry.gpuMs += deviceMs
        entry.gpuImages += 1
      }
    }
    sampleHeap()
  })
  return () => {
    stop()
    watched.delete(entry)
  }
}

const tenth = (value: number) => Math.round(value * 10) / 10

/** Images a second over `intervalMs`, whole: one at least, as an image is on the canvas. */
const perSecond = (images: number, intervalMs: number) =>
  Math.max(1, Math.round((1000 * images) / intervalMs))

/** The work against the image's time, unrounded: a figure at its threshold reads as it is. */
function paceOf(workMs: number, budgetMs: number | null): ImagePace {
  if (budgetMs === null || workMs < budgetMs * NEAR_BUDGET) return 'fits'
  return workMs <= budgetMs ? 'near' : 'late'
}

/** A world's figures over the window: its work the longer of the CPU's mean and the device's. */
function readOf(entry: Watched): Omit<FrameReadout, 'heapBytes'> {
  const work = Math.max(
    entry.cpuMs / entry.frames,
    entry.gpuImages > 0 ? entry.gpuMs / entry.gpuImages : 0,
  )
  return {
    fps: perSecond(1, entry.lastIntervalMs),
    meanFps: perSecond(entry.frames, entry.intervalMs),
    ms: tenth(work),
    pace: paceOf(work, entry.budgetMs),
  }
}

/**
 * The images drawn since the last read, the busiest world's, since two worlds drawing side by
 * side do not make the image twice as fluid. Rounded as the readout writes them, so a figure that
 * reads the same is the same.
 */
export function readFrames(): Omit<FrameReadout, 'heapBytes'> {
  let busiest: Watched | null = null
  for (const entry of watched) if (entry.frames > (busiest?.frames ?? 0)) busiest = entry
  const read = busiest && readOf(busiest)
  for (const entry of watched) {
    entry.frames = 0
    entry.intervalMs = 0
    entry.cpuMs = 0
    entry.gpuMs = 0
    entry.gpuImages = 0
  }
  return read ?? AT_REST
}

/** The heap's mean since the last read, to the mebibyte; null where the browser does not say. */
function readHeap(): number | null {
  sampleHeap()
  const bytes =
    heap.samples > 0 ? Math.round(heap.bytes / heap.samples / MEBIBYTE) * MEBIBYTE : null
  heap.bytes = 0
  heap.samples = 0
  return bytes
}

/**
 * The readout, worked out every `READOUT_WINDOW_MS` for as long as something shows it: a render
 * at most five times a second, and none while its figures read the same (a still scene).
 */
export function useFrameReadout(): FrameReadout {
  const [readout, setReadout] = useState(NOTHING)
  useEffect(() => {
    const timer = setInterval(() => {
      const next = { ...readFrames(), heapBytes: readHeap() }
      setReadout(held => (sameValues(Object.values(held), Object.values(next)) ? held : next))
    }, READOUT_WINDOW_MS)
    return () => clearInterval(timer)
  }, [])
  return readout
}
