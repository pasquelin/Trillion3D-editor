import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import {
  discardLast,
  emptyHistory,
  forget,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import {
  currentEditGesture,
  mergesInto,
  steppedIn,
  writingCancelled,
  type EditGesture,
} from '@/core/gesture'
import { createKeyedHistory, reached } from '@/core/historySteps'
import type { LayerPixels } from '@/engines/canvas/CanvasEngine'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { collapseLayers, revealLayer, selectLayer } from '@/engines/canvas/commands'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'

/**
 * The pictures the editor holds open for editing, by project path — AI Desktop Studio's
 * `stores/canvases` (a `createDocumentStore` of layer stacks), held by path as the editor holds
 * its other documents. The stack is here; its pixels live in the GPU textures of the engine the
 * tab mounts (`CanvasEngine`), which is why a picture is held only while its tab is open.
 */
type CanvasEntry = {
  state: CanvasState
  history: History<CanvasState>
  /** Where the history stood when the file last held what is shown: dirty is « it moved ». */
  savedMark: Command<CanvasState> | null
  /**
   * The pixels the file was read with, until the engine holds them: then they are let go here. A
   * PNG layer's bytes live on in the engine, as what a save writes of it until it is painted on
   * (`CanvasEditing`), which spares encoding it again; held here too, the others — a photo read
   * flat, a layer painted since — would sit in the page for the tab's life.
   */
  pixels: readonly LayerPixels[]
  /**
   * Which reading of the file this is, unique across every picture: what the tab's engine is
   * built for, and what follows the entry when its file moves (`imageEngines.ts`).
   */
  generation: number
  /** Whether the mounted engine holds those pixels: what an action waits for before it paints. */
  ready: boolean
  /**
   * The name its reading gave the picture's one layer — after its file, or as its model names it —
   * which follows it when its file moves: a picture renamed, or saved beside, and saved flat under
   * that name stays flat, with no `.ora` kept for a name (`flatLayerName`). Null when no reading
   * named it.
   */
  flatName: string | null
  /** What its model said of it when it is a model's image (`ModelRead`), else null. */
  model: ModelRead | null
}

/**
 * What a model's image held for painting was last read or saved as (`imageFiles.ts`): the picture
 * beside a `.gltf` that keeps it, when one does — a write of it from outside reads the image again,
 * as a write of the model does —, and the digest of its bytes: a write of the model that leaves them
 * as they were (a material saved) does not read it again over its undo steps. It follows the entry
 * when its file moves.
 */
export type ModelRead = { beside: string | null; digest: string }

type CanvasesState = { entries: Record<string, CanvasEntry> }

export const useCanvases = create<CanvasesState>(() => ({ entries: {} }))

const get = useCanvases.getState

export const canvasEntryOf = (path: string): CanvasEntry | null => get().entries[path] ?? null

export function isCanvasDirty(state: CanvasesState, path: string): boolean {
  const entry = state.entries[path]
  return entry !== undefined && markOf(entry.history) !== entry.savedMark
}

function put(path: string, entry: CanvasEntry): void {
  useCanvases.setState(state => ({ entries: { ...state.entries, [path]: entry } }))
}

function patchEntry(path: string, change: (entry: CanvasEntry) => CanvasEntry): void {
  const entry = get().entries[path]
  if (!entry) return
  const next = change(entry)
  if (next !== entry) put(path, next)
}

/** The readings handed out so far: each new one is the next. */
let readings = 0

/**
 * A picture as its file was just read: a fresh history, clean — unsaved when `unsaved`, held as
 * its file is not —, its pixels waiting for an engine, under a generation of its own, so a tab
 * already open on it rebuilds its engine; its one layer named `flatName` by that reading, and what
 * its model said of it (`model`) when it is a model's image.
 */
export function holdCanvas(
  path: string,
  state: CanvasState,
  pixels: readonly LayerPixels[],
  {
    unsaved = false,
    flatName = null,
    model = null,
  }: { unsaved?: boolean; flatName?: string | null; model?: ModelRead | null } = {},
): void {
  readings += 1
  fieldGestures.delete(path)
  put(path, {
    state,
    history: emptyHistory(),
    savedMark: unsaved ? NEVER_SAVED : null,
    pixels,
    generation: readings,
    ready: false,
    flatName,
    model,
  })
}

/**
 * The mark of a picture held as no file holds it — read reduced past the largest side: no step of
 * its history is it, so it reads unsaved until a save marks where it stands.
 */
const NEVER_SAVED: Command<CanvasState> = {
  id: 'canvas:never-saved',
  apply: state => state,
  revert: state => state,
}

/** Whether `path` is held as no file holds it (`NEVER_SAVED`), until a save writes it. */
export const heldAsNoFile = (path: string): boolean =>
  canvasEntryOf(path)?.savedMark === NEVER_SAVED

/** Where the picture of `generation` is held now — it follows its file — or null once let go. */
export function canvasPathOf(generation: number): string | null {
  const held = Object.entries(get().entries).find(([, entry]) => entry.generation === generation)
  return held?.[0] ?? null
}

/**
 * The gesture (`core/gesture.ts`) each picture's last entry was pushed in — a slider of a panel, a
 * layer or a guide dragged, a caption typed: its steps are one ⌘Z, and an entry pushed in between,
 * or a ⌘Z, starts a new one rather than being swallowed by it.
 */
const fieldGestures = new Map<string, EditGesture | null>()

/**
 * What a move along a picture's history did: moved, nothing to move, or stopped short by a step
 * that could not be undone or redone (`failed`) — said once in the log (`stoppedWords`).
 */
export type CanvasMove = 'moved' | 'still' | 'stopped'

/**
 * The steps whose pixels went during a move along a picture's history, by picture, while one
 * runs. Brought to each step it crosses, the engine may rebuild its surfaces and let strokes'
 * tiles go from inside it (`forgetCanvasStep`): taken off at once, they came back with the move's
 * write — dead steps whose ⌘Z emptied the past.
 */
const lostDuring = new Map<string, string[]>()

/**
 * `move` run as one move of `path`'s history, the steps lost meanwhile taken off once it wrote.
 * Within another move of the same picture it is a part of that one: the outer move takes them off.
 */
function moving<T>(path: string, move: () => T): T {
  if (lostDuring.has(path)) return move()
  const lost: string[] = []
  lostDuring.set(path, lost)
  try {
    return move()
  } finally {
    lostDuring.delete(path)
    forgetSteps(path, lost)
  }
}

/**
 * The entries `ids` taken off `path`'s history, with all behind each, in one write: a resize of many
 * strokes is not as many wakings of every subscriber.
 */
function forgetSteps(path: string, ids: readonly string[]): void {
  if (ids.length === 0) return
  patchEntry(path, entry => {
    const history = ids.reduce((left, id) => forget(left, id), entry.history)
    return history === entry.history ? entry : { ...entry, history }
  })
}

/**
 * That a move along `path`'s history stopped short, in the log's language or `lng`: the log line
 * and an agent's answer say it the same way, whatever stopped it.
 */
export const stoppedWords = (path: string, lng?: string): string =>
  i18n.t('undoHistory.stopped', { path, lng })

const sayStopped = (path: string): void => writeLog('warning', 'image', stoppedWords(path))

/**
 * How a picture's engine is handed a stack the store does not write — told by the registry of
 * engines (`canvasHosts.ts`), which reads this store as it loads and so cannot be imported here.
 */
let handEngine: (path: string, state: CanvasState) => void = () => undefined

export function handEnginesWith(hand: (path: string, state: CanvasState) => void): void {
  handEngine = hand
}

/**
 * The stack handed to the engine again, unchanged: a step that failed half through left it on a
 * stack of its own — a part done and undone again —, which the store, its state the same, never
 * pushes.
 */
function rehand(path: string): void {
  const state = get().entries[path]?.state
  if (state) handEngine(path, state)
}

/**
 * One undoable edit, merged into the last entry when both are steps of the same gesture; a command
 * that refuses changes nothing and pushes nothing. False when nothing was pushed.
 */
export function runCanvasCommand(path: string, command: Command<CanvasState>): boolean {
  return moving(path, () => {
    const entry = get().entries[path]
    if (!entry) return false
    // The rest of a drag a ⌘Z took back lands nowhere: done, not refused.
    if (writingCancelled()) return true
    const gesture = currentEditGesture()
    const merging = gesture !== null && mergesInto(fieldGestures.get(path) ?? null)
    const [state, history] = merging
      ? runCoalescing(entry.state, entry.history, command)
      : run(entry.state, entry.history, command)
    if (history === entry.history) {
      if (command.failed?.()) rehand(path)
      return false
    }
    put(path, { ...entry, state, history })
    fieldGestures.set(path, steppedIn(gesture))
    return true
  })
}

/**
 * Arms a layer — what the brush paints on and the panels describe. Out of the history: nobody
 * wants ⌘Z to give them back a selected layer.
 */
export function armCanvasLayer(path: string, layerId: string): void {
  patchEntry(path, entry =>
    entry.state.activeLayerId === layerId
      ? entry
      : { ...entry, state: selectLayer(entry.state, layerId) },
  )
}

/**
 * Folds groups of the stack, or layers' adjustments, or opens them — a way of looking, out of the
 * history too. Several in one change and one pass: the panel's Fold all redraws the list once.
 * None to change, and the store is left alone.
 */
export function foldCanvasLayers(
  path: string,
  layerIds: readonly string[],
  collapsed: boolean,
): void {
  patchEntry(path, entry => {
    const state = collapseLayers(entry.state, new Set(layerIds), collapsed)
    return state === entry.state ? entry : { ...entry, state }
  })
}

/** Opens what hides a layer's rows in the Layers panel (`revealLayer`), out of the history too. */
export function revealCanvasLayer(path: string, layerId: string): void {
  patchEntry(path, entry => {
    const state = revealLayer(entry.state, layerId)
    return state === entry.state ? entry : { ...entry, state }
  })
}

/**
 * The last entry reverted and forgotten when it is `stepId` — a guide pulled off a ruler and
 * dropped back on it, a caption born and left empty —, which leaves no step behind and nothing for
 * ⇧⌘Z to bring back. Whether it went: an entry pushed since (an agent's edit), or a history
 * discarded meanwhile, and it stays.
 */
export function discardLastCanvasStep(path: string, stepId: string): boolean {
  return moving(path, () => {
    const entry = get().entries[path]
    if (!entry || entry.history.past.at(-1)?.id !== stepId) return false
    const [state, history] = discardLast(entry.state, entry.history)
    // The entry a gesture would merge into is gone: what comes next is a step of its own.
    fieldGestures.delete(path)
    put(path, { ...entry, state, history })
    return true
  })
}

/**
 * An entry that can no longer be replayed — its stroke's tiles are gone — and all behind it. Heard
 * during a move of the history, once that move wrote (`lostDuring`).
 */
export function forgetCanvasStep(path: string, commandId: string): void {
  const lost = lostDuring.get(path)
  if (lost) lost.push(commandId)
  else forgetSteps(path, [commandId])
}

/** The engine of `generation` holds its pixels: the store lets go of the bytes they were read from. */
export function markCanvasReady(generation: number): void {
  const path = canvasPathOf(generation)
  if (path) patchEntry(path, entry => ({ ...entry, ready: true, pixels: [] }))
}

/**
 * The file now holds the picture as it stood at `mark`: dirty is measured from there. A save into
 * its model says what the model holds now (`model`); any other leaves a picture of its own — a
 * model's image read reduced, saved beside, is one from then on.
 */
export function markCanvasSaved(
  path: string,
  mark: Command<CanvasState> | null,
  model: ModelRead | null = null,
): void {
  patchEntry(path, entry => ({ ...entry, savedMark: mark, model }))
}

/** Let go: the file is read again the next time it is opened. */
export function forgetCanvas(path: string): void {
  fieldGestures.delete(path)
  useCanvases.setState(state => ({ entries: withoutKey(state.entries, path) }))
}

/**
 * What is held of `from` — stack, history, whether it is modified, the engine bound to its
 * generation, the name its reading gave its layer — taken to `to`, its file having moved, with what
 * its model says of it from there (`model`, as it was when left out).
 */
export function moveCanvas(
  from: string,
  to: string,
  model?: (held: ModelRead | null) => ModelRead | null,
): void {
  const held = get().entries[from]
  if (!held) return
  fieldGestures.delete(from)
  const entry = model ? { ...held, model: model(held.model) } : held
  // One write: an entry missing for an instant is a picture let go, and its engine with it.
  useCanvases.setState(state => ({ entries: { ...withoutKey(state.entries, from), [to]: entry } }))
}

/** The moves of `canvasSteps`, each answering whether it moved. */
const keyedSteps = createKeyedHistory<string, CanvasState>(
  path => {
    const entry = get().entries[path]
    if (!entry) return null
    fieldGestures.delete(path)
    return { state: entry.state, history: entry.history }
  },
  (path, state, history) => patchEntry(path, entry => ({ ...entry, state, history })),
  path => fieldGestures.get(path) ?? null,
)

/**
 * A move of `path`'s history to `target` steps (read off the history it starts from), and what it
 * did. Stopped short, it is said once: ⌘Z otherwise only emptied the list, without a word.
 */
function stepped(path: string, target: (history: History<CanvasState>) => number): CanvasMove {
  const before = get().entries[path]?.history
  if (!before) return 'still'
  const applied = target(before)
  return moving(path, () => {
    const moved = keyedSteps.jump(path, applied)
    const after = get().entries[path]?.history
    if (after && after !== before && !reached(before, after, applied)) {
      sayStopped(path)
      rehand(path)
      return 'stopped'
    }
    return moved ? 'moved' : 'still'
  })
}

/** ⌘Z, ⇧⌘Z, the Undo History's jump and « Discard History » over a held picture. */
export const canvasSteps = {
  undo: (path: string): CanvasMove => stepped(path, history => history.past.length - 1),
  redo: (path: string): CanvasMove => stepped(path, history => history.past.length + 1),
  jump: (path: string, applied: number): CanvasMove => stepped(path, () => applied),
  clear: keyedSteps.clear,
}
