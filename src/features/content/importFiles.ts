import { z } from 'zod'
import { runQuietly } from '@/core/actions/registry'
import { askConfirm } from '@/features/shell/dialogStore'
import { wasKept } from '@/features/shell/Document/unsavedDocuments'
import { i18n } from '@/i18n/i18n'
import { assetKindOf, type AssetKind } from '@/model/project'
import { onDisk } from '@/project/fileOps'
import { writeLog } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { joinPath, type FileSystem } from '@/vfs/types'
import { pickDiskFiles, type IncomingFile } from './dropFiles'
import { freePath, groupLandingFolder, landingFolder, splitName } from './fileOps'
import { endImport, queueImports, startImport } from './ImportProgress/importQueue'
import { messageOf } from '@shared/guards'
import { commonTopFolder, projectRootOf, unzipFiles } from './zip'

/**
 * Files of the user's disk into the project. Each lands in the folder of its kind's role (pictures
 * where the image role lives, `Images` by default) unless a folder is named; a dropped folder
 * keeps its inside together; nothing is replaced.
 */

/** Bytes to land, by their path among what arrived. */
type Source = { path: string; read: () => Promise<Uint8Array> }
/** Its files kept beside its bytes: declined as a project, it is unpacked from them. */
type ProjectZip = { name: string; bytes: Uint8Array; files: ReadonlyMap<string, Uint8Array> }

const t = (key: string, options?: Record<string, string>) => i18n.t(key, options)
const isZip = (path: string) => !path.includes('/') && path.toLowerCase().endsWith('.zip')
const readFile = (file: File) => async () => new Uint8Array(await file.arrayBuffer())

/** A source with the row that follows it in the import progress. */
type Queued = Source & { id: string }

/** Writes one source and logs it; a failure is logged and the rest go on. */
async function land(fs: FileSystem, source: Queued, at: () => Promise<string>, out: string[]) {
  // Stopped while it waited: no name is taken for it, nothing is written.
  if (!startImport(source.id)) return
  try {
    const path = await at()
    await fs.write(path, await source.read())
    out.push(path)
    endImport(source.id, false)
    writeLog('info', 'content', t('content.log.imported', { path }))
  } catch (error) {
    endImport(source.id, true)
    writeLog(
      'error',
      'content',
      t('content.log.failed', { name: source.path, error: messageOf(error) }),
    )
  }
}

async function landAll(
  fs: FileSystem,
  arrived: readonly Source[],
  folder?: string,
): Promise<string[]> {
  const ids = queueImports(arrived.map(source => source.path))
  const sources = arrived.map((source, at) => ({ ...source, id: ids[at] ?? '' }))
  const out: string[] = []
  const groups = new Map<string, Queued[]>()
  // One lookup of a role's folder per kind, not one per file: fifty pictures land in one place.
  const landings = new Map<AssetKind, Promise<string>>()
  const landingOf = (kind: AssetKind): Promise<string> => {
    const asked = landings.get(kind) ?? landingFolder(kind)
    landings.set(kind, asked)
    return asked
  }
  for (const source of sources) {
    const [top] = source.path.split('/')
    if (!source.path.includes('/') || !top) {
      const base = folder ?? (await landingOf(assetKindOf(source.path)))
      await land(fs, source, () => freePath(onDisk(fs), joinPath(base, source.path)), out)
    } else groups.set(top, [...(groups.get(top) ?? []), source])
  }
  for (const [top, members] of groups) {
    const base = folder ?? (await groupLandingFolder(members.map(member => member.path)))
    const root = await freePath(onDisk(fs), joinPath(base, top))
    for (const member of members) {
      const path = joinPath(root, member.path.slice(top.length + 1))
      await land(fs, member, async () => path, out)
    }
  }
  return out
}

/** A zip's files as sources under one folder: its own top folder, or one named after it. */
function zipSources(name: string, files: ReadonlyMap<string, Uint8Array>): Source[] {
  const paths = [...files.keys()]
  const top = commonTopFolder(paths)
  const root = top ?? splitName(name)[0]
  return [...files].map(([path, data]) => ({
    path: top ? path : `${root}/${path}`,
    read: async () => data,
  }))
}

const Imported = z.object({ name: z.string() })

/**
 * Opens a project zip as a new project, by the action an agent calls. Says the outcome itself,
 * under the file's name; true when it opened.
 */
async function openProjectZip(name: string, read: () => Promise<Uint8Array>): Promise<boolean> {
  try {
    const result = await runQuietly('project.importZip', { bytes: await read() })
    if (!result.ok) throw new Error(result.error)
    if (wasKept(result.data)) return false
    const project = Imported.parse(result.data).name
    writeLog('info', 'content', t('content.log.projectImported', { name: project, file: name }))
    return true
  } catch (error) {
    writeLog('error', 'content', t('content.log.failed', { name, error: messageOf(error) }))
    return false
  }
}

/**
 * Imports what arrived: files, dropped folders (their paths carry the folder) and zips. A zip
 * holding a project offers to open it as a new project; any other zip is unpacked as a folder.
 */
export async function importIncoming(
  items: readonly IncomingFile[],
  folder?: string,
): Promise<string[]> {
  const sources: Source[] = []
  const projectZips: ProjectZip[] = []
  for (const { file, path } of items) {
    if (!isZip(path)) {
      sources.push({ path, read: readFile(file) })
      continue
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const files = await unzipFiles(bytes)
      if (projectRootOf([...files.keys()]) !== null) projectZips.push({ name: path, bytes, files })
      else sources.push(...zipSources(path, files))
    } catch (error) {
      writeLog('error', 'content', t('content.log.failed', { name: path, error: messageOf(error) }))
    }
  }
  const fs = useProjectStore.getState().fs
  const out: string[] = []
  if (sources.length) {
    if (fs) out.push(...(await landAll(fs, sources, folder)))
    else writeLog('warning', 'content', t('content.log.noProject'))
  }
  for (const zip of projectZips) {
    const asProject =
      !fs ||
      (await askConfirm(
        t('content.zipProject.title'),
        t('content.zipProject.message', { name: zip.name }),
        t('content.zipProject.confirm'),
      ))
    if (asProject) {
      // The editor now shows another project: the zips still waiting belong to none.
      if (await openProjectZip(zip.name, async () => zip.bytes)) break
    } else if (fs) out.push(...(await landAll(fs, zipSources(zip.name, zip.files), folder)))
  }
  return out
}

/** Imports files of the disk, by kind or into `folder`. Returns the project paths written. */
export async function importFiles(files: readonly File[], folder?: string): Promise<string[]> {
  return importIncoming(
    files.map(file => ({ file, path: file.webkitRelativePath || file.name })),
    folder,
  )
}

/** Asks for files of the disk, then imports them. */
export async function pickAndImportFiles(folder?: string): Promise<string[]> {
  const files = await pickDiskFiles()
  return files.length ? importFiles(files, folder) : []
}

/** Asks for a project zip, then opens it as a new project. */
export async function pickAndImportProjectZip(): Promise<void> {
  const [file] = await pickDiskFiles('.zip,application/zip', false)
  if (file) await openProjectZip(file.name, readFile(file))
}
