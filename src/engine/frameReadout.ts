import { useEffect, useState } from 'react'
import type { World } from 'trillion3d'
import { sameValues } from '@/helpers/objects'
import { useEditorStore } from '@/stores/editor'

/** What the header reads of the engine and of the page. */
export type FrameReadout = {
  /** Images drawn a second; null while none is: a world draws only when something changed. */
  fps: number | null
  /** What the worlds hold on the graphics card, as the engine counts it; null unmeasured. */
  gpuBytes: number | null
  /** What the page holds in its JavaScript heap; null where the browser does not say. */
  heapBytes: number | null
}

const NOTHING: FrameReadout = { fps: null, gpuBytes: null, heapBytes: null }
/** Often enough to follow a change, rarely enough to be read. */
const PERIOD_MS = 500

type Watched = { frames: number; gpuBytes: number | null }
const watched = new Set<Watched>()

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

/** Counts a world's frames for the readout; the returned function stops it, with the world. */
export function watchFrames(world: Pick<World, 'onFrame'>): () => void {
  const entry: Watched = { frames: 0, gpuBytes: null }
  watched.add(entry)
  const stop = world.onFrame(frame => {
    // A held frame shows the last image again: it is no image drawn, as the engine's panel counts.
    if (!frame.metrics.frameHeld) entry.frames += 1
    entry.gpuBytes = frame.metrics.gpuAllocatedBytes ?? null
    // Moved last: `watched` lists the worlds in the order they measured the device.
    watched.delete(entry)
    watched.add(entry)
  })
  return () => {
    stop()
    watched.delete(entry)
  }
}

/**
 * The frames counted since the last read, over `seconds`: the busiest world's, since two worlds
 * drawing side by side do not make the image twice as fluid. Every world draws on the engine's one
 * device by default (the editor gives none its own) and tells what the whole device holds: the
 * memory is the latest count, never a sum.
 */
export function readFrames(seconds: number): Pick<FrameReadout, 'fps' | 'gpuBytes'> {
  let busiest = 0
  let gpuBytes: number | null = null
  for (const entry of watched) {
    busiest = Math.max(busiest, entry.frames)
    entry.frames = 0
    // The last to measure the device, as `watched` runs in the order of the measures.
    if (entry.gpuBytes !== null) gpuBytes = entry.gpuBytes
  }
  return { fps: busiest > 0 ? Math.round(busiest / seconds) : null, gpuBytes }
}

const heapBytes = (): number | null =>
  // `as`: Chromium's own measure, which lib.dom does not declare.
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
  null

/** The readout, worked out twice a second for as long as something shows it. */
export function useFrameReadout(): FrameReadout {
  const [readout, setReadout] = useState(NOTHING)
  useEffect(() => {
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const next = { ...readFrames((now - last) / 1000), heapBytes: heapBytes() }
      last = now
      setReadout(held => (sameValues(Object.values(held), Object.values(next)) ? held : next))
    }, PERIOD_MS)
    return () => clearInterval(timer)
  }, [])
  return readout
}
