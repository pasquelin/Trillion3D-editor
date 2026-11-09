import type { History } from '@/core/history'
import type { CanvasEngine } from '@/engines/canvas/CanvasEngine'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { settledWithin } from '@/helpers/settledWithin'
import { canvasEntryOf, canvasPathOf, useCanvases } from '@/stores/canvases'

/**
 * What the rest of the editor asks of a tab's engine: its pixels for a save, a patch replayed for
 * the history, a stroke or a fill for an agent, the pixel half of a structural edit. A `Pick` and
 * not the engine: the suites hand in a double.
 */
export type CanvasHost = Pick<
  CanvasEngine,
  | 'flatten'
  | 'pixelSnapshots'
  | 'restorePixels'
  | 'strokeAlong'
  | 'cloneAlong'
  | 'retouchAlong'
  | 'handsFree'
  | 'keepSurfaces'
  | 'restoreSurfaces'
  | 'releaseSteps'
  | 'mergeInto'
  | 'flattenInto'
  | 'copyInto'
  | 'cropSurfaces'
  | 'recutSurfaces'
  | 'resampleSurfaces'
  | 'turnQuarter'
  | 'colorAt'
  | 'fillLayer'
  | 'gradientLayer'
  | 'wandRegion'
  | 'fillMask'
  | 'applyMask'
  | 'invertMask'
  | 'layerPictures'
  | 'flattenedPixels'
  | 'flattenRegion'
  | 'fillPath'
  | 'strokeRuns'
  | 'endPenPath'
>

/**
 * An engine holding a reading's pixels, and the element its tab shows it in — which a tab laid
 * down again under the moved file changes.
 */
export type ShownEngine = { engine: CanvasEngine; element: HTMLElement }

/** What holds a reading's pixels: a suite's double, or an engine and where it is shown. */
type Held = { host: CanvasHost; shown: ShownEngine | null }

/**
 * Which engine holds which picture's pixels — ADS's `canvasHosts`, by the picture's generation
 * rather than its path: the generation follows the file when it moves, and the engine with it.
 * The one registry of an engine's life, from its building (`imageEngines.ts`) to its end, below.
 * Read at call time: an engine can be replaced (the file read again) while what asked still waits.
 */
const held = new Map<number, Held>()

/** Registers what holds a generation's pixels — a suite's double. Returns the undo. */
export function holdCanvasHost(generation: number, host: CanvasHost): () => void {
  return hold(generation, { host, shown: null })
}

/** Registers the engine built for a generation, shown in `element`, until its reading goes. */
export function holdEngine(generation: number, engine: CanvasEngine, element: HTMLElement): void {
  hold(generation, { host: engine, shown: { engine, element } })
}

function hold(generation: number, entry: Held): () => void {
  held.set(generation, entry)
  // Only if it is still ours: a remount registers the new one before the old one lets go.
  return () => {
    if (held.get(generation) === entry) held.delete(generation)
  }
}

/** `null` when nothing holds the picture held at `path`. */
export function canvasHost(path: string): CanvasHost | null {
  const entry = canvasEntryOf(path)
  return entry ? (held.get(entry.generation)?.host ?? null) : null
}

/** The engine of a generation and where it is shown, when an engine and not a double holds it. */
export const shownEngine = (generation: number): ShownEngine | null =>
  held.get(generation)?.shown ?? null

type Canvases = ReturnType<typeof useCanvases.getState>

// An engine lives exactly as long as its reading is held: a moved file keeps its generation, and
// with it its engine; one let go or read again stops it, and its GPU memory with it.
useCanvases.subscribe((state, previous) => {
  if (state.entries === previous.entries) return
  const kept = new Set(Object.values(state.entries).map(entry => entry.generation))
  for (const [generation, { shown }] of held) {
    if (!shown || kept.has(generation)) continue
    held.delete(generation)
    shown.engine.dispose()
  }
  sweepSteps(state, previous)
})

/**
 * What an entry holds on the GPU goes with it, when it leaves the history without being undone —
 * Discard History, past the step limit, a step forgotten: nothing will replay it.
 */
function sweepSteps(state: Canvases, previous: Canvases): void {
  const before = new Map(
    Object.values(previous.entries).map(entry => [entry.generation, entry.history]),
  )
  for (const { generation, history } of Object.values(state.entries)) {
    const was = before.get(generation)
    if (!was || was === history) continue
    const gone = idsLeaving(was, history)
    if (gone.length) held.get(generation)?.host.releaseSteps(gone)
  }
}

type Step = History<CanvasState>['past'][number]

/** How many entries a history holds, done and undone. */
const sizeOf = ({ past, future }: History<CanvasState>): number => past.length + future.length

/** A history's entry at `at`, oldest first: what is done, then what would be redone. */
const entryAt = ({ past, future }: History<CanvasState>, at: number): Step | undefined =>
  past[at] ?? future[at - past.length]

/** The ids of `history`'s entries from `from` up to `to`. */
function idsIn(history: History<CanvasState>, from: number, to: number): string[] {
  const ids: string[] = []
  for (let at = from; at < to; at += 1) {
    const id = entryAt(history, at)?.id
    if (id !== undefined) ids.push(id)
  }
  return ids
}

/** Where `entry` is in `history`, looked for from its end down to `from`; -1 when it is not. */
function lastIndexIn(history: History<CanvasState>, entry: Step | undefined, from: number): number {
  for (let at = sizeOf(history) - 1; at >= from; at -= 1)
    if (entryAt(history, at) === entry) return at
  return -1
}

/**
 * The ids `was` held and `now` holds nowhere — an entry undone stays, to be redone. Only what can
 * leave is looked at: a history changes at its ends — its oldest entries dropped past the limit
 * or forgotten, the future a new step clears, the top a tick of a drag replaces with one of the
 * same id — while an undo, a redo or a jump moves entries across. By id: an id two entries share
 * is gone only once both are.
 */
function idsLeaving(was: History<CanvasState>, now: History<CanvasState>): string[] {
  const size = sizeOf(was)
  const kept = sizeOf(now)
  const first = entryAt(now, 0)
  const top = entryAt(now, kept - 1)
  let start = 0
  while (start < size && entryAt(was, start) !== first) start += 1
  // Past `now`'s top when that one is new: a step run, or a tick replacing the last.
  let end = lastIndexIn(was, top, start) + 1
  if (end === 0) end = lastIndexIn(was, entryAt(now, kept - 2), start) + 1
  const gone = [...idsIn(was, 0, start), ...idsIn(was, Math.max(start, end), size)].filter(
    id => id !== top?.id,
  )
  if (!gone.length) return gone
  const staying = new Set(idsIn(now, 0, kept))
  return [...new Set(gone)].filter(id => !staying.has(id))
}

/** How long an engine may take to come up — a first visit compiles its shaders. */
const ENGINE_WAIT = 20_000

/**
 * Where the picture held at `path` now is, read at each call: a save beside or a rename moves it
 * while a caller waits, and what it writes next goes where the picture went. A picture not yet
 * held is looked for at `path`.
 */
export function followPicture(path: string): () => string {
  const generation = canvasEntryOf(path)?.generation
  return () => (generation === undefined ? path : (canvasPathOf(generation) ?? path))
}

/**
 * The engine of `path` once it holds every pixel of the picture: a save or a stroke before then
 * would write a picture half loaded, or blank, over the file. Followed if it moves meanwhile.
 */
export function readyCanvasHost(path: string): Promise<CanvasHost> {
  const at = followPicture(path)
  return settledWithin(
    ENGINE_WAIT,
    useCanvases.subscribe,
    () => {
      const host = canvasHost(at())
      return canvasEntryOf(at())?.ready && host ? host : undefined
    },
    () => {
      throw new Error(`${path} has not finished opening in the image editor: nothing was written`)
    },
  )
}
