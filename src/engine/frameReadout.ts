import { useEffect, useState } from 'react'
import type { World } from 'trillion3d'
import type { Engine } from './loadEngine'
import { sameValues } from '@/helpers/objects'
import { useEditorStore } from '@/stores/editor'

/**
 * What the header reads of the engine and of the page, over the last second (`WINDOW_MS`). Every
 * time is read on the display's own clock — the timestamp of the display frame each image went on
 * the canvas at, as the engine reads it (`document.timeline`) —, never on the world's step, which
 * the engine bounds after a long gap and so hides a hitch.
 */
export type FrameReadout = {
  /** New images put on the canvas a second: the images of the window over the time they stayed on
   *  screen; to a tenth below ten, whole above. Null while none was shown: a world draws only when
   *  something changed. */
  fps: number | null
  /** The time an image stayed on screen, ms to a tenth, mean over the same images: 1000 / `fps`. */
  ms: number | null
  /** The longest of them, ms to a tenth: the hitch a mean hides. */
  worstMs: number | null
  /** The engine's main-thread time to draw an image (`cpuFrameMs`: its render, not the game's step
   *  nor the page's other work), mean over the frames that drew, ms to a tenth. */
  cpuMs: number | null
  /** The device's time of an image (`gpuFrameMs`, and the views drawn beside it, each view's last
   *  sample added), mean over the frames a new sample landed at, ms to a tenth; null while nothing
   *  times it. */
  gpuMs: number | null
  /** What an image's time leaves past the busier of the two: the wait for the display's refresh,
   *  the game's step, the page's other work; ms to a tenth. */
  waitMs: number | null
  /** How the images keep to the time the engine gives each (`ImagePace`); null at rest. */
  pace: ImagePace | null
  /** What the page holds in its JavaScript heap, mean since the last read, to the mebibyte; null
   *  where the browser does not say. */
  heapBytes: number | null
  /** The last second's mean read before the scene came to rest, which the readout keeps to say at
   *  rest; null before any image was shown. */
  last: { fps: number; ms: number } | null
}

/** How the images keep to their time: the work well inside it, near its end, or images late. */
export type ImagePace = 'fits' | 'near' | 'late'

/** The share of an image's time its work may take before little of it is left. */
const NEAR_BUDGET = 0.8

/** How far past its time the mean image may stay on screen before the images read late: a slot
 *  missed now and then, not the display's jitter. */
const LATE_BUDGET = 1.05

/** The window every figure is read over: the last second. */
export const WINDOW_MS = 1000

/** How often the readout reads its window: four times a second. */
const READOUT_PERIOD_MS = 250

const MEBIBYTE = 1024 * 1024

/** The frames' figures while no image is shown. */
const AT_REST: FrameFigures = {
  fps: null,
  ms: null,
  worstMs: null,
  cpuMs: null,
  gpuMs: null,
  waitMs: null,
  pace: null,
}

const NOTHING: FrameReadout = { ...AT_REST, heapBytes: null, last: null }

/** The frames' own figures, without the page's memory and the last mean kept. */
type FrameFigures = Omit<FrameReadout, 'heapBytes' | 'last'>

/** A row's columns: when its frame began (ms), the images it put on the canvas, the time since
 *  the image before (ms, NaN unknown), the engine's CPU time (NaN if it drew nothing), the
 *  device's time (NaN without a new sample). */
const AT = 0,
  IMAGES = 1,
  INTERVAL = 2,
  CPU = 3,
  GPU = 4,
  COLUMNS = 5

/** How many of the loop's running intervals a gap may span and still be a frame of a running
 *  loop, as the engine judges its own (`LATE_FRAMES`, `frame/loopPace.ts`): past it, a pause. */
const LATE_FRAMES = 4

/** The rows a world keeps: more than a second of frames at 1000 Hz. */
const ROWS = 1024

/** A world's frames, one row each, in a ring: written in place, nothing made a frame. */
type Watched = {
  rows: Float64Array
  /** The row written next, and the rows written, `ROWS` at most. */
  next: number
  count: number
  /** When the next image's time on screen began: the image shown before it, or the last frame of
   *  a still scene, which waited for nothing; null before any, and once the page was hidden. */
  since: number | null
  /** The image the main view's last sample describes (`gpuPassMs.frame`), its time, ms, and the
   *  display frame it landed at: a main view still past the window adds nothing beside a view. */
  sampled: number
  sampledMs: number
  sampledAt: number
  /** The time of each view drawn beside it, by its place among the world's views (`index`), with
   *  the display frame a frame last listed it at: the engine lists only the views a frame drew. */
  sampledViews: Map<number, { ms: number; listedAt: number }>
  /** The image each view's last sample describes, kept once the view is gone from `sampledViews`:
   *  a view back with its old sample adds nothing until a new one lands. As many as views. */
  viewImages: Map<number, number>
  /** The display frame the world's last frame began at, and the interval the loop last ran, ms
   *  (`createLoopPace`'s `interval`): what the next gap is judged a pause against. NaN before. */
  lastAt: number
  loopMs: number
  /** Whether the last frame was a still scene's, after which the loop sleeps. */
  rested: boolean
  /** The time the engine gives each shown image: the display's refresh, times the refreshes its
   *  pace holds them apart (`cadenceTicks`). Null until it measured the refresh. */
  budgetMs: number | null
}
const watched = new Set<Watched>()
/** Each watched world's frames, for a reader of that world alone (`readWorld`). */
const byWorld = new WeakMap<object, Watched>()

/** The heap's samples since the last read: one per image shown, one per read. */
const heap = { bytes: 0, samples: 0 }

const sampleHeap = () => {
  // `as`: Chromium's own measure, which lib.dom does not declare.
  const bytes = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
    ?.usedJSHeapSize
  if (bytes === undefined) return
  heap.bytes += bytes
  heap.samples += 1
}

/** The display frame under way, ms: its timestamp, which the browser's document timeline holds
 *  for the whole frame and the engine reads its frames by; the page's clock where it has none. */
export function displayFrameMs(): number {
  const time = globalThis.document?.timeline?.currentTime
  return typeof time === 'number' ? time : performance.now()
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
 * Counts a world's images for the readout — its own view's, those drawn for a later slot when the
 * frame of their present tells them shown (`owedShown`), or a view's drawn beside it
 * (`world.addView`: a sequence's tab's view of the scene, the quad layout's three others), which
 * draws while the world's own holds —, with the time each stayed on screen and its work; the
 * returned function stops it, with the world. `engine` names the verdicts of an image shown, and
 * of a frame that drew none; `clock` reads the display frame's time.
 *
 * An image's time on screen runs from the image before it, through every frame that showed none
 * — held empty on the device, drawn unseen while a scene loads, drawn for a later slot —, but a
 * still scene waited for nothing: its frames move the start to their own, and the loop it slept
 * through is no image's time. A hidden page shows nothing: its gap is no image's.
 */
export function watchFrames(
  world: Pick<World, 'onFrame'>,
  engine: Pick<Engine, 'SHOWN_FRAME_VERDICTS' | 'HELD_FRAME_VERDICTS'>,
  clock: () => number = displayFrameMs,
): () => void {
  const entry: Watched = {
    rows: new Float64Array(ROWS * COLUMNS),
    next: 0,
    count: 0,
    since: null,
    sampled: Number.NaN,
    sampledMs: Number.NaN,
    sampledAt: Number.NaN,
    sampledViews: new Map(),
    viewImages: new Map(),
    lastAt: Number.NaN,
    loopMs: Number.NaN,
    rested: false,
    budgetMs: null,
  }
  watched.add(entry)
  byWorld.set(world, entry)
  const shown = engine.SHOWN_FRAME_VERDICTS
  const held = engine.HELD_FRAME_VERDICTS
  const stop = world.onFrame(({ metrics }) => {
    const at = clock()
    // The engine's one pause rule (`createLoopPace`): a gap past `LATE_FRAMES` running intervals.
    // Only after a still scene's frame, which the loop sleeps on: the image before stayed while
    // nothing was asked, no image's time. After a frame that drew, the same gap is a hitch.
    const gap = at - entry.lastAt
    const paused = gap > LATE_FRAMES * entry.loopMs
    if (gap > 0) entry.loopMs = paused ? LATE_FRAMES * entry.loopMs : gap
    entry.lastAt = at
    if (paused && entry.rested) entry.since = null
    if (metrics.displayRefreshMs)
      entry.budgetMs = metrics.displayRefreshMs * (metrics.cadenceTicks ?? 1)
    const verdict = metrics.frameVerdict
    const own = verdict && shown.has(verdict) ? 1 : 0
    // Images drawn for their slot that went on since the frame before, two where a refresh no
    // frame was drawn at put one on.
    const owed = metrics.owedShown == null ? 0 : Math.max(1, metrics.owedShownCount ?? 1)
    const beside = metrics.views?.some(view => shown.has(view.frameVerdict)) ?? false
    // A second frame in one display frame puts no other image on the screen.
    const images = entry.since !== null && at <= entry.since ? 0 : own + owed || (beside ? 1 : 0)
    const interval = images > 0 && entry.since !== null ? at - entry.since : Number.NaN
    // A still frame may still tell an image drawn for its slot shown: the loop sleeps after it all
    // the same.
    entry.rested = verdict === 'still' && !beside
    if (images > 0 || entry.rested) entry.since = at
    // The engine's render ran: an image drawn, shown or not; none on a frame that drew no image
    // (`HELD_FRAME_VERDICTS`: still, held empty, asked and not drawn).
    const drew = (verdict != null && !held.has(verdict)) || beside
    const gpu = deviceSample(entry, metrics, at)
    if (images === 0 && !drew && Number.isNaN(gpu)) return
    const row = entry.next * COLUMNS
    entry.rows[row + AT] = at
    entry.rows[row + IMAGES] = images
    entry.rows[row + INTERVAL] = interval
    entry.rows[row + CPU] = drew ? metrics.cpuFrameMs : Number.NaN
    entry.rows[row + GPU] = gpu
    entry.next = (entry.next + 1) % ROWS
    entry.count = Math.min(ROWS, entry.count + 1)
    if (images > 0) sampleHeap()
  })
  // A hidden page's frames stop: the first image after shows no image's time.
  const hidden = () => {
    if (document.visibilityState === 'hidden') entry.since = null
  }
  globalThis.document?.addEventListener('visibilitychange', hidden)
  return () => {
    stop()
    globalThis.document?.removeEventListener('visibilitychange', hidden)
    watched.delete(entry)
    if (byWorld.get(world) === entry) byWorld.delete(world)
  }
}

/**
 * The device's time of a frame, ms, written when a new sample lands, NaN otherwise. The engine
 * hands each view's last sample on every frame until the next lands, a few images later, and keeps
 * it while its timer is closed: a sample is new once, by the image it describes
 * (`gpuPassMs.frame`), each view's apart. The device draws the views beside the main one in the
 * same frame, each at its own pace: the frame's time is the main view's last sample plus the last
 * of every view a frame listed within the window, as the engine's own report keeps a view
 * (`seriesViews`). A view no frame listed for that long is gone and adds nothing, and so does a
 * main sample that old.
 */
function deviceSample(
  entry: Watched,
  metrics: Parameters<Parameters<World['onFrame']>[0]>[0]['metrics'],
  at: number,
): number {
  let fresh = false
  const image = metrics.gpuPassMs?.frame
  if (image !== undefined && image !== entry.sampled && metrics.gpuFrameMs != null) {
    entry.sampled = image
    entry.sampledMs = metrics.gpuFrameMs
    entry.sampledAt = at
    fresh = true
  }
  for (const view of metrics.views ?? []) {
    const last = entry.sampledViews.get(view.index)
    if (last) last.listedAt = at
    const frame = view.gpuPassMs?.frame
    if (
      frame === undefined ||
      frame === entry.viewImages.get(view.index) ||
      view.gpuFrameMs == null
    )
      continue
    entry.viewImages.set(view.index, frame)
    entry.sampledViews.set(view.index, { ms: view.gpuFrameMs, listedAt: at })
    fresh = true
  }
  if (!fresh) return Number.NaN
  // NaN before any sample: the comparison is false, and the main view adds nothing.
  let ms = at - entry.sampledAt < WINDOW_MS ? entry.sampledMs : 0
  for (const [index, view] of entry.sampledViews) {
    if (at - view.listedAt >= WINDOW_MS) entry.sampledViews.delete(index)
    else ms += view.ms
  }
  return ms
}

const tenth = (value: number) => Math.round(value * 10) / 10

/** Images a second, to a tenth below ten, whole above: 0,4 reads as it is, never as 0 or 1. */
const rateFigure = (rate: number) => (rate < 10 ? tenth(rate) : Math.round(rate))

/** A world's window: its images on screen over the last second, the time they took, the longest,
 *  and the CPU's and device's mean times. */
function windowOf(entry: Watched, now: number) {
  const { rows } = entry
  const read = { images: 0, timed: 0, spanMs: 0, worstMs: 0, cpuMs: 0, cpus: 0, gpuMs: 0, gpus: 0 }
  for (let k = 1; k <= entry.count; k++) {
    const row = ((entry.next - k + ROWS) % ROWS) * COLUMNS
    if (rows[row + AT] <= now - WINDOW_MS) break
    const images = rows[row + IMAGES],
      interval = rows[row + INTERVAL]
    read.images += images
    // Images put on at one frame share its time, one after the other.
    if (images > 0 && interval > 0) {
      read.timed += images
      read.spanMs += interval
      read.worstMs = Math.max(read.worstMs, interval / images)
    }
    if (!Number.isNaN(rows[row + CPU])) {
      read.cpuMs += rows[row + CPU]
      read.cpus += 1
    }
    if (!Number.isNaN(rows[row + GPU])) {
      read.gpuMs += rows[row + GPU]
      read.gpus += 1
    }
  }
  return read
}

/** The pace of images `ms` apart whose work takes `workMs`, against the time the engine gives
 *  each, unrounded: a figure at its threshold reads as it is. */
function paceOf(ms: number, workMs: number, budgetMs: number | null): ImagePace {
  if (budgetMs === null) return 'fits'
  if (ms > budgetMs * LATE_BUDGET) return 'late'
  return workMs >= budgetMs * NEAR_BUDGET ? 'near' : 'fits'
}

/** A world's figures over its window, rounded as the readout writes them. */
function figuresOf(entry: Watched, read: ReturnType<typeof windowOf>) {
  const ms = read.spanMs / read.timed
  const cpuMs = read.cpus > 0 ? read.cpuMs / read.cpus : null
  const gpuMs = read.gpus > 0 ? read.gpuMs / read.gpus : null
  const workMs = Math.max(cpuMs ?? 0, gpuMs ?? 0)
  return {
    fps: rateFigure(1000 / ms),
    ms: tenth(ms),
    worstMs: tenth(read.worstMs),
    cpuMs: cpuMs === null ? null : tenth(cpuMs),
    gpuMs: gpuMs === null ? null : tenth(gpuMs),
    waitMs: tenth(Math.max(0, ms - workMs)),
    pace: paceOf(ms, workMs, entry.budgetMs),
  }
}

/**
 * The last second's images, the busiest world's, since two worlds drawing side by side do not
 * make the image twice as fluid. Rounded as the readout writes them, so a figure that reads the
 * same is the same. `now` is the page's clock at the read, the window's end.
 */
export function readFrames(now: number = performance.now()): FrameFigures {
  let busiest: { entry: Watched; read: ReturnType<typeof windowOf> } | null = null
  for (const entry of watched) {
    const read = windowOf(entry, now)
    if (read.timed > (busiest?.read.timed ?? 0)) busiest = { entry, read }
  }
  return busiest ? figuresOf(busiest.entry, busiest.read) : AT_REST
}

/** The last second's images of `world` alone, which `watchFrames` watches; at rest otherwise. */
export function readWorld(world: object, now: number = performance.now()): FrameFigures {
  const entry = byWorld.get(world)
  if (!entry) return AT_REST
  const read = windowOf(entry, now)
  return read.timed > 0 ? figuresOf(entry, read) : AT_REST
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
 * The readout, worked out every `READOUT_PERIOD_MS` over the last second for as long as something
 * shows it: a render at most four times a second, and none while its figures read the same. At
 * rest it keeps the last mean read, which the header says beside its rest.
 */
export function useFrameReadout(): FrameReadout {
  const [readout, setReadout] = useState(NOTHING)
  useEffect(() => {
    let last: FrameReadout['last'] = null
    const timer = setInterval(() => {
      const frames = readFrames()
      if (frames.fps !== null && frames.ms !== null) last = { fps: frames.fps, ms: frames.ms }
      const next = { ...frames, heapBytes: readHeap(), last }
      setReadout(held => (sameValues(Object.values(held), Object.values(next)) ? held : next))
    }, READOUT_PERIOD_MS)
    return () => clearInterval(timer)
  }, [])
  return readout
}
