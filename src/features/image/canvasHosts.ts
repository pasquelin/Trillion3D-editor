import type { History } from '@/core/history'
import type { CanvasEngine } from '@/engines/canvas/CanvasEngine'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { settledWithin } from '@/helpers/settledWithin'
import { canvasEntryOf, canvasPathOf, handEnginesWith, useCanvases } from '@/stores/canvases'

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
  | 'healAlong'
  | 'spotHealAlong'
  | 'retouchAlong'
  | 'handsFree'
  | 'keepSurfaces'
  | 'restoreSurfaces'
  | 'holdsSurfaces'
  | 'holdStep'
  | 'releaseSteps'
  | 'stepTo'
  | 'mergeReady'
  | 'mergeInto'
  | 'flattenReady'
  | 'flattenInto'
  | 'copyInto'
  | 'dropPictures'
  | 'cropSurfaces'
  | 'recutSurfaces'
  | 'resampleSurfaces'
  | 'shiftMask'
  | 'holdsMask'
  | 'turnQuarter'
  | 'pickAt'
  | 'fillLayer'
  | 'gradientLayer'
  | 'filterLayer'
  | 'previewFilter'
  | 'endFilterPreview'
  | 'wandRegion'
  | 'grownRegion'
  | 'quickRegion'
  | 'fillMask'
  | 'applyMask'
  | 'invertMask'
  | 'layerPictures'
  | 'layerPicture'
  | 'flattenedPixels'
  | 'lightPicture'
  | 'flattenFloat'
  | 'gradesPixels'
  | 'flattenRegion'
  | 'fillPath'
  | 'strokeRuns'
  | 'endPenPath'
  | 'penDrawing'
  | 'penSelection'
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

// A stack the store hands an engine without writing it — the same again after a step that failed
// half through (`rehand`): brought there as a step brings it.
handEnginesWith((path, state) => canvasHost(path)?.stepTo(state))

/**
 * Whether the picture's page compiles the gradings' passes: its engine's capability, which never
 * changes. With no engine yet nothing is drawn, and the edits that would draw them wait for one —
 * so allowed, as an engine not mounted yet answers.
 */
export const gradesPixelsAt = (path: string): boolean => canvasHost(path)?.gradesPixels() ?? true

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
  // By generation only for a picture that moved: the map is built for it alone, once.
  let byGeneration: Map<number, History<CanvasState>> | null = null
  const wasOf = (path: string, generation: number): History<CanvasState> | undefined => {
    const there = previous.entries[path]
    if (there?.generation === generation) return there.history
    byGeneration ??= new Map(
      Object.values(previous.entries).map(entry => [entry.generation, entry.history]),
    )
    return byGeneration.get(generation)
  }
  for (const [path, { generation, history }] of Object.entries(state.entries)) {
    const was = wasOf(path, generation)
    if (!was || was === history) continue
    const gone = idsLeaving(was, history)
    if (gone.length) held.get(generation)?.host.releaseSteps(gone)
  }
}

type Step = History<CanvasState>['past'][number]

/**
 * The ids an entry holds things under: its own, and each of its parts' (`composed`) — a part keeps
 * its pixels under its own id, never let go otherwise.
 */
const ownersOf = (step: Step): string[] => [step.id, ...(step.parts ?? []).flatMap(ownersOf)]

/** The ids of a history's entries, done and undone, their parts' with them. */
const idsOf = ({ past, future }: History<CanvasState>): string[] =>
  [...past, ...future].flatMap(ownersOf)

/**
 * The ids `was` held and `now` holds nowhere — an entry undone stays, to be redone. By id: an id
 * two entries share is gone only once both are. A few hundred ids at most, cheap at every tick.
 */
function idsLeaving(was: History<CanvasState>, now: History<CanvasState>): string[] {
  const staying = new Set(idsOf(now))
  return [...new Set(idsOf(was))].filter(id => !staying.has(id))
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
