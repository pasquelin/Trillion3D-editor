import { markOf } from '@/core/history'
import { emptyLevel } from '@/model/factory'
import { parseLevel, type Level } from '@/model/level'
import { documentStemOf, SCENE_EXTENSION } from '@/model/project'
import {
  aimAtLevel,
  editLevel,
  markLevelSaved,
  openLevel,
  useLevelStore,
  writeOpenLevel,
} from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import { requireTemplate } from '@/templates/templates'
import { readJson, writeJson } from '@/vfs/types'
import { claimedPath, newDocumentPath } from './documentPaths'
import { movedHint } from './layoutMigration'
import { levelFromTemplate } from './levelTemplates'
import { writeFolderFor } from './roleFolders'
import { currentViewport } from '@/engine/viewportRegistry'

/** Scenes as files: `<the scenes role's folder>/<Name>.scene.json`, `Scenes/Main.scene.json`. */

/** Where a new scene named `name` goes: in `folder`, else in the scenes role's folder. */
const levelPathFor = async (name: string, folder?: string) =>
  claimedPath(name, await writeFolderFor('scenes', folder), SCENE_EXTENSION)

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
  const parsed = parseLevel(await readJson(fs, path))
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
  const level = useLevelStore.getState().path === path ? await readLevelFile(path) : read
  openLevel(path, level)
  return level
}

/** The scene file a save of the editor's own is writing, while it writes. */
let saving: string | null = null

/**
 * Whether the editor's own save is writing `path`: what it writes is what it holds, camera aside,
 * so the open scene is not read back over its history.
 */
export const isSavingLevel = (path: string): boolean => saving === path

/** Saves the open scene where it was read from, with the editor camera where it stands. */
export async function saveLevel(): Promise<string> {
  const { path } = useLevelStore.getState()
  if (!path) throw new Error('No scene is open')
  const camera = currentViewport()?.cameraPose()
  saving = path
  try {
    await writeOpenLevel(level =>
      writeJson(projectFs(), path, camera ? { ...level, editorCamera: camera } : level),
    )
  } finally {
    saving = null
  }
  return path
}

export async function saveLevelAs(name: string): Promise<string> {
  const { level, history } = useLevelStore.getState()
  if (!level) throw new Error('No scene is open')
  const aimed = aimAtLevel()
  const path = await levelPathFor(name)
  const copy = { ...level, name }
  await writeJson(projectFs(), path, copy)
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
  const path = await newDocumentPath({
    name: given,
    stem,
    folder: await writeFolderFor('scenes', folder),
    extension: SCENE_EXTENSION,
  })
  const name = documentStemOf(path)
  if (template) requireTemplate(template)
  // Before anything is written: Cancel calls the creation off, a template's files included.
  if (open && !(await leave())) return null
  const level = template ? await levelFromTemplate(template, name) : emptyLevel(name)
  await writeJson(projectFs(), path, level)
  if (open) {
    openLevel(path, level)
    markLevelSaved()
  }
  return path
}
