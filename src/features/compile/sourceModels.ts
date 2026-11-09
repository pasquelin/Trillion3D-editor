import { isHiddenEntry } from '@shared/domain/folder'
import {
  compiledManifestIn,
  compiledSourceIn,
  isInCompiledCache,
  MODEL_SETTINGS_FILE,
} from '@/model/compiledModel'
import { projectFiles, untilFilesChange } from '@/project/untilFilesChange'
import { projectFs } from '@/stores/project'
import { basename, dirname, normalizePath, type FileSystem } from '@/vfs/types'

/**
 * The models of a project by the source each is compiled from, wherever a compile put them — a
 * subfolder, an explicit target: every `.compile.json` of the project's files read, those of a
 * compiled cache and of the hidden folders (the trash, the thumbnails) aside. A move rewrites the
 * source a settings file names (`project/storedPaths.ts`), so a source moved is found where it
 * went. Without this module importing the compile's own (`jobs.ts`), which a source's edits do not
 * need.
 */

/** A path as a settings file may write it, or null for one that climbs out of the project. */
function normalized(path: string): string | null {
  try {
    return normalizePath(path)
  } catch {
    return null
  }
}

const isHiddenPath = (path: string): boolean => path.split('/').some(isHiddenEntry)

/**
 * Each model folder's source, normalized — kept until a settings file is written or an entry
 * removed (a move, the trash): a folder laid or any other file written changes nothing of it.
 */
const settingsOf = untilFilesChange(
  async (fs: FileSystem): Promise<ReadonlyMap<string, string>> => {
    const files = (await projectFiles(fs)).filter(
      file =>
        file.name === MODEL_SETTINGS_FILE &&
        !isHiddenPath(dirname(file.path)) &&
        !isInCompiledCache(file.path),
    )
    const found = await Promise.all(
      files.map(async ({ path }): Promise<[string, string][]> => {
        const folder = dirname(path)
        const source = await compiledSourceIn(fs, folder)
        const named = source === undefined ? null : normalized(source)
        return named ? [[folder, named]] : []
      }),
    )
    return new Map(found.flat())
  },
  (kept, changes) =>
    changes.some(({ path, kind }) => kind === 'remove' || basename(path) === MODEL_SETTINGS_FILE)
      ? null
      : kept,
)

/** The manifests of the models compiled from `source`, wherever they stand in the project, sorted. */
export async function modelsCompiledFrom(
  source: string,
  fs: FileSystem = projectFs(),
): Promise<string[]> {
  const wanted = normalized(source)
  const folders = [...(await settingsOf(fs))]
    .filter(([, named]) => named === wanted)
    .map(([folder]) => folder)
  const manifests = await Promise.all(folders.map(folder => compiledManifestIn(fs, folder)))
  return manifests.flatMap(manifest => (manifest ? [manifest.path] : [])).sort()
}
