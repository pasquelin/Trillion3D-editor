import type { ActionSource } from '@/core/actions/registry'
import { settleLeaving, type LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { LEGACY_PROJECT_FILE, PROJECT_FILE, safeFileName, type Project } from '@/model/project'
import { adoptOpfsProject, freshOpfsProject } from '@/project/projects'
import { projectFs, useProjectStore } from '@/stores/project'
import { writeJson } from '@/vfs/types'
import { downloadBytes } from './bytes'
import { projectFromZip, writeFiles, zipFolder } from './zip'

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
