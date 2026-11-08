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
import { currentEditGesture, mergesInto, type EditGesture } from '@/core/gesture'
import { createKeyedHistory } from '@/core/historySteps'
import type { LayerPixels } from '@/engines/canvas/CanvasEngine'
import type { CanvasState } from '@/engines/canvas/canvasState'
import { collapseLayer, selectLayer } from '@/engines/canvas/commands'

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
}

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
 * A picture as its file was just read: a fresh history, clean, its pixels waiting for an engine,
 * under a generation of its own, so a tab already open on it rebuilds its engine.
 */
export function holdCanvas(path: string, state: CanvasState, pixels: readonly LayerPixels[]): void {
  readings += 1
  fieldGestures.delete(path)
  put(path, {
    state,
    history: emptyHistory(),
    savedMark: null,
    pixels,
    generation: readings,
    ready: false,
  })
}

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
 * One undoable edit, merged into the last entry when both are steps of the same gesture; a command
 * that refuses changes nothing and pushes nothing. False when nothing was pushed.
 */
export function runCanvasCommand(path: string, command: Command<CanvasState>): boolean {
  const entry = get().entries[path]
  if (!entry) return false
  const gesture = currentEditGesture()
  const merging = gesture !== null && mergesInto(fieldGestures.get(path) ?? null)
  const [state, history] = merging
    ? runCoalescing(entry.state, entry.history, command)
    : run(entry.state, entry.history, command)
  if (history === entry.history) return false
  put(path, { ...entry, state, history })
  fieldGestures.set(path, gesture)
  return true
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

/** Folds a group of the stack, or opens it — a way of looking, out of the history too. */
export function foldCanvasLayer(path: string, layerId: string, collapsed: boolean): void {
  patchEntry(path, entry => ({ ...entry, state: collapseLayer(entry.state, layerId, collapsed) }))
}

/**
 * The last entry reverted and forgotten — a guide pulled off a ruler and dropped back on it, which
 * leaves no step behind and nothing for ⇧⌘Z to bring back.
 */
export function discardLastCanvasStep(path: string): void {
  // The entry a gesture would merge into is gone: what comes next is a step of its own.
  fieldGestures.delete(path)
  patchEntry(path, entry => {
    const [state, history] = discardLast(entry.state, entry.history)
    return { ...entry, state, history }
  })
}

/** An entry that can no longer be replayed — its stroke's tiles are gone — and all behind it. */
export function forgetCanvasStep(path: string, commandId: string): void {
  patchEntry(path, entry => {
    const history = forget(entry.history, commandId)
    return history === entry.history ? entry : { ...entry, history }
  })
}

/** The engine of `generation` holds its pixels: the store lets go of the bytes they were read from. */
export function markCanvasReady(generation: number): void {
  const path = canvasPathOf(generation)
  if (path) patchEntry(path, entry => ({ ...entry, ready: true, pixels: [] }))
}

/** The file now holds the picture as it stood at `mark`: dirty is measured from there. */
export function markCanvasSaved(path: string, mark: Command<CanvasState> | null): void {
  patchEntry(path, entry => ({ ...entry, savedMark: mark }))
}

/** Let go: the file is read again the next time it is opened. */
export function forgetCanvas(path: string): void {
  fieldGestures.delete(path)
  useCanvases.setState(state => ({ entries: withoutKey(state.entries, path) }))
}

/**
 * What is held of `from` — stack, history, whether it is modified, and the engine bound to its
 * generation — taken to `to`, its file having moved.
 */
export function moveCanvas(from: string, to: string): void {
  const entry = get().entries[from]
  if (!entry) return
  fieldGestures.delete(from)
  // One write: an entry missing for an instant is a picture let go, and its engine with it.
  useCanvases.setState(state => ({ entries: { ...withoutKey(state.entries, from), [to]: entry } }))
}

/** ⌘Z, ⇧⌘Z, the Undo History's jump and « Discard History » over a held picture. */
export const canvasSteps = createKeyedHistory<string, CanvasState>(
  path => {
    const entry = get().entries[path]
    if (!entry) return null
    fieldGestures.delete(path)
    return { state: entry.state, history: entry.history }
  },
  (path, state, history) => patchEntry(path, entry => ({ ...entry, state, history })),
)
