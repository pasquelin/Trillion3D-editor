import { markOf } from '@/core/history'
import { keyedRuns } from '@/helpers/keyedRuns'
import { emptyLevel } from '@/model/factory'
import { parseLevel, type Level } from '@/model/level'
import { documentStemOf, SCENE_EXTENSION } from '@/model/project'
import {
  aimAtLevel,
  editLevel,
  levelDocumentState,
  markLevelSaved,
  openLevel,
  scenePathOf,
  useLevelStore,
  writeLevelDocument,
} from '@/stores/level'
import { projectFs, requireOpenProject, useProjectStore } from '@/stores/project'
import { requireTemplate } from '@/templates/templates'
import { projectPathOf, writeJson } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { claimedPath, making, newDocumentPath } from './documentPaths'
import { inFileTurn } from './jsonFile'
import { movedHint } from './layoutMigration'
import { levelFromTemplate } from './levelTemplates'
import { writeFolderFor } from './roleFolders'
import { ownedView } from '@/engine/viewportRegistry'

/** Scenes as files: `<the scenes role's folder>/<Name>.scene.json`, `Scenes/Main.scene.json`. */

/**
 * Settles the open work once what replaces it is known to open — a scene read, a name free, a
 * project's record found, its folder reached or picked —, as ADS asks only after its picker: a
 * refusal or a closed picker leaves that work where it is. False when the person kept the work:
 * nothing is then opened.
 */
export type Leave = () => Promise<boolean>

export async function readLevelFile(path: string): Promise<Level> {
  const fs = projectFs()
  if (!(await fs.stat(path)))
    throw new Error(`No scene at ${path}.${movedHint(path, useProjectStore.getState().roles)}`)
  const parsed = parseLevel(await readDocument(fs, path))
  if (!parsed.ok) throw new Error(`${path} is not a valid scene:\n${parsed.error}`)
  return parsed.level
}

/** The scene opened; null when `leave` kept the open one. */
export async function openLevelFile(
  path: string,
  leave: Leave = () => Promise.resolve(true),
): Promise<Level | null> {
  const read = await readLevelFile(path)
  if (!(await leave())) return null
  // Reopening the open scene: its file may be what the answer has just saved.
  const level = scenePathOf(useLevelStore.getState()) === path ? await readLevelFile(path) : read
  openLevel(path, level)
  return level
}

/** The scene files the editor's own saves are writing, while they write, however spelt. */
const saving = keyedRuns()
const savingKey = (path: string): string => projectPathOf(path) ?? path

/**
 * Whether the editor's own save is writing `path`: what it writes is what it holds, camera aside,
 * so the open scene is not read back over its history.
 */
export const isSavingLevel = (path: string): boolean => saving.has(savingKey(path))

/**
 * `write`, the editor's own write of the scene file `path` — a save, a settlement's edit that the
 * open scene takes as it writes —, in the file's turn (`inFileTurn`): it never lands under an edit
 * of that file, and is never read back over the open scene's history meanwhile.
 */
export const writingScene = <T>(path: string, write: () => Promise<T>): Promise<T> =>
  saving.during(savingKey(path), () => inFileTurn(path, write))

/**
 * The scene as its file holds it: a part of a model pasted into it keeps neither the geometry nor
 * the shared material its model's document holds — ids of this visit —, and draws its box.
 */
const asSceneFile = (level: Level): Level => ({
  ...level,
  actors: level.actors.map(actor => {
    if (actor.kind !== 'mesh' || (actor.geometry === undefined && !actor.materialShare))
      return actor
    const { geometry: _geometry, materialShare: _share, ...kept } = actor
    return kept
  }),
})

/**
 * Saves the open scene where it was read from, with the editor camera where it stands. Refused
 * when another document took its place, or it moved, while it waited for the file's turn.
 */
export async function saveLevel(): Promise<string> {
  const { path, document } = useLevelStore.getState()
  if (!path) throw new Error('No scene is open')
  const opening = levelDocumentState(document)?.opening
  // In the file's turn: an edit of it — a settlement placing a player — lands before or after, and
  // the level written, its eye too, is the one held once the turn comes, that edit in it.
  await writingScene(path, () => {
    const held = levelDocumentState(document)
    if (!held || held.opening !== opening || held.path !== path)
      throw new Error(`Another document took the place of ${path} before it was saved: call again`)
    // The document's own view's eye, never a sequence's tab looking at the same scene.
    const camera = ownedView(document).viewport?.cameraPose()
    return writeLevelDocument(document, level =>
      writeJson(
        projectFs(),
        path,
        asSceneFile(camera ? { ...level, editorCamera: camera } : level),
      ),
    )
  })
  return path
}

export async function saveLevelAs(name: string): Promise<string> {
  const { level, history } = useLevelStore.getState()
  if (!level) throw new Error('No scene is open')
  const aimed = aimAtLevel()
  // The scene's own project: its copy is never saved into another opened meanwhile.
  const files = projectFs()
  const path = await claimedPath(name, await writeFolderFor('scenes'), SCENE_EXTENSION, { files })
  const copy = { ...level, name }
  await making(path, () => writeJson(files, path, asSceneFile(copy)), { keep: true })
  const now = useLevelStore.getState()
  // Another scene opened during the write: the copy is written, and that scene stays open.
  if (!aimed() || !now.level) return path
  const late = now.level
  openLevel(path, copy)
  markLevelSaved()
  // An edit made during the write is not in the file: one unsaved step over what the file holds.
  if (markOf(now.history) !== markOf(history)) editLevel('level.saveAs', () => ({ ...late, name }))
  return path
}

/**
 * Where a new scene goes and what it opens on: an empty scene in the scenes role's folder by
 * default. Unnamed, it is called `stem`, then `stem`-2… past what the folder holds.
 */
type NewLevel = { open?: boolean; template?: string; folder?: string; stem?: string }

/** The scene's path; null when `leave`, asked only of a scene that opens, kept the open one. */
export async function createLevelFile(
  given: string | undefined,
  { open = true, template, folder, stem = 'Scene' }: NewLevel,
  leave: Leave,
): Promise<string | null> {
  // An unknown template refused before any name is held.
  if (template) requireTemplate(template)
  const files = projectFs()
  const path = await newDocumentPath({
    name: given,
    stem,
    folder: await writeFolderFor('scenes', folder),
    extension: SCENE_EXTENSION,
    files,
  })
  const name = documentStemOf(path)
  // Held through the question too: called off, the name is free again.
  const level = await making(path, async () => {
    const left = !open || (await leave())
    // Its project left during the question: nothing is built nor written for it — and refused,
    // even on Cancel, whose answer would let `making` take back a file it never wrote.
    requireOpenProject(files)
    // Before anything is written: Cancel calls the creation off, a template's files included.
    if (!left) return null
    // A question left open outlasts the hold other tabs keep: a scene they wrote there stays.
    if (open && (await files.stat(path))) throw new Error(`${path} already exists`)
    const made = template ? await levelFromTemplate(template, name, files) : emptyLevel(name)
    await writeJson(files, path, made)
    return made
  })
  if (!level) return null
  if (open) {
    openLevel(path, level)
    markLevelSaved()
  }
  return path
}
