import { isAtOrUnder, isPrivatePath } from '@shared/domain/folder'
import {
  compiledManifestIn,
  compiledManifestsIn,
  compiledSourceIn,
  holdsCompiledCache,
  isInCompiledCache,
  MODEL_SETTINGS_FILE,
} from '@/model/compiledModel'
import { projectFiles, untilFilesChange } from '@/project/untilFilesChange'
import { projectFs } from '@/stores/project'
import { basename, dirname, type FileSystem, projectPathOf } from '@/vfs/types'
import { foldersSourcing, modelSourceIn } from './modelSource'

/**
 * The models of a project by the source each is compiled from, wherever a compile put them — a
 * subfolder, an explicit target: every `.compile.json` of the project's files read, those of a
 * compiled cache and of the hidden folders (the trash, the thumbnails) aside; and, without
 * settings, the folders near a source that `modelSourceIn` gives it. A move rewrites the source a
 * settings file names (`project/storedPaths.ts`), so a source moved is found where it went.
 * Without this module importing the compile's own (`jobs.ts`), which a source's edits do not need.
 */

/** A model folder's settings file, as the walk reads it: not in a compiled cache, nor a dot. */
const isModelSettings = (path: string): boolean =>
  basename(path) === MODEL_SETTINGS_FILE &&
  !isPrivatePath(dirname(path)) &&
  !isInCompiledCache(path)

/** The source a model folder's settings name, normalized; null when they name none. */
async function sourceNamedIn(fs: FileSystem, folder: string): Promise<string | null> {
  const source = await compiledSourceIn(fs, folder)
  return source === undefined ? null : projectPathOf(source)
}

/**
 * Each model folder's source, normalized — patched as files change: a settings file written or
 * removed reads its folder again, an entry removed (a move, the trash) drops the folders at or
 * under it; a folder laid or any other file written changes nothing of it.
 */
const settingsOf = untilFilesChange(
  async (fs: FileSystem): Promise<ReadonlyMap<string, string>> => {
    const files = (await projectFiles(fs)).filter(file => isModelSettings(file.path))
    const found = await Promise.all(
      files.map(async ({ path }): Promise<[string, string][]> => {
        const folder = dirname(path)
        const named = await sourceNamedIn(fs, folder)
        return named ? [[folder, named]] : []
      }),
    )
    return new Map(found.flat())
  },
  async (kept, changes, fs) => {
    const next = new Map(kept)
    const reread = new Set<string>()
    for (const { path, kind } of changes) {
      // A settings file written, or taken away alone (to the trash): its folder read again.
      if (isModelSettings(path) && kind !== 'mkdir') reread.add(dirname(path))
      if (kind === 'remove')
        for (const folder of next.keys()) if (isAtOrUnder(folder, path)) next.delete(folder)
    }
    // Read once every change was made: a settings file written then removed is gone either way.
    await Promise.all(
      [...reread].map(async folder => {
        const named = await sourceNamedIn(fs, folder)
        if (named) next.set(folder, named)
        else next.delete(folder)
      }),
    )
    return next
  },
)

/**
 * The model folders compiled from `source`, as Recompile reads a folder's source (`modelSourceIn`):
 * those whose settings name it, and, holding a cache, one its rules give it without settings — the
 * folder it lies in (the template's Hero), the one of its name beside it, the one a compile of it
 * writes.
 */
async function foldersCompiledFrom(source: string): Promise<string[]> {
  const wanted = projectPathOf(source)
  if (!wanted) return []
  const fs = projectFs()
  const named = [...(await settingsOf(fs))]
    .filter(([, recorded]) => recorded === wanted)
    .map(([folder]) => folder)
  const unnamed = await Promise.all(
    foldersSourcing(wanted).map(async folder => {
      // Hidden as the settings are (`isModelSettings`): the trash's models load in no scene.
      if (named.includes(folder) || isPrivatePath(folder)) return []
      // No cache, no model: `modelSourceIn`, whose last rule reads every project path, is not asked.
      if (!(await holdsCompiledCache(fs, folder))) return []
      return (await modelSourceIn(fs, folder)) === wanted ? [folder] : []
    }),
  )
  return [...named, ...unnamed.flat()]
}

/**
 * The manifests of the models compiled from `source`, wherever they are in the project, sorted:
 * the first cache of each folder — the full one when there is one.
 */
export async function modelsCompiledFrom(source: string): Promise<string[]> {
  const fs = projectFs()
  const manifests = await Promise.all(
    (await foldersCompiledFrom(source)).map(folder => compiledManifestIn(fs, folder)),
  )
  return manifests.flatMap(manifest => (manifest ? [manifest.path] : [])).sort()
}

/**
 * Every manifest of every cache of the models compiled from `source` (a scene may hold an actor
 * on a reduced cache, not the full one), sorted.
 */
export async function cachesCompiledFrom(source: string): Promise<string[]> {
  const fs = projectFs()
  const caches = await Promise.all(
    (await foldersCompiledFrom(source)).map(folder => compiledManifestsIn(fs, folder)),
  )
  return caches.flatMap(found => found.map(manifest => manifest.path)).sort()
}
