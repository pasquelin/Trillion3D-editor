import { z } from 'zod'
import { runQuietly } from '@/core/actions/registry'
import { askZipImport, type ZipInto } from '@/features/shell/dialogStore'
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
import { commonTopFolder, projectRootOf, unzipFiles, zipFilePaths } from './zip'

/**
 * Files of the user's disk into the project. Each lands in the folder of its kind's role (pictures
 * where the image role lives, `Images` by default) unless a folder is named; a dropped folder
 * keeps its inside together; nothing is replaced.
 */

/** Bytes to land, by their path among what arrived. */
type Source = { path: string; read: () => Promise<Uint8Array> }
type ProjectZip = { name: string; bytes: Uint8Array }

const t = (key: string, options?: Record<string, string | number>) => i18n.t(key, options)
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
const Merged = z.object({ added: z.number() })

/** Where the project zip `name` goes: asked while a project is open, a new project otherwise. */
const intoOf = (name: string): Promise<ZipInto | null> =>
  useProjectStore.getState().fs ? askZipImport(name) : Promise.resolve('new')

/**
 * Brings a project zip in by the action an agent calls, where the person says (`intoOf`): a new
 * project opened in place of this one, or laid into the open one. Says the outcome itself, under
 * the file's name; true when it opened as a new project — the editor shows another project then.
 */
async function bringProjectZip(name: string, read: () => Promise<Uint8Array>): Promise<boolean> {
  const into = await intoOf(name)
  if (!into) return false
  try {
    const result = await runQuietly('project.importZip', { bytes: await read(), into })
    if (!result.ok) throw new Error(result.error)
    if (wasKept(result.data)) return false
    if (into === 'open') {
      const { added } = Merged.parse(result.data)
      writeLog('info', 'content', t('content.log.zipMerged', { count: added, file: name }))
      return false
    }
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
 * holding a project asks whether it opens as a new project or goes into the open one (`intoOf`);
 * any other zip is unpacked as a folder.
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
      // Inflated here only when its files land: a project's is read again by its import.
      if (projectRootOf(await zipFilePaths(bytes)) !== null) projectZips.push({ name: path, bytes })
      else sources.push(...zipSources(path, await unzipFiles(bytes)))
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
    // The editor now shows another project: the zips still waiting belong to none.
    if (await bringProjectZip(zip.name, async () => zip.bytes)) break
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

/** Asks for a project zip, then where it goes, and brings it in. */
export async function pickAndImportProjectZip(): Promise<void> {
  const [file] = await pickDiskFiles('.zip,application/zip', false)
  if (file) await bringProjectZip(file.name, readFile(file))
}
