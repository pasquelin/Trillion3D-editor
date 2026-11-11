import { create } from 'zustand'
import { messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { editFrontDocument } from '@/features/viewport/frontDocument'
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
  useLevelStore,
} from '@/stores/level'

/** Where a file opened as a level document stands. */
export type SceneOpening = 'open' | 'failed' | 'reading'

/**
 * A file opened in a tab of its own as a level document (`<kind>:<path>`), edited in the scene
 * editor itself — its Outliner, Details, tools and ⌘Z — whenever its tab is in front: a glTF model
 * open as a scene, a pawn. What a reading holds beside its level (a model's geometry) is held for
 * an owner — its document's key —, let go (`closed`) and carried along (`moved`) by it.
 */
export type SceneDocument = {
  kind: 'model' | 'pawn'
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
  /** `write`, the file `path` written by its own document: no change from outside (`reread`). */
  writing: <T>(path: string, write: () => Promise<T>) => Promise<T>
  /**
   * `path` read again once its file was written from outside, unless it holds edits its file
   * lacks: those stay, as a scene's do. Read before anything is let go: the document is replaced
   * in place, its view kept, or closed when its file can no longer be read. One that failed is
   * read again too: fixed, its tab shows it.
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
  keyOf: (path: string) => string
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
  const { keyOf } = kind
  /**
   * The first readings under way, by path, each with a token of its own: a tab and an action asking
   * at once read once, and a reading whose token a close or a move took away stands nowhere.
   */
  const readings = new Map<string, { token: object; reading: Promise<void> }>()
  /** The files written by their own document, while it writes them. */
  const writes = keyedRuns()
  /**
   * The rereads under way, by path (one at a time, `rereadTurns`), each told when its own document
   * writes the file meanwhile: a save made while it was read stands.
   */
  const watched = new Map<string, { wrote: boolean }>()
  const failedNow = (path: string) => failures.getState().keys.has(keyOf(path))
  /** The keys a tab shows now, by how many tabs (`ask`): a failure that comes meanwhile is seen. */
  const shown = new Map<string, number>()
  /** The failed keys a tab has seen fail, or asked for since (`ask`): not read again by a tab. */
  const answered = new Set<string>()
  function noteFailed(path: string, failed: boolean): void {
    const key = keyOf(path)
    if (failedNow(path) === failed) return
    const keys = new Set(failures.getState().keys)
    if (failed) keys.add(key)
    else keys.delete(key)
    if (failed && shown.has(key)) answered.add(key)
    else answered.delete(key)
    failures.setState({ keys })
  }

  /**
   * What a tab showing `path` asks: read while it is neither open nor refused; a refusal no tab saw
   * — an agent's open, a reread while no tab showed it — read once more, its file perhaps fixed
   * since without a word. One seen by a tab, coming back to it included, is not read again.
   */
  function ask(path: string): () => void {
    const key = keyOf(path)
    shown.set(key, (shown.get(key) ?? 0) + 1)
    if (!levelDocumentState(key) && !answered.has(key)) {
      if (failedNow(path)) answered.add(key)
      void open(path).catch(() => undefined)
    }
    return () => {
      const left = (shown.get(key) ?? 1) - 1
      if (left > 0) shown.set(key, left)
      else shown.delete(key)
    }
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

  async function read(path: string, token: object): Promise<void> {
    const current = () => readings.get(path)?.token === token
    let reading: { level: Level; owner: string }
    try {
      reading = await staged(path)
    } catch (error) {
      if (current()) {
        noteFailed(path, true)
        writeLog('error', kind.kind, `${path}: ${messageOf(error)}`)
      }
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
    const known = readings.get(path)
    if (known) return known.reading
    const token = {}
    const reading = read(path, token)
    readings.set(path, { token, reading })
    // Settled, the document open answers for it — or nothing does, and the next asks read again.
    const settled = () => {
      if (readings.get(path)?.token === token) readings.delete(path)
    }
    reading.then(settled, settled)
    return reading
  }

  /** The document `path` and what it holds let go. */
  function drop(path: string): void {
    closeLevelDocument(keyOf(path))
    kind.closed?.(keyOf(path))
  }

  function close(path: string): void {
    readings.delete(path)
    drop(path)
    noteFailed(path, false)
  }

  /**
   * The open document `path` read again, then put in place of the one held — unless the person
   * edited, saved, closed or reopened it meanwhile (its level no longer the one read over, or its
   * own write made): what they did stands. A file it can no longer read closes it, its caller saying
   * why (`holdReread`); nothing is said for a document gone meanwhile.
   */
  async function replace(path: string): Promise<void> {
    const key = keyOf(path)
    const over = levelDocumentState(key)?.level
    // A save already under way counts as one made meanwhile; one reread per path at a time
    // (`rereadTurns`), so one watch per path.
    const watch = { wrote: writes.has(path) }
    watched.set(path, watch)
    const changed = () => levelDocumentState(key)?.level !== over || watch.wrote
    let reading: { level: Level; owner: string }
    try {
      reading = await staged(path)
    } catch (error) {
      if (!changed()) {
        drop(path)
        noteFailed(path, true)
      } else if (!levelDocumentState(key)) return
      throw error
    } finally {
      watched.delete(path)
    }
    if (changed()) return kind.closed?.(reading.owner)
    stand(path, reading.level, reading.owner)
  }

  async function rereadNow(path: string): Promise<void> {
    // Its first reading under way may have read the bytes before this write: once it is done.
    await orElse(readings.get(path)?.reading, undefined)
    const key = keyOf(path)
    // Its failure already said by its opening: fixed or not, the log has it.
    if (!levelDocumentState(key)) return failedNow(path) ? orElse(open(path), undefined) : undefined
    if (isDocumentDirty(useLevelStore.getState(), key)) return
    await replace(path)
  }

  /** The rereads of each path, one after the other: the last write read last. */
  const rereadTurns = keyedQueue()
  /**
   * The reread of each path waiting its turn: writes told meanwhile join it, one reading for them
   * all, at most two in a row.
   */
  const waiting = new Map<string, Promise<void>>()

  return {
    kind: kind.kind,
    keyOf,
    open,
    ask,
    writing<T>(path: string, write: () => Promise<T>): Promise<T> {
      const watch = watched.get(path)
      if (watch) watch.wrote = true
      return writes.during(path, write)
    },
    reread(path: string): Promise<void> {
      // Its own write, told now: read later, it would come back as a change from outside.
      if (writes.has(path)) return Promise.resolve()
      const queued = waiting.get(path)
      if (queued) return queued
      const turn = rereadTurns(path, () => {
        waiting.delete(path)
        return rereadNow(path)
      })
      waiting.set(path, turn)
      return turn
    },
    move(from: string, to: string): void {
      // A reading of `from` under way stands nowhere: the tab now asks for `to`.
      readings.delete(from)
      moveLevelDocument(keyOf(from), to)
      kind.moved?.(keyOf(from), keyOf(to))
      noteFailed(from, false)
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
