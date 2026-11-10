import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { isScenePath, Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { readJson, walkFiles, type FileSystem } from '@/vfs/types'
import { editJsonFile } from './jsonFile'

/**
 * What the settlements of a project's game share as it opens (`settleGameMode`, `settlePawns`,
 * `settleParts`): the scenes walked, the manifest's game written, a stop said.
 */

/** Every file of the project `keep` keeps, the trash and the editor's dotted folders left out. */
export async function projectPathsIn(
  fs: FileSystem,
  keep: (path: string) => boolean,
): Promise<string[]> {
  const files = await walkFiles(fs, '', folder => !folder.name.startsWith('.'))
  return files.map(file => file.path).filter(keep)
}

/** Every scene of the project, the trash and the editor's dotted folders left out. */
export const scenePathsIn = (fs: FileSystem): Promise<string[]> => projectPathsIn(fs, isScenePath)

/** `project` playing `game`, its manifest written so: whatever else the file holds stays. */
export async function withGame(
  fs: FileSystem,
  manifest: string,
  project: Project,
  game: Project['game'],
): Promise<Project> {
  await editJsonFile(manifest, filed => ({ ...(isRecord(filed) ? filed : project), game }), { fs })
  return { ...project, game }
}

/**
 * Says which of a scene's own arm and body settings no part under its start took (`upgradedScene`'s
 * `dropped`), once its file is written without them: no later reading finds them to say again.
 */
export function sayScenePartsDropped(scene: string, dropped: readonly string[]): void {
  if (dropped.length === 0) return
  const fields = dropped.join(', ')
  writeLog('warning', 'project', i18n.t('project.log.scenePartsDropped', { scene, fields }))
}

/**
 * A settlement stopped, said in the log (`key`): whichever step it stopped at, the manifest says
 * how the scenes are to be read; one that cannot be read back opens as it was given.
 */
export async function settlementStopped(
  fs: FileSystem,
  manifest: string,
  project: Project,
  key: 'project.log.gameModeStuck' | 'project.log.pawnsStuck' | 'project.log.partsStuck',
  error: unknown,
): Promise<Project> {
  writeLog('warning', 'project', i18n.t(key, { name: project.name, error: messageOf(error) }))
  const filed = Project.safeParse(await orElse(readJson(fs, manifest), null))
  return filed.success ? filed.data : project
}
