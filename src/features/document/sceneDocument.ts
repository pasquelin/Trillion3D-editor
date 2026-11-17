import { create } from 'zustand'
import { messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { editFrontDocument } from '@/features/viewport/frontDocument'
import { keyedInflight } from '@/helpers/keyedInflight'
import { keyedQueue } from '@/helpers/keyedQueue'
import { keyedRuns } from '@/helpers/keyedRuns'
import { emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { writeLog } from '@/stores/editor'
import {
  closeLevelDocument,
  documentIn,
  isDocumentDirty,
  levelDocumentState,
  moveLevelDocument,
  parkLevelDocument,
  pieceKey,
  type LevelPiece,
  revertLevelDocument,
  useLevelStore,
  writeLevelDocument,
} from '@/stores/level'

/** Where a file opened as a level document stands. */
export type SceneOpening = 'open' | 'failed' | 'reading'

/**
 * A file opened in a tab of its own as a level document (`<kind>:<path>`), edited in the scene
 * editor itself — its Outliner, Details, tools and ⌘Z — whenever its tab is in front: a glTF model
 * open as a scene, an avatar. What a reading holds beside its level (a model's geometry) is held for
 * an owner — its document's key —, let go (`closed`) and carried along (`moved`) by it.
 */
export type SceneDocument = {
  kind: LevelPiece
  /** The level document `path` is edited as. */
  keyOf: (path: string) => string
  /**
   * `path` opened, read once while it stays open; edited at once when its tab is in front. A file
   * it cannot read is said in the log, and its tab says so (`useSceneOpening`).
   */
  open: (path: string) => Promise<void>
  /**
   * What a tab showing `path` asks as it shows it, and as its state moves: a reading, at most once
   * per refusal. Gives what the tab does as it stops showing it.
   */
  ask: (path: string) => () => void
  /** Whether `path` holds edits its file lacks. */
  isDirty: (path: string) => boolean
  /** `path`'s edits given up: it shows what its file holds again, with a fresh history. */
  discard: (path: string) => void
  /** `write`, the file `path` written by its own document: no change from outside (`reread`). */
  writing: <T>(path: string, write: () => Promise<T>) => Promise<T>
  /**
   * `path`'s document put in its file by `write`, handed the level as the write begins, as its own
   * write (`writing`): marked saved as written, on the same opening (`writeLevelDocument`).
   */
  save: <T>(path: string, write: (level: Level) => Promise<T>) => Promise<T>
  /**
   * `path` read again once its file was written from outside, unless it holds edits its file
   * lacks: those stay, as a scene's do. Read before anything is let go: the document is replaced
   * in place, its view kept — its history and selection start anew, its actors being new ones —,
   * or closed when its file can no longer be read. One that failed is read again too: fixed, its
   * tab shows it. A file it cannot read is said in the log like an opening's, never thrown.
   */
  reread: (path: string) => Promise<void>
  /** The document open from `from`, its file moved to `to`: the same document, keyed anew. */
  move: (from: string, to: string) => void
  /** `path` closed, what it holds let go. */
  close: (path: string) => void
}

/** The keys of the level documents whose file's last reading failed, every kind's. */
const failures = create<{ keys: ReadonlySet<string> }>(() => ({ keys: new Set() }))

/**
 * Where the level document `key` of a file stands, followed: open, refused at its last reading,
 * or read still; null for no key. The store says whether it is open: a tab coming back to it draws
 * it at once, and its view stays up while a write from outside is read again in place (`reread`).
 */
export function useSceneOpening(key: string): SceneOpening
export function useSceneOpening(key: string | null): SceneOpening | null
export function useSceneOpening(key: string | null): SceneOpening | null {
  const held = useLevelStore(state => key !== null && documentIn(state, key) !== null)
  const failed = failures(state => key !== null && state.keys.has(key))
  return key === null ? null : held ? 'open' : failed ? 'failed' : 'reading'
}

/** A kind of file opened as a level document: how it is keyed, read, let go and carried along. */
export function sceneDocument(kind: {
  kind: SceneDocument['kind']
  /**
   * The level `path` is edited as, read from its file, what it holds beside held for `owner`;
   * throws, saying why, for a file it cannot read.
   */
  read: (path: string, owner: string) => Promise<Level>
  /** What `owner` held beside its level, let go. */
  closed?: (owner: string) => void
  /** What `from` held beside its level, held for `to`. */
  moved?: (from: string, to: string) => void
}): SceneDocument {
  const keyOf = (path: string) => pieceKey(kind.kind, path)
  /**
   * The first readings under way, by path: a tab and an action asking at once read once, and a
   * reading a close or a move released stands nowhere.
   */
  const readings = keyedInflight<void>()
  /** The files written by their own document, while it writes them. */
  const writes = keyedRuns()
  /** How many saves of each path ended, written: a count a reread compares (`savedSince`). */
  const saved = new Map<string, number>()
  const savesOf = (path: string) => saved.get(path) ?? 0
  /** Whether a save of `path`'s own ended since `count` was taken, or is under way: the file holds
   *  what the save made, which a reread must leave. */
  const savedSince = (path: string, count: number) => savesOf(path) !== count || writes.has(path)
  const isDirty = (path: string) => isDocumentDirty(useLevelStore.getState(), keyOf(path))
  const failedNow = (path: string) => failures.getState().keys.has(keyOf(path))
  /** The keys a tab shows now, counted per tab (`ask`): a failure that comes meanwhile is seen. */
  const shown = keyedRuns()
  /** The failed keys a tab has seen fail, or asked for since (`ask`): not read again by a tab. */
  const answered = new Set<string>()
  /** Notes whether `path` failed to read; whether that changed. */
  function noteFailed(path: string, failed: boolean): boolean {
    const key = keyOf(path)
    if (failedNow(path) === failed) return false
    const keys = new Set(failures.getState().keys)
    if (failed) keys.add(key)
    else keys.delete(key)
    if (failed && shown.has(key)) answered.add(key)
    else answered.delete(key)
    failures.setState({ keys })
    return true
  }
  /** A file that could not be read, said in the log — an opening's and a reread's alike. */
  const sayUnread = (path: string, error: unknown) =>
    writeLog('error', kind.kind, `${path}: ${messageOf(error)}`)

  /**
   * What a tab showing `path` asks: read while it is neither open nor refused; a refusal no tab saw
   * — an agent's open, a reread while no tab showed it — read once more, its file perhaps fixed
   * since without a word. One seen by a tab, coming back to it included, is not read again.
   */
  function ask(path: string): () => void {
    const key = keyOf(path)
    const leave = shown.hold(key)
    if (!levelDocumentState(key) && !answered.has(key)) {
      if (failedNow(path)) answered.add(key)
      void open(path).catch(() => undefined)
    }
    return leave
  }

  /** Each reading's own owner: two of one file never share what they hold. */
  let stagings = 0
  /**
   * A reading of `path`, what it holds held for an owner of its own until it stands in place
   * (`stand`); let go at once when the file cannot be read.
   */
  async function staged(path: string): Promise<{ level: Level; owner: string }> {
    const owner = `${keyOf(path)}#${++stagings}`
    try {
      return { level: await kind.read(path, owner), owner }
    } catch (error) {
      kind.closed?.(owner)
      throw error
    }
  }

  /** The reading `owner` holds put in place of document `path`'s, what that one held let go. */
  function stand(path: string, level: Level, owner: string): void {
    const key = keyOf(path)
    parkLevelDocument(key, path, level)
    kind.closed?.(key)
    kind.moved?.(owner, key)
  }

  async function read(path: string, current: () => boolean): Promise<void> {
    let reading: { level: Level; owner: string }
    try {
      reading = await staged(path)
    } catch (error) {
      // Said as it fails, once: a refusal noted already was said by the reading that noted it.
      if (current() && noteFailed(path, true)) sayUnread(path, error)
      throw error
    }
    if (!current()) {
      kind.closed?.(reading.owner)
      throw new Error(`${path} was closed or moved while it was read`)
    }
    stand(path, reading.level, reading.owner)
    noteFailed(path, false)
    editFrontDocument()
  }

  function open(path: string): Promise<void> {
    if (levelDocumentState(keyOf(path))) return Promise.resolve()
    // Settled, the document open answers for it — or nothing does, and the next asks read again.
    return readings.share(path, current => read(path, current))
  }

  /** The document `path` and what it holds let go. */
  function drop(path: string): void {
    closeLevelDocument(keyOf(path))
    kind.closed?.(keyOf(path))
  }

  /** What is known of `path` forgotten — its reading under way, its failure, its saves counted, a
   *  write told —: its document closed, or gone to another path. */
  function forget(path: string): void {
    readings.release(path)
    noteFailed(path, false)
    saved.delete(path)
    told.delete(path)
  }

  function close(path: string): void {
    drop(path)
    forget(path)
  }

  /**
   * The open document `path` read again, then put in place of the one held — unless the person
   * edited, saved, closed, moved or reopened it meanwhile (its level no longer the one read over,
   * a write of its own ended or under way): what they did stands, and what the save reads stays
   * held. A file it can no longer read closes it, said in the log; nothing is said for a document
   * gone meanwhile.
   */
  async function replace(path: string, heard: number): Promise<void> {
    const key = keyOf(path)
    const over = levelDocumentState(key)?.level
    const changed = () => levelDocumentState(key)?.level !== over || savedSince(path, heard)
    let reading: { level: Level; owner: string }
    try {
      reading = await staged(path)
    } catch (error) {
      if (!levelDocumentState(key)) return
      // Kept as the person has it: said as a warning, the tab still open and refusing nothing.
      if (changed())
        return writeLog('warning', kind.kind, `${path}: ${messageOf(error)}, kept as edited`)
      drop(path)
      noteFailed(path, true)
      return sayUnread(path, error)
    }
    if (changed()) return kind.closed?.(reading.owner)
    stand(path, reading.level, reading.owner)
  }

  /** `heard`: the saves ended when the write from outside was told. */
  async function rereadNow(path: string, heard: number): Promise<void> {
    // Its first reading under way may have read the bytes before this write: once it is done.
    await orElse(readings.get(path), undefined)
    const key = keyOf(path)
    // Its failure already said by its opening: fixed or not, the log has it.
    if (!levelDocumentState(key)) return failedNow(path) ? orElse(open(path), undefined) : undefined
    if (isDirty(path)) return
    await replace(path, heard)
  }

  /** The rereads of each path, one after the other: the last write read last. */
  const rereadTurns = keyedQueue()
  /**
   * The reread of each path waiting its turn: writes told meanwhile join it, one reading for them
   * all, at most two in a row.
   */
  const waiting = keyedInflight<void>()
  /** The saves of each path ended when its last write from outside was told. */
  const told = new Map<string, number>()

  /** `write`, counted once it ended before it lets go of the path: a reread then sees the save
   *  ended, or under way. */
  const writing = <T>(path: string, write: () => Promise<T>): Promise<T> =>
    writes.during(path, async () => {
      const done = await write()
      saved.set(path, savesOf(path) + 1)
      return done
    })

  return {
    kind: kind.kind,
    keyOf,
    open,
    ask,
    isDirty,
    discard: path => revertLevelDocument(keyOf(path)),
    writing,
    save: (path, write) => writing(path, () => writeLevelDocument(keyOf(path), write)),
    reread(path: string): Promise<void> {
      // Its own write, told now: read later, it would come back as a change from outside.
      if (writes.has(path)) return Promise.resolve()
      told.set(path, savesOf(path))
      return waiting.share(path, () =>
        rereadTurns(path, () => {
          // Its turn came: later writes start another reread. A save of its own that ended or began
          // since the write was told wrote the file after it, so the file holds that save.
          waiting.release(path)
          const heard = told.get(path) ?? savesOf(path)
          told.delete(path)
          if (savedSince(path, heard)) return Promise.resolve()
          return rereadNow(path, heard)
        }),
      )
    },
    move(from: string, to: string): void {
      moveLevelDocument(keyOf(from), to)
      kind.moved?.(keyOf(from), keyOf(to))
      // A reading of `from` under way stands nowhere: the tab now asks for `to`.
      forget(from)
    },
    close,
  }
}

/**
 * The level a file is edited as in its tab: `actors`, looked at as its preview is — no camera of
 * the view's own (the view frames them all), no sky (the scenes it goes into have their own), on
 * grey under the view's studio light (`lightAsStudio`) at a held exposure.
 */
export function studioLevel(name: string, actors: Actor[]): Level {
  const { editorCamera: _camera, ...level } = emptyLevel(name)
  const settings = {
    ...level.settings,
    sky: false,
    background: PREVIEW_BACKGROUND,
    post: { exposure: MODEL_LIGHT.exposure },
  }
  return { ...level, settings, actors }
}
