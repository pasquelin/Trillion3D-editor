import type { ActionSource } from '@/core/actions/registry'
import { settleLeaving, type LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { i18n } from '@/i18n/i18n'
import {
  assetKindOf,
  LEGACY_PROJECT_FILE,
  PROJECT_FILE,
  safeFileName,
  type Project,
} from '@/model/project'
import { adoptOpfsProject, freshOpfsProject } from '@/project/projects'
import { folderFor } from '@/project/roleFolders'
import { storedPathCodec, strictTextOf } from '@/project/storedPaths'
import { writeLog } from '@/stores/editor'
import { aimAtProject, projectFs, useProjectStore, writableWhileOpen } from '@/stores/project'
import type { PathChange } from '@shared/domain/fileOp'
import { encoder, writeJson } from '@/vfs/types'
import { downloadBytes } from './bytes'
import { projectFromZip, writeFiles, zipFolder } from './zip'
import { planZipMerge } from './zipMerge'

/** A whole project as one `.zip`: what takes it out of the browser, and what brings one in. */

export type ExportedZip = { file: string; size: number; files: number; bytes: Uint8Array }

/** Zips the open project (the trash left out) and, if asked, downloads it. */
export async function exportProjectZip(download: boolean): Promise<ExportedZip> {
  const project = useProjectStore.getState().project
  const { bytes, count } = await zipFolder(projectFs())
  const file = `${safeFileName(project?.name ?? 'Project')}.zip`
  if (download) downloadBytes(bytes, file, 'application/zip')
  return { file, size: bytes.byteLength, files: count, bytes }
}

/**
 * Makes a new project in the browser's storage from a project zip and opens it. It always gets
 * the id of its new folder: a zip of a project this browser already holds becomes a copy beside
 * it, never a second record fighting over one id. A zip of the old layout (`Content/…`) is
 * migrated as it opens, as any project of that layout is. The open project's unsaved work is
 * settled once the zip is known to hold one (`settleLeaving`); null when the person kept it.
 */
export async function importProjectZip(
  bytes: Uint8Array,
  source: ActionSource,
  answer?: LeavingAnswer,
): Promise<Project | null> {
  const { project, files, folders } = await projectFromZip(bytes)
  if (!(await settleLeaving(source, answer))) return null
  const { id, fs } = await freshOpfsProject()
  const imported: Project = { ...project, id }
  // Written again below, under ADS's name whatever the zip called it.
  files.delete(PROJECT_FILE)
  files.delete(LEGACY_PROJECT_FILE)
  // The standard folders a zip left out (made by hand, or by a tool that drops dotted files) are
  // laid by the opening that follows (`settleRoleFolders`).
  await writeFiles(fs, files, folders)
  await writeJson(fs, PROJECT_FILE, imported)
  return adoptOpfsProject(id, imported)
}

/** What a zip laid into the open project: its files counted, its scenes, what took a number. */
type MergedZip = { added: number; scenes: string[]; renamed: PathChange[] }

/**
 * Lays a project zip into the open project, which stays open with its settings and its unsaved
 * work: each file under that project's folder of its role, nothing written over — an entry whose
 * name the project holds takes a number, and the zip's documents follow (`planZipMerge`).
 */
export async function mergeProjectZip(bytes: Uint8Array): Promise<MergedZip> {
  // Taken before the first await: a project opened meanwhile gets none of it.
  const fs = writableWhileOpen(aimAtProject(), i18n.t('content.zipProject.projectChanged'))
  const zip = await projectFromZip(bytes)
  const plan = await planZipMerge(
    fs,
    zip,
    role => folderFor(role, fs),
    useProjectStore.getState().roles,
  )
  // Each document's paths followed before it is written, once: a material or a sky reads its
  // links from where it stood in the zip.
  const files = new Map(
    [...plan.files].map(([path, { from, data }]) => {
      const codec = storedPathCodec(path) ?? storedPathCodec(from)
      const text = codec && strictTextOf(data)
      const next = codec && text !== null ? codec.followText(text, path, plan.follow, from) : null
      return [path, next === null ? data : encoder.encode(next)]
    }),
  )
  await writeFiles(fs, files, plan.folders)
  const scenes = [...files.keys()].filter(path => assetKindOf(path) === 'level')
  if (plan.renamed.length)
    writeLog('info', 'content', i18n.t('content.log.zipRenamed', { count: plan.renamed.length }), {
      detail: plan.renamed.map(({ from, to }) => `${from} → ${to}`).join('\n'),
    })
  return { added: files.size, scenes, renamed: plan.renamed }
}
