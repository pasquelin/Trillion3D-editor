import { unzip, zip, type ZipOptions, type Zippable } from 'fflate'
import { inBatches } from '@shared/collections'
import { AI_FOLDER, INDEX_FOLDER } from '@shared/domain/project'
import { namedDocument } from '@/model/documentNames'
import { LEGACY_PROJECT_FILE, PROJECT_FILE, Project } from '@/model/project'
import { decoder, dirname, extname, joinPath, projectPathOf, type FileSystem } from '@/vfs/types'
import { isAtOrUnder, isUnder } from '@shared/domain/folder'
import { isInTrash, listEntries } from './fileOps'

/** Zips of project files, both ways. fflate's async calls run in workers: the UI keeps going. */

/** Formats that are compressed already: deflating them again costs time and saves nothing. */
const STORED = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.gif',
  '.ktx2',
  '.glb',
  '.mp3',
  '.ogg',
  '.m4a',
  '.flac',
  '.zip',
  '.wasm',
])

/**
 * Files zipped by path, each one already compressed stored as it is; a path ending in `/` with no
 * bytes is a folder entry.
 */
export function zipFiles(files: ReadonlyMap<string, Uint8Array>): Promise<Uint8Array> {
  const zippable: Zippable = {}
  for (const [path, bytes] of files) {
    const options: ZipOptions = STORED.has(extname(path)) ? { level: 0 } : {}
    zippable[path] = [bytes, options]
  }
  return new Promise<Uint8Array>((resolve, reject) =>
    zip(zippable, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data))),
  )
}

const unzipAsync = (bytes: Uint8Array) =>
  new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, (error, data) => (error ? reject(error) : resolve(data))),
  )

/**
 * Zips everything the store holds, the trash and the machine's `.index/` left out, the role
 * markers kept: they are what makes the folders serve their role wherever the zip is opened. An
 * empty folder goes in as a folder entry: a project's empty `Audio` is part of its layout.
 */
export async function zipFolder(fs: FileSystem): Promise<{ bytes: Uint8Array; count: number }> {
  const files = new Map<string, Uint8Array>()
  let count = 0
  // The editor's own machinery stays home: its index, and what it handed a model.
  const entries = (await listEntries(fs, '', { recursive: true, includePrivate: true })).filter(
    entry => !isAtOrUnder(entry.path, INDEX_FOLDER) && !isAtOrUnder(entry.path, AI_FOLDER),
  )
  const parents = new Set(entries.map(entry => dirname(entry.path)))
  for (const entry of entries) {
    if (entry.kind === 'folder') {
      if (!parents.has(entry.path)) files.set(`${entry.path}/`, new Uint8Array(0))
      continue
    }
    files.set(entry.path, await fs.read(entry.path))
    count += 1
  }
  return { bytes: await zipFiles(files), count }
}

/** What the archivers of macOS and Windows add beside the files someone actually zipped. */
const isNoise = (path: string) =>
  path.startsWith('__MACOSX/') || /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(path)

/** An entry's project path; none for archiver noise, or a `../` entry that would write outside
 *  the project: dropped, never followed. */
const entryPath = (name: string): string | null => (isNoise(name) ? null : projectPathOf(name))

export type Unzipped = { files: Map<string, Uint8Array>; folders: string[] }

/** A zip's files by path, and its folder entries; archiver noise and paths climbing out left out. */
async function unzipArchive(bytes: Uint8Array): Promise<Unzipped> {
  const files = new Map<string, Uint8Array>()
  const folders: string[] = []
  for (const [path, data] of Object.entries(await unzipAsync(bytes))) {
    const clean = entryPath(path)
    if (clean && path.endsWith('/')) folders.push(clean)
    else if (clean) files.set(clean, data)
  }
  return { files, folders }
}

export const unzipFiles = async (bytes: Uint8Array) => (await unzipArchive(bytes)).files

/** A zip's file paths as `unzipFiles` keys them, nothing inflated: what tells a project's zip. */
export function zipFilePaths(bytes: Uint8Array): Promise<string[]> {
  const paths: string[] = []
  const filter = ({ name }: { name: string }) => {
    const clean = entryPath(name)
    if (clean && !name.endsWith('/')) paths.push(clean)
    return false
  }
  return new Promise((resolve, reject) =>
    unzip(bytes, { filter }, error => (error ? reject(error) : resolve(paths))),
  )
}

/** The one folder every path starts with, or null when they do not share one. */
export function commonTopFolder(paths: readonly string[]): string | null {
  const tops = new Set(paths.map(path => (path.includes('/') ? path.split('/')[0] : '')))
  const [only] = tops
  return tops.size === 1 && only ? only : null
}

/** The names a zip's manifest may have: ADS's, then the one a zip made before carries. */
const MANIFESTS = [PROJECT_FILE, LEGACY_PROJECT_FILE]

/**
 * Where a zip holds its `.project.json` (or an older zip its `project.json`): at its root (`''`),
 * in its single top folder, or nowhere.
 */
export function projectRootOf(paths: readonly string[]): string | null {
  if (MANIFESTS.some(name => paths.includes(name))) return ''
  const top = commonTopFolder(paths)
  return top !== null && MANIFESTS.some(name => paths.includes(joinPath(top, name))) ? top : null
}

/** The files under `root`, their paths made relative to it. */
function filesUnder(files: ReadonlyMap<string, Uint8Array>, root: string): Map<string, Uint8Array> {
  if (!root) return new Map(files)
  const out = new Map<string, Uint8Array>()
  for (const [path, data] of files)
    if (isUnder(path, root)) out.set(path.slice(root.length + 1), data)
  return out
}

export type ZippedProject = Unzipped & { project: Project }

/** Reads a project out of a zip: its validated manifest, files and folders, no trash. */
export async function projectFromZip(bytes: Uint8Array): Promise<ZippedProject> {
  const { files: all, folders: allFolders } = await unzipArchive(bytes)
  const root = projectRootOf([...all.keys()])
  if (root === null)
    throw new Error(
      'This zip holds no .project.json (nor an older project.json) at its root or in its one top folder: it is not a Trillion3D project. Import its files with files.import instead.',
    )
  const files = filesUnder(all, root)
  for (const path of [...files.keys()]) if (isInTrash(path)) files.delete(path)
  const manifest = files.get(PROJECT_FILE) ?? files.get(LEGACY_PROJECT_FILE)
  if (!manifest) throw new Error('The zip lost its .project.json')
  const parsed = Project.safeParse(
    namedDocument(PROJECT_FILE, JSON.parse(decoder.decode(manifest))),
  )
  if (!parsed.success)
    throw new Error(`The manifest of this zip is not valid: ${parsed.error.message}`)
  const folders = allFolders
    .filter(path => isUnder(path, root))
    .map(path => (root ? path.slice(root.length + 1) : path))
    .filter(path => !isInTrash(path))
  return { project: parsed.data, files, folders }
}

/** A zip's files at a time: one by one, a model's hundreds wait each other's disk. */
const WRITES_AT_ONCE = 6

/** Writes files and folders into a store. */
export async function writeFiles(
  fs: FileSystem,
  files: ReadonlyMap<string, Uint8Array>,
  folders: readonly string[],
): Promise<void> {
  await inBatches(folders, WRITES_AT_ONCE, folder => fs.mkdir(folder))
  await inBatches([...files], WRITES_AT_ONCE, ([path, data]) => fs.write(path, data))
}
