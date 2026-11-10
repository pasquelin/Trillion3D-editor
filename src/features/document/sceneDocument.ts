import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { editFrontDocument } from '@/features/viewport/frontDocument'
import { emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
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
 * open as a scene, a pawn. What one holds beside its level (a model's geometry) is its own to let
 * go (`closed`) and to carry along (`moved`).
 */
export type SceneDocument = {
  kind: 'model' | 'pawn'
  /** The level document `path` is edited as. */
  keyOf: (path: string) => string
  /** `path` opened, read once while it stays open; edited at once when its tab is in front. */
  open: (path: string) => Promise<void>
  /** `write`, the file `path` written by its own document: no change from outside (`reread`). */
  writing: <T>(path: string, write: () => Promise<T>) => Promise<T>
  /**
   * `path` read again once its file was written from outside, unless it holds edits its file
   * lacks: those stay, as a scene's do.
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
  /** The level `path` is edited as, read from its file; throws, saying why, for one it cannot. */
  read: (path: string) => Promise<Level>
  closed?: (path: string) => void
  moved?: (from: string, to: string) => void
}): SceneDocument {
  const { keyOf } = kind
  /** The readings under way, by path: a tab and an action asking at once read once. */
  const readings = new Map<string, Promise<void>>()
  /** The files written by their own document. */
  const writing = new Set<string>()

  async function read(path: string): Promise<void> {
    parkLevelDocument(keyOf(path), path, await kind.read(path))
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
    kind.closed?.(path)
  }

  return {
    kind: kind.kind,
    keyOf,
    open,
    async writing<T>(path: string, write: () => Promise<T>): Promise<T> {
      writing.add(path)
      try {
        return await write()
      } finally {
        writing.delete(path)
      }
    },
    async reread(path: string): Promise<void> {
      const key = keyOf(path)
      if (writing.has(path) || !levelDocumentState(key)) return
      if (isDocumentDirty(useLevelStore.getState(), key)) return
      close(path)
      await open(path)
    },
    move(from: string, to: string): void {
      moveLevelDocument(keyOf(from), to)
      kind.moved?.(from, to)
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
