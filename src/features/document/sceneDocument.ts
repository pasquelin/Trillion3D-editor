import { create } from 'zustand'
import { messageOf } from '@shared/guards'
import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { editFrontDocument } from '@/features/viewport/frontDocument'
import { emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { writeLog } from '@/stores/editor'
import {
  closeLevelDocument,
  isDocumentDirty,
  levelDocumentState,
  moveLevelDocument,
  parkLevelDocument,
  useLevelStore,
} from '@/stores/level'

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
   * it cannot read is said in the log, and its tab says so (`useFailed`).
   */
  open: (path: string) => Promise<void>
  /** Whether the last reading of `path` failed, followed: its tab says it could not be opened. */
  useFailed: (path: string) => boolean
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
  /** The readings under way, by path: a tab and an action asking at once read once. */
  const readings = new Map<string, Promise<void>>()
  /** The files written by their own document. */
  const writing = new Set<string>()
  /** The files whose last reading failed. */
  const failures = create<{ paths: ReadonlySet<string> }>(() => ({ paths: new Set() }))
  const failedNow = (path: string) => failures.getState().paths.has(path)
  function noteFailed(path: string, failed: boolean): void {
    if (failedNow(path) === failed) return
    const paths = new Set(failures.getState().paths)
    if (failed) paths.add(path)
    else paths.delete(path)
    failures.setState({ paths })
  }

  /** `path` read for `owner`, its failure noted before it is thrown. */
  async function levelOf(path: string, owner: string): Promise<Level> {
    try {
      return await kind.read(path, owner)
    } catch (error) {
      kind.closed?.(owner)
      noteFailed(path, true)
      throw error
    }
  }

  async function read(path: string): Promise<void> {
    const key = keyOf(path)
    try {
      parkLevelDocument(key, path, await levelOf(path, key))
    } catch (error) {
      writeLog('error', kind.kind, `${path}: ${messageOf(error)}`)
      throw error
    }
    noteFailed(path, false)
    editFrontDocument()
  }

  function open(path: string): Promise<void> {
    if (levelDocumentState(keyOf(path))) return Promise.resolve()
    const known = readings.get(path)
    if (known) return known
    const reading = read(path)
    readings.set(path, reading)
    // Settled, the document open answers for it — or nothing does, and the next asks read again.
    const settled = () => readings.delete(path)
    reading.then(settled, settled)
    return reading
  }

  function close(path: string): void {
    closeLevelDocument(keyOf(path))
    kind.closed?.(keyOf(path))
    noteFailed(path, false)
  }

  /** The open document `path` read again into a staging owner, then put in place of the one held. */
  async function replace(path: string): Promise<void> {
    const key = keyOf(path)
    const staging = `${key}#reread`
    let level: Level
    try {
      level = await levelOf(path, staging)
    } catch (error) {
      close(path)
      noteFailed(path, true)
      throw error
    }
    // Edited or closed while it was read: what the person did stands, the reading goes.
    if (!levelDocumentState(key) || isDocumentDirty(useLevelStore.getState(), key))
      return kind.closed?.(staging)
    parkLevelDocument(key, path, level)
    kind.closed?.(key)
    kind.moved?.(staging, key)
  }

  return {
    kind: kind.kind,
    keyOf,
    open,
    useFailed: path => failures(state => state.paths.has(path)),
    async writing<T>(path: string, write: () => Promise<T>): Promise<T> {
      writing.add(path)
      try {
        return await write()
      } finally {
        writing.delete(path)
      }
    },
    async reread(path: string): Promise<void> {
      if (writing.has(path)) return
      const key = keyOf(path)
      // Its failure already said by its opening: fixed or not, the log has it.
      if (!levelDocumentState(key))
        return failedNow(path) ? open(path).catch(() => undefined) : undefined
      if (isDocumentDirty(useLevelStore.getState(), key)) return
      await replace(path)
    },
    move(from: string, to: string): void {
      moveLevelDocument(keyOf(from), to)
      kind.moved?.(keyOf(from), keyOf(to))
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
