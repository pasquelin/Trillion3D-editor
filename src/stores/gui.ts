import { create } from 'zustand'
import {
  emptyHistory,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import { currentEditGesture, mergesInto, steppedIn, writingCancelled } from '@/core/gesture'
import { createKeyedHistory } from '@/core/historySteps'
import { setUiSelection } from '@/engines/gui/guiCommands'
import { newGui, type GuiState } from '@/engines/gui/guiState'
import type { SelectionMode } from '@/helpers/selection'
import { withoutKey } from '@shared/collections'
import type { UiDocument, UiTrouble } from '@shared/domain/ui'

/**
 * The interfaces the editor holds, by project path: what each file says, its undo history, what
 * is selected. ADS keeps one `createDocumentStore` per kind; this is that store for one kind, so
 * ⌘Z in an interface never reaches the level's history.
 */
export type GuiEntry = {
  state: GuiState
  history: History<GuiState>
  /** The history mark when it was last written: dirty is « the mark moved ». */
  savedMark: Command<GuiState> | null
  /**
   * Why the file did not open. A troubled interface opens empty and refuses to save, or a
   * half-synced file would be one ⌘S away from being blank for good.
   */
  trouble: UiTrouble | null
  /** The studio's block of the file (`documentId`, `documentKind`), written back as it was read. */
  stamp: Record<string, unknown>
}

type GuisState = { entries: Record<string, GuiEntry> }

export const useGuis = create<GuisState>(() => ({ entries: {} }))

const get = useGuis.getState
const EMPTY = newGui()

export const guiOf = (state: GuisState, path: string): GuiState =>
  state.entries[path]?.state ?? EMPTY

export const guiEntryOf = (path: string): GuiEntry | null => get().entries[path] ?? null

export function isGuiDirty(state: GuisState, path: string): boolean {
  const entry = state.entries[path]
  return entry !== undefined && markOf(entry.history) !== entry.savedMark
}

function patchEntry(path: string, change: (entry: GuiEntry) => GuiEntry): void {
  const entry = get().entries[path]
  if (!entry) return
  const next = change(entry)
  if (next !== entry) useGuis.setState(state => ({ entries: { ...state.entries, [path]: next } }))
}

/** An interface as its file was just read: a fresh history, clean. */
export function holdGui(
  path: string,
  state: GuiState,
  trouble: UiTrouble | null,
  stamp: Record<string, unknown>,
): void {
  const entry: GuiEntry = { state, history: emptyHistory(), savedMark: null, trouble, stamp }
  useGuis.setState(current => ({ entries: { ...current.entries, [path]: entry } }))
}

/** The field gesture (`core/gesture.ts`) each interface's last entry was pushed in. */
const gestures = new Map<string, number | null>()

/**
 * One undoable edit. `coalesce` merges it into the step before when both carry the same id — a
 * field typed or scrubbed is one ⌘Z, as in the level's Details. False when nothing changed.
 */
export function runGuiCommand(path: string, command: Command<GuiState>, coalesce = false): boolean {
  const entry = get().entries[path]
  if (!entry) throw new Error(`The interface ${path} is not open`)
  // The rest of a drag a ⌘Z took back lands nowhere: done, not refused.
  if (writingCancelled()) return true
  // ADS's rule: a field's steps merge inside its gesture and never across two of them.
  const merging = coalesce && mergesInto(gestures.get(path) ?? null)
  const [state, history] = (merging ? runCoalescing : run)(entry.state, entry.history, command)
  if (history === entry.history) return false
  gestures.set(path, steppedIn(currentEditGesture()))
  patchEntry(path, held => ({ ...held, state, history }))
  return true
}

const guiHistory = createKeyedHistory<string, GuiState>(
  path => get().entries[path] ?? null,
  (path, state, history) => patchEntry(path, held => ({ ...held, state, history })),
  path => gestures.get(path) ?? null,
)

export const undoGui = guiHistory.undo
export const redoGui = guiHistory.redo
/** The Undo History's jump: undone or redone until `applied` steps stand, in one write. */
export const jumpGui = guiHistory.jump
/** « Discard History »: the interface stays as held, and so does whether it is modified. */
export const clearGuiHistory = guiHistory.clear

/**
 * What is designated, written WITHOUT an entry in the history — a click is not an edit. Guarded
 * on the ids: clicking a row already selected must not have the stage redraw.
 */
export function selectInGui(
  path: string,
  ids: readonly string[],
  mode: SelectionMode = 'replace',
): void {
  patchEntry(path, entry => {
    const next = setUiSelection(entry.state, ids, mode)
    return next.selectedIds === entry.state.selectedIds ? entry : { ...entry, state: next }
  })
}

/** Let go without saving: the next opening reads the file again — Don't save on a tab's close. */
export function forgetGui(path: string): void {
  useGuis.setState(state => ({ entries: withoutKey(state.entries, path) }))
}

/**
 * The interface's file moved: what is held of it, edits and history, goes with it to `to`, as the
 * open scene follows its file. An interface already held there is never written over.
 */
export function moveGui(from: string, to: string): void {
  const entry = get().entries[from]
  if (!entry || get().entries[to]) return
  useGuis.setState(state => ({ entries: { ...withoutKey(state.entries, from), [to]: entry } }))
}

/**
 * The document rewritten from outside — the paths it stores, after a move rewrote its file's:
 * one undoable step, still saved when it was and `written` says its file took the same rewrite.
 * An interface that did not open holds nothing of its file to follow.
 */
export function rewriteGui(
  path: string,
  rewrite: (document: UiDocument) => UiDocument,
  written: boolean,
): void {
  const entry = get().entries[path]
  if (!entry || entry.trouble) return
  const before = entry.state.document
  const after = rewrite(before)
  if (after === before) return
  const saved = !isGuiDirty(get(), path) && written
  runGuiCommand(path, {
    id: 'files.move',
    apply: state => ({ ...state, document: after }),
    revert: state => ({ ...state, document: before }),
  })
  if (saved) patchEntry(path, held => ({ ...held, savedMark: markOf(held.history) }))
}

/** Written to disk where the history stands now, under the stamp the file now carries. */
export function markGuiSaved(path: string, stamp: Record<string, unknown>): void {
  patchEntry(path, entry => ({ ...entry, savedMark: markOf(entry.history), trouble: null, stamp }))
}
