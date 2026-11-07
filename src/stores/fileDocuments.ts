import { create } from 'zustand'
import {
  emptyHistory,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import { currentEditGesture } from '@/core/gesture'
import { createKeyedHistory } from '@/core/historySteps'
import { withoutKey } from '@shared/collections'
import { sameValues } from '@/helpers/objects'
import { projectFs } from '@/stores/project'
import { normalizePath, readJson, readText, writeJson } from '@/vfs/types'
import { messageOf } from '@shared/guards'

/**
 * The files the editor edits as FORMS — a control map, a material, a Level Sequence… — held by
 * path, each with its undo history: AI Desktop Studio's `useFileDocument`, held in a store rather
 * than in the component so the actions an agent calls and the tab a person types in edit ONE
 * document. ⌘Z reaches it as it reaches an interface (`stores/gui.ts`), apart from the level's
 * history.
 */

/** What went wrong, told apart: a text that does not parse, a disk that refused the write. */
type FileTrouble = 'invalid' | 'writeFailed'

type FileDocumentEntry<T> = {
  value: T
  history: History<T>
  /** The history mark when it was last written: dirty is « the mark moved ». */
  savedMark: Command<T> | null
  /** The same document as text. Authoritative while `ahead`. */
  source: string
  /**
   * 🛑 The text and the value are ONE state with a direction, not two to reconcile: while `ahead`
   * the text is what will be saved, and any form edit rewrites it (ADS's `useFileDocument`).
   */
  ahead: boolean
  trouble: FileTrouble | null
  /** Why the last read of the text or the value refused, in the format's own words. */
  reason: string | null
  /** What a save learnt from the neighbours — a context two files claim. */
  notice: string | null
}

type FileDocumentsPort<T> = {
  /** Refuses rather than answering null — what turns a file, a text or an input into a value. */
  parse: (value: unknown) => T
  /**
   * Asked AFTER the write, from the disk: what a file can only learn once its neighbours can be
   * read beside it.
   */
  afterSave?: (path: string, value: T) => Promise<string | null>
  /**
   * What the file holds when it is not the value itself — a Level Sequence is held as the editor
   * reads it and written as OpenTimelineIO. `parse` then reads both.
   */
  write?: (path: string, value: T) => unknown
  /**
   * A file that is not JSON — a material is MaterialX, which is XML: what `parse` is handed is
   * what `read` makes of the text, and what is written is the text `write` gives. `write` throws
   * to refuse a save, with the reason.
   */
  text?: {
    read: (text: string, path: string) => unknown
    write: (path: string, value: T) => string
  }
}

type SaveResult = { ok: true } | { ok: false; reason: string }

const formatted = (value: unknown): string => JSON.stringify(value, null, 2)

/** One family of these files: a store, and the gestures made on it. */
export function createFileDocuments<T>({ parse, afterSave, write, text }: FileDocumentsPort<T>) {
  const readFile = async (path: string): Promise<unknown> =>
    text ? text.read(await readText(projectFs(), path), path) : readJson(projectFs(), path)
  const writeFile = (path: string, value: T): Promise<void> =>
    text
      ? projectFs().write(path, text.write(path, value))
      : writeJson(projectFs(), path, write ? write(path, value) : value)
  const useEntries = create<{ entries: Record<string, FileDocumentEntry<T>> }>(() => ({
    entries: {},
  }))
  const reading = new Map<string, Promise<FileDocumentEntry<T>>>()
  /** The field gesture each file's last entry was pushed in: its steps are one ⌘Z, as in ADS. */
  const gestures = new Map<string, number | null>()

  const entryOf = (path: string): FileDocumentEntry<T> | null =>
    useEntries.getState().entries[path] ?? null

  const isDirty = (entry: FileDocumentEntry<T>): boolean =>
    entry.ahead || markOf(entry.history) !== entry.savedMark

  function patch(path: string, change: Partial<FileDocumentEntry<T>>): void {
    const entry = entryOf(path)
    if (!entry) return
    useEntries.setState(state => ({
      entries: { ...state.entries, [path]: { ...entry, ...change } },
    }))
  }

  /** The file as it was just read or written whole: a fresh history, clean. */
  function hold(path: string, value: T): FileDocumentEntry<T> {
    const entry: FileDocumentEntry<T> = {
      value,
      history: emptyHistory(),
      savedMark: null,
      source: formatted(value),
      ahead: false,
      trouble: null,
      reason: null,
      notice: null,
    }
    useEntries.setState(state => ({ entries: { ...state.entries, [path]: entry } }))
    return entry
  }

  /** A new file: written as its format writes it, then held. A refused write holds nothing. */
  async function createFile(path: string, value: T): Promise<FileDocumentEntry<T>> {
    await writeFile(path, value)
    return hold(path, value)
  }

  function held(path: string): FileDocumentEntry<T> {
    const entry = entryOf(path)
    if (!entry) throw new Error(`${path} is not open`)
    return entry
  }

  /** Read from the file the first time it is asked for; refused when it does not parse. */
  async function ensure(path: string): Promise<FileDocumentEntry<T>> {
    const clean = normalizePath(path)
    const open = entryOf(clean)
    if (open) return open
    const pending = reading.get(clean)
    if (pending) return pending
    const read = (async () => hold(clean, parse(await readFile(clean))))()
    reading.set(clean, read)
    try {
      return await read
    } finally {
      reading.delete(clean)
    }
  }

  /** One undoable step: the value replaced whole. A value equal to the held one is no step. */
  function change(path: string, next: T): void {
    const entry = held(path)
    const previous = entry.value
    const command: Command<T> = {
      id: 'replace',
      apply: () => next,
      revert: () => previous,
      refuses: state => sameValues(state, next),
    }
    const gesture = currentEditGesture()
    const merging = gesture !== null && gestures.get(path) === gesture
    const [value, history] = (merging ? runCoalescing : run)(entry.value, entry.history, command)
    if (history !== entry.history) gestures.set(path, gesture)
    patch(path, {
      value,
      history,
      source: formatted(value),
      ahead: false,
      trouble: null,
      reason: null,
      notice: null,
    })
  }

  /** Takes what was typed. The value follows on the next `adopt` or `save`, never per keystroke. */
  function changeSource(path: string, source: string): void {
    patch(path, { source, ahead: true, trouble: null, reason: null, notice: null })
  }

  function refused(path: string, error: unknown): false {
    patch(path, { trouble: 'invalid', reason: messageOf(error) })
    return false
  }

  /** Reads the text back into a value — what LEAVING a text view has to do first. */
  function adopt(path: string): boolean {
    const entry = held(path)
    if (!entry.ahead) return true
    let next: T
    try {
      next = parse(JSON.parse(entry.source))
    } catch (error) {
      return refused(path, error)
    }
    change(path, next)
    // A text that parses to what the value already holds is no step, and still no longer ahead.
    patch(path, { ahead: false, source: formatted(held(path).value) })
    return true
  }

  async function save(path: string): Promise<SaveResult> {
    if (!adopt(path)) return { ok: false, reason: held(path).reason ?? 'invalid' }
    const entry = held(path)
    let next: T
    try {
      next = parse(entry.value)
    } catch (error) {
      refused(path, error)
      return { ok: false, reason: messageOf(error) }
    }
    const mark = markOf(entry.history)
    try {
      await writeFile(path, next)
    } catch (error) {
      // 🛑 Told apart from a parse failure: caught under one message, a full disk read as
      // « this text is not valid » over text that was perfectly valid.
      patch(path, { trouble: 'writeFailed', reason: messageOf(error) })
      return { ok: false, reason: `${path} could not be written: ${messageOf(error)}` }
    }
    const now = held(path)
    // What was written is the value READ BACK — defaults filled in, as the file now says. Edits
    // made while the write was on its way stay theirs, and the document stays modified. With no
    // default to fill in it stays the same object: a copy would draw a whole canvas again.
    const unchanged = markOf(now.history) === mark && !now.ahead
    patch(path, {
      savedMark: mark,
      trouble: null,
      reason: null,
      ...(unchanged
        ? { value: sameValues(next, now.value) ? now.value : next, source: formatted(next) }
        : {}),
    })
    patch(path, { notice: afterSave ? await afterSave(path, next) : null })
    return { ok: true }
  }

  // Refused, naming the file, when it is not open. The text follows a value that moved (typed text
  // is read back first: `afterTyped`); a history discarded leaves the value, and the text typed
  // over it, where they are.
  const history = createKeyedHistory<string, T>(
    path => {
      const { value, history: steps } = held(path)
      return { state: value, history: steps }
    },
    (path, value, steps) =>
      patch(
        path,
        value === held(path).value
          ? { history: steps }
          : { value, history: steps, source: formatted(value), ahead: false, trouble: null },
      ),
  )

  /**
   * A move along the history, once text typed and not read back is: it is then a step, one redo
   * away rather than gone. A text that does not read holds the move, and stays as typed.
   */
  const afterTyped =
    <Rest extends unknown[]>(move: (path: string, ...rest: Rest) => boolean) =>
    (path: string, ...rest: Rest): boolean =>
      adopt(path) && move(path, ...rest)

  return {
    useEntries,
    entryOf,
    /** The Undo History's jump: undone or redone until `applied` steps stand, in one write. */
    jump: afterTyped(history.jump),
    /** « Discard History »: the file stays as held, and so does whether it is modified. */
    clearHistory: history.clear,
    /** The entry of a file that has to be open: refused, naming it, when it is not. */
    held,
    isDirty,
    ensure,
    hold,
    create: createFile,
    change,
    changeSource,
    adopt,
    save,
    undo: afterTyped(history.undo),
    redo: afterTyped(history.redo),
    /** Let go without saving: the next opening reads the file again — Don't save on a close. */
    forget(path: string): void {
      useEntries.setState(state => ({ entries: withoutKey(state.entries, path) }))
    },
    /**
     * The file moved: what is held of it, edits and history, goes with it to `to`, as the open
     * scene follows its file. A document already held there is never written over.
     */
    move(from: string, to: string): void {
      const entry = entryOf(from)
      if (!entry || entryOf(to)) return
      useEntries.setState(state => ({
        entries: { ...withoutKey(state.entries, from), [to]: entry },
      }))
    },
    /**
     * What the document says, rewritten from outside — the paths it stores, after a move rewrote
     * its file's (`followMoves`): one undoable step, still saved when it was and `written` says its
     * file took the same rewrite. Text typed and not read back yet is rewritten where it stands,
     * still ahead; a rewrite the format refuses is no step.
     */
    rewrite(path: string, rewrite: (value: unknown) => unknown, written: boolean): void {
      const entry = entryOf(path)
      if (!entry) return
      if (entry.ahead) {
        let typed: unknown
        try {
          typed = JSON.parse(entry.source)
        } catch {
          // Not valid yet: whatever it names, it is the person's text until it reads.
          return
        }
        const next = rewrite(typed)
        if (!sameValues(next, typed)) patch(path, { source: formatted(next) })
        return
      }
      let next: T
      try {
        next = parse(rewrite(entry.value))
      } catch {
        return
      }
      if (sameValues(next, entry.value)) return
      const saved = !isDirty(entry) && written
      change(path, next)
      if (saved) patch(path, { savedMark: markOf(held(path).history) })
    },
    /**
     * The file changed on disk (an agent's `files.write`, another tab): read again when nothing
     * here is unsaved. A save of our own reads back what is already held, and is left.
     */
    async reread(path: string): Promise<void> {
      const entry = entryOf(path)
      if (!entry || isDirty(entry)) return
      let next: T
      try {
        next = parse(await readFile(path))
      } catch {
        // Gone, moved or broken from outside: the tab keeps what it showed.
        return
      }
      const now = entryOf(path)
      if (now && !isDirty(now) && !sameValues(now.value, next)) hold(path, next)
    },
  }
}

export type FileDocuments<T> = ReturnType<typeof createFileDocuments<T>>
