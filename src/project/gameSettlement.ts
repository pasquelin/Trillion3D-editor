import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { isScenePath, Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { walkFiles, type FileSystem } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { editJsonFile } from './jsonFile'

/**
 * What the settlements of a project's game share as it opens (`settleGameMode`, `settleAvatars`,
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
 * Says which arm and body settings were lost (`fields`), once the file that held them is written
 * without them: no later reading finds them to say again. `key` says whose and why — a game mode's
 * no part of an avatar took, an avatar missing or unreadable that took none, a scene's own no part under
 * its start took (`upgradedScene`'s `dropped`) —, `whose` names it.
 */
export function sayPartsLost(
  key: 'project.log.partsDropped' | 'project.log.partsUnread' | 'project.log.scenePartsDropped',
  whose: Record<string, string>,
  fields: readonly string[],
): void {
  if (fields.length === 0) return
  writeLog('warning', 'project', i18n.t(key, { ...whose, fields: fields.join(', ') }))
}

/**
 * A settlement stopped, said in the log (`key`): whichever step it stopped at, the manifest says
 * how the scenes are to be read; one that cannot be read back opens as it was given.
 */
export async function settlementStopped(
  fs: FileSystem,
  manifest: string,
  project: Project,
  key: 'project.log.gameModeStuck' | 'project.log.avatarsStuck' | 'project.log.partsStuck',
  error: unknown,
): Promise<Project> {
  writeLog('warning', 'project', i18n.t(key, { name: project.name, error: messageOf(error) }))
  const filed = Project.safeParse(await orElse(readDocument(fs, manifest), null))
  return filed.success ? filed.data : project
}
