import { z } from 'zod'
import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { editFrontDocument } from '@/features/model/modelScene'
import { emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { PawnFile, pawnFileOf } from '@/model/pawn'
import {
  closeLevelDocument,
  isDocumentDirty,
  levelDocumentState,
  moveLevelDocument,
  parkLevelDocument,
  pawnDocumentKey,
  useLevelStore,
} from '@/stores/level'
import { projectFs } from '@/stores/project'
import { readJson } from '@/vfs/types'

/**
 * A pawn opened in a tab of its own: its actors the level of a document of its own
 * (`pawn:<path>`), edited in the scene editor itself — its Outliner, Details, tools and ⌘Z —
 * whenever its tab is in front, as a model open as a scene is (`features/model/modelScene.ts`).
 */

/**
 * The level a pawn is edited as: its actors, looked at as a model's tab looks at one — no camera
 * of the view's own, no sky, on grey under the view's studio light —, the scenes it is spawned in
 * having their own.
 */
export function pawnLevelOf(pawn: PawnFile): Level {
  const { editorCamera: _camera, ...level } = emptyLevel(pawn.name)
  const settings = {
    ...level.settings,
    sky: false,
    background: PREVIEW_BACKGROUND,
    post: { exposure: MODEL_LIGHT.exposure },
  }
  return { ...level, settings, actors: pawn.actors }
}

/** What the pawn `path` holds open, read as its file would be; undefined when it is not open. */
export function heldPawn(path: string): PawnFile | undefined {
  const level = levelDocumentState(pawnDocumentKey(path))?.level
  return level ? pawnFileOf(level.name, level.actors) : undefined
}

/** The readings under way, by path: a tab and an action asking at once read once. */
const readings = new Map<string, Promise<void>>()

async function read(path: string): Promise<void> {
  const parsed = PawnFile.safeParse(await readJson(projectFs(), path))
  if (!parsed.success) throw new Error(`${path} is no pawn: ${z.prettifyError(parsed.error)}`)
  parkLevelDocument(pawnDocumentKey(path), path, pawnLevelOf(parsed.data))
  editFrontDocument()
}

/**
 * The pawn `path` opened, read once while it stays open; edited at once when its tab is in front.
 * Refused, saying why, for a file that is no pawn.
 */
export function openPawnScene(path: string): Promise<void> {
  if (levelDocumentState(pawnDocumentKey(path))) return Promise.resolve()
  const known = readings.get(path)
  if (known) return known
  const reading = read(path)
  readings.set(path, reading)
  // Settled, the document open answers for it — or nothing does, and the next asks read again.
  const settled = () => readings.delete(path)
  reading.then(settled, settled)
  return reading
}

/** The pawns `pawn.save` writes: their own write is no change from outside (`rereadPawnScene`). */
const writing = new Set<string>()

/** `write`, the pawn `path` written by its own document. */
export async function writingPawn<T>(path: string, write: () => Promise<T>): Promise<T> {
  writing.add(path)
  try {
    return await write()
  } finally {
    writing.delete(path)
  }
}

/**
 * The pawn `path` read again once its file was written from outside, unless it holds edits its
 * file lacks: those stay, as a scene's do.
 */
export async function rereadPawnScene(path: string): Promise<void> {
  const key = pawnDocumentKey(path)
  if (writing.has(path) || !levelDocumentState(key)) return
  if (isDocumentDirty(useLevelStore.getState(), key)) return
  closeLevelDocument(key)
  await openPawnScene(path)
}

/** The pawn open from `from`, its file moved to `to`: the same document, keyed anew. */
export const movePawnScene = (from: string, to: string): void =>
  moveLevelDocument(pawnDocumentKey(from), to)

/** The pawn `path` closed. */
export const closePawnScene = (path: string): void => closeLevelDocument(pawnDocumentKey(path))
