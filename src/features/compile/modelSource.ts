import { projectPathsWhere } from '@/features/content/fileOps'
import { kept } from '@/helpers/format'
import { compiledSourceIn } from '@/model/compiledModel'
import { isModelSource, sourceModelName } from '@/model/project'
import { roleFolderOf } from '@/project/roleFolders'
import {
  basename,
  dirname,
  joinPath,
  projectPathOf,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'

/** The folder a compile of `source` writes when it names none: `Models/<its name>`. */
export const modelFolderOf = (source: string): string =>
  joinPath(roleFolderOf('models'), sourceModelName(source))

/**
 * The folders `modelSourceIn` may give `source` (normalized) without settings naming it, each of
 * its rules the other way: the folder it lies in, the one of its name beside it, the one a compile
 * of it writes. Never the project's root, no model folder.
 */
export const foldersSourcing = (source: string): string[] =>
  [
    ...new Set([
      dirname(source),
      joinPath(dirname(source), sourceModelName(source)),
      modelFolderOf(source),
    ]),
  ].filter(folder => folder !== '')

/** A folder's entries, none for a folder that cannot be listed. */
type Lister = (folder: string) => Promise<readonly FileEntry[]>

const listOf =
  (fs: FileSystem): Lister =>
  folder =>
    fs.list(folder).catch(() => [])

/** `listOf`, each folder listed once: for a caller looking up many models, most in one folder. */
export function listedOnce(fs: FileSystem): Lister {
  const lists = new Map<string, Promise<readonly FileEntry[]>>()
  const list = listOf(fs)
  return folder => kept(lists, folder, () => list(folder))
}

/**
 * The source the model `folder` is compiled from: the one its settings name, else one inside the
 * folder (its own name first), else one beside it of its name — `Models/Robot.glb` for
 * `Models/Robot` —, else, anywhere in the project, one a compile writes into that folder: the
 * models role's folder and the source's name (`sourceModelName`), `Models/Props/Robot.glb` too.
 * Read leaf-light: the runner (`jobs.ts`) is fetched with the first compile.
 */
export async function modelSourceIn(
  fs: FileSystem,
  folder: string,
  list: Lister = listOf(fs),
): Promise<string | null> {
  // Normalized as every other answer; settings written by hand above the project name none.
  const written = await compiledSourceIn(fs, folder)
  const recorded = written === undefined ? null : projectPathOf(written)
  if (recorded && (await fs.stat(recorded))?.kind === 'file') return recorded
  const name = basename(folder)
  const sources = (entries: readonly FileEntry[]) =>
    entries.filter(entry => entry.kind === 'file' && isModelSource(entry.path))
  const inside = sources(await list(folder))
  const own = inside.find(entry => sourceModelName(entry.name) === name) ?? inside[0]
  if (own) return own.path
  const beside = sources(await list(dirname(folder))).find(
    entry => sourceModelName(entry.name) === name,
  )
  if (beside) return beside.path
  const [anywhere] = await projectPathsWhere(
    fs,
    path => isModelSource(path) && modelFolderOf(path) === folder,
  )
  return anywhere ?? null
}
