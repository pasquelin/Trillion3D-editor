import { create } from 'zustand'
import {
  emptyHistory,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import { createKeyedHistory } from '@/core/historySteps'
import { keyedRuns } from '@/helpers/keyedRuns'
import { withoutKey } from '@shared/collections'
import { sameValues } from '@/helpers/objects'
import {
  onProjectChange,
  ProjectChanged,
  projectFs,
  readStart,
  takeBackUnlessOpen,
} from '@/stores/project'
import { normalizePath, readText, writeJson } from '@/vfs/types'
import { namedDocument, readDocument } from '@/model/documentNames'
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
   * Asked BEFORE the write: why the file is not to be written yet, or null. Answered, the save is
   * refused with that reason, the file left as it is.
   */
  beforeSave?: (path: string) => Promise<string | null>
  /**
   * Told what a file holds each time it is read, before `parse`: an older version of a format may
   * have to move what it held elsewhere first (a Level Sequence's playback, onto a player).
   */
  seen?: (path: string, raw: unknown) => void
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

/** How many times a file read under a write is read again before what it read is held. */
const READ_TRIES = 4

const formatted = (value: unknown): string => JSON.stringify(value, null, 2)

/** One family of these files: a store, and the gestures made on it. */
export function createFileDocuments<T>({
  parse,
  afterSave,
  beforeSave,
  seen,
  text,
}: FileDocumentsPort<T>) {
  const readRaw = async (path: string): Promise<unknown> =>
    text
      ? text.read(await readText(projectFs(), path), path)
      : await readDocument(projectFs(), path)
  const readFile = async (path: string): Promise<unknown> => {
    const raw = await readRaw(path)
    seen?.(path, raw)
    return raw
  }
  /** The file at `path` as it parses, or what refused it: whoever reads weighs both alike. */
  const readOutcome = async (path: string): Promise<{ value: T } | { error: unknown }> => {
    try {
      return { value: parse(await readFile(path)) }
    } catch (error) {
      return { error }
    }
  }
  /** The files the family is writing — a save, a new file —, while it writes them. */
  const writes = keyedRuns()
  const writeFile = (path: string, value: T): Promise<void> =>
    writes.during(normalizePath(path), () =>
      text ? projectFs().write(path, text.write(path, value)) : writeJson(projectFs(), path, value),
    )
  const useEntries = create<{
    entries: Record<string, FileDocumentEntry<T>>
    /**
     * The files whose read failed while a reader showed them (`shown`), nothing held of them: what
     * their tab says — a Level Sequence's shows a stage (`workingScene.ts`). Gone once one is held
     * or let go, once no reader shows it any more, or once another project opens.
     */
    unreadable: Readonly<Record<string, true>>
  }>(() => ({ entries: {}, unreadable: {} }))
  const reading = new Map<string, Promise<FileDocumentEntry<T>>>()
  /** The files a reader shows (`shown`), counted. */
  const readers = keyedRuns()
  // Another project open, or none: the reads under way are that project's, refused as they end
  // (`readHeld`); the next ask reads the open project's file. What is held is let go of by the
  // documents' own pass (`startDocumentKinds`), whose `held` names every entry.
  onProjectChange(() => {
    reading.clear()
    useEntries.setState({ unreadable: {} })
    // A gesture of the last project's never runs on into a fresh entry at the same path.
    history.forgetAll()
  })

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
    useEntries.setState(state => ({
      entries: { ...state.entries, [path]: entry },
      unreadable: withoutKey(state.unreadable, path),
    }))
    return entry
  }

  /**
   * A new file: written as its format writes it, then held. A refused write holds nothing, nor one
   * another project's opening overtook: written in the last project, it is taken back there.
   */
  async function createFile(path: string, value: T): Promise<FileDocumentEntry<T>> {
    const files = projectFs()
    await writeFile(path, value)
    await takeBackUnlessOpen(files, path)
    return hold(path, value)
  }

  function held(path: string): FileDocumentEntry<T> {
    const entry = entryOf(path)
    if (!entry) throw new Error(`${path} is not open`)
    return entry
  }

  /**
   * The file as it reads, then held. The editor writing it meanwhile — fixed, made again — reads
   * it again: what was read is older, and whoever waits asked for the file as it is. Another
   * project opened meanwhile refuses it: whoever waits asked for the last project's file, and would
   * otherwise change and save the one at the same path in this one. Held meanwhile, it is left as
   * held.
   */
  async function readHeld(path: string, tries = READ_TRIES): Promise<FileDocumentEntry<T>> {
    const read = readStart(path)
    const outcome = await readOutcome(path)
    if (!read.sameProject()) throw new ProjectChanged()
    const now = entryOf(path)
    if (now) return now
    // The last try counts whatever this project's file held: writes that keep coming (a drag in
    // another tab) would otherwise keep every caller waiting.
    if (tries > 1 && !read.unchanged()) return readHeld(path, tries - 1)
    if ('error' in outcome) throw outcome.error
    return hold(path, outcome.value)
  }

  /** Read from the file the first time it is asked for; refused when it does not parse. */
  async function ensure(path: string): Promise<FileDocumentEntry<T>> {
    const clean = normalizePath(path)
    const open = entryOf(clean)
    if (open) return open
    const pending = reading.get(clean)
    if (pending) return pending
    const read = readHeld(clean)
    reading.set(clean, read)
    try {
      return await read
    } catch (error) {
      // Held as unreadable while a reader shows it (`shown`): one opened later — after an agent's
      // read, or its tab closed while it read — says nothing before its own read answers. A read
      // another project overtook says nothing either.
      if (readers.has(clean) && !(error instanceof ProjectChanged))
        useEntries.setState(state => ({ unreadable: { ...state.unreadable, [clean]: true } }))
      throw error
    } finally {
      // A newer read stands there once another project opened: it is left.
      if (reading.get(clean) === read) reading.delete(clean)
    }
  }

  /** One undoable step: the value replaced whole. A value equal to the held one is no step. */
  function change(path: string, next: T): void {
    // ADS's rule, the rest of a drag a ⌘Z took back refused (`GestureCancelled`).
    const merging = history.merges(path)
    const entry = held(path)
    const previous = entry.value
    const command: Command<T> = {
      id: 'replace',
      apply: () => next,
      revert: () => previous,
      refuses: state => sameValues(state, next),
    }
    const [value, steps] = (merging ? runCoalescing : run)(entry.value, entry.history, command)
    if (steps !== entry.history) history.pushed(path)
    patch(path, {
      value,
      history: steps,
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
      // Under the names its kind holds now, as its file is read: text pasted from an older file.
      next = parse(namedDocument(path, JSON.parse(entry.source)))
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
    const refusal = await beforeSave?.(path)
    if (refusal) return { ok: false, reason: refusal }
    // Closed while the save waited — « Don't save » —: nothing is left to write.
    const entry = entryOf(path)
    if (!entry) return { ok: false, reason: `${path} is not open` }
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
    const now = entryOf(path)
    // Closed while it was written: the file holds what was asked, and nothing is held to mark.
    if (!now) return { ok: true }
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

  async function reread(path: string, tries = READ_TRIES): Promise<void> {
    const entry = entryOf(path)
    if (!entry || isDirty(entry)) return
    const read = readStart(path)
    const outcome = await readOutcome(path)
    if (!read.sameProject()) return
    // A change told since — a write under way, which may be what broke the read: read again rather
    // than leave it to that change's own read, which a tab dirty at that moment gave up — what is
    // held would stay older than the file. Past the last try, nothing read is held: writes still
    // coming have reads of their own.
    if (!read.unchanged()) return tries > 1 ? reread(path, tries - 1) : undefined
    // Gone, moved or broken from outside: the tab keeps what it showed.
    if ('error' in outcome) return
    const now = entryOf(path)
    if (now && !isDirty(now) && !sameValues(now.value, outcome.value)) hold(path, outcome.value)
  }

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
    /**
     * The file as it parses, held by nothing and told to nobody (`seen`): a glance at what it says,
     * for a reader that edits nothing. Refused when it does not parse.
     */
    peek: async (path: string): Promise<T> => parse(await readRaw(path)),
    hold,
    create: createFile,
    change,
    changeSource,
    adopt,
    save,
    undo: afterTyped(history.undo),
    redo: afterTyped(history.redo),
    /** A step of a history the file is undone with — a sequence's scene's — ends its redo. */
    steppedBeside: history.steppedBeside,
    /**
     * A reader showing `path` — a tab, a panel (`useFileDocument`) — until the answer is called. A
     * read that failed is remembered while one does, and forgotten as the last goes: the file's tab
     * opened again says no failure, and builds nothing on one, before its own read answers.
     */
    shown(path: string): () => void {
      const clean = normalizePath(path)
      const release = readers.hold(clean)
      return () => {
        release()
        if (readers.has(clean)) return
        if (useEntries.getState().unreadable[clean])
          useEntries.setState(state => ({ unreadable: withoutKey(state.unreadable, clean) }))
      }
    },
    /** Let go without saving: the next opening reads the file again — Don't save on a close. */
    forget(path: string): void {
      useEntries.setState(state => ({
        entries: withoutKey(state.entries, path),
        unreadable: withoutKey(state.unreadable, path),
      }))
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
          typed = namedDocument(path, JSON.parse(entry.source))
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
    reread: (path: string): Promise<void> => reread(path),
    /** Whether the family itself is writing `path` now: a change told meanwhile is its own. */
    writing: (path: string): boolean => writes.has(normalizePath(path)),
  }
}

export type FileDocuments<T> = ReturnType<typeof createFileDocuments<T>>
