import { z } from 'zod'
import { isHiddenEntry } from '@shared/domain/folder'
import { isRecord } from '@shared/guards'
import { engineFields } from '@shared/legacyNames'
import {
  basename,
  dirname,
  joinPath,
  normalizePath,
  projectPathOf,
  readJson,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'
import { JsonValue } from './level'

/**
 * A compiled model as the native compiler leaves it (`features/compile/jobs.ts`): a folder named
 * after the model, holding the engine's cache `native/` and, often, the source it came from —
 * `Models/Hero/native/full/manifest.json`. The folder IS the model, one asset like an
 * imported mesh: what it holds is the compiler's, and a scene points at its manifest.
 */

/** The compiler's cache inside a model's folder: the engine's files, which only it writes. */
export const NATIVE_FOLDER = 'native'
/**
 * A model's own compile settings beside its cache (`features/compile/modelSettings.ts`), whose
 * `source` names the file Recompile sends: a document of the editor's, its paths followed.
 */
export const MODEL_SETTINGS_FILE = '.compile.json'

/** The compiler's options, by its names (`engineFields`): a project's defaults, a model's own, a
 *  job's. */
export const CompilerOptions = engineFields(z.record(z.string(), JsonValue))

/**
 * By node name, what a file written before the compiler read `hlodInclude` and `hlodInstance` in
 * `objectSettings` had the copy of a glTF source carry in its nodes' extras: read as rules.
 */
const OldMarks = z.record(
  z.string(),
  z.object({ hlodInclude: z.boolean().optional(), hlodInstance: z.boolean().optional() }),
)
export type OldMarks = z.infer<typeof OldMarks>

/** A model's settings file (`MODEL_SETTINGS_FILE`), read under the names it holds now as every
 *  document is (`model/documentNames.ts`). */
export const ModelSettingsFile = z.object({
  /** The project path of the source the model is compiled from: what Recompile sends. */
  source: z.string().optional(),
  /** The options this model sets, each replacing the project's whole option; null leaves it out. */
  options: CompilerOptions.default({}),
  marks: OldMarks.optional(),
})

const MANIFEST = 'manifest.json'
const KEPT_ORIGINAL = /(^|\/)\.original\.[^/]+$/

/** The copy a model keeps of its source before a first edit rewrites it: no source of its own. */
export const isKeptOriginal = (path: string): boolean => KEPT_ORIGINAL.test(path)

export const keptOriginalIn = (folder: string, extension: string): string =>
  joinPath(folder, `.original${extension}`)

/** The cache the compiler writes and the template's Hero ships: read before any other. */
const FULL = 'full'

/** The source a compile of `folder` recorded in its settings, when they can be read. */
export async function compiledSourceIn(
  fs: FileSystem,
  folder: string,
): Promise<string | undefined> {
  // Its `source` alone, a path no rename touches: read as written, not by its schema
  // (`documentNames.ts` reads this module's).
  const settings = await readJson(fs, joinPath(folder, MODEL_SETTINGS_FILE)).catch(() => null)
  return isRecord(settings) && typeof settings.source === 'string' ? settings.source : undefined
}

/** Whether `path` lies in a compiled model's cache, which no listing of the user's files enters. */
export const isInCompiledCache = (path: string): boolean =>
  normalizePath(path).split('/').includes(NATIVE_FOLDER)

/** Whether `path` is a compiled model's manifest — what a model actor draws, and a scene names. */
export const isCompiledManifest = (path: string): boolean =>
  path.toLowerCase().endsWith(`/${MANIFEST}`)

/** Where the compiler leaves the manifest of the model `folder` holds: its full cache's. */
export const compiledManifestPath = (folder: string): string =>
  joinPath(folder, NATIVE_FOLDER, FULL, MANIFEST)

/** Whether `folder` holds a compiled cache (`native/`): without one, it is no model. */
export const holdsCompiledCache = async (fs: FileSystem, folder: string): Promise<boolean> =>
  (await fs.stat(joinPath(folder, NATIVE_FOLDER)))?.kind === 'folder'

/** The compiled caches of the model `folder` holds under `native/`, its full cache first. */
async function cachesIn(fs: FileSystem, folder: string): Promise<FileEntry[]> {
  if (!(await holdsCompiledCache(fs, folder))) return []
  return (await fs.list(joinPath(folder, NATIVE_FOLDER)))
    .filter(entry => entry.kind === 'folder' && !isHiddenEntry(entry.name))
    .sort(
      (one, other) =>
        Number(other.name === FULL) - Number(one.name === FULL) ||
        one.name.localeCompare(other.name),
    )
}

/** Every manifest of the model `folder` holds — one per compiled cache —, its full cache's first. */
export async function compiledManifestsIn(fs: FileSystem, folder: string): Promise<FileEntry[]> {
  const caches = await cachesIn(fs, folder)
  const manifests = await Promise.all(caches.map(cache => fs.stat(joinPath(cache.path, MANIFEST))))
  return manifests.flatMap(manifest => (manifest?.kind === 'file' ? [manifest] : []))
}

/** The manifest of the model `folder` holds — `native/<cache>/manifest.json` — or null: the first
 *  cache that has one, the others not looked at. */
export async function compiledManifestIn(
  fs: FileSystem,
  folder: string,
): Promise<FileEntry | null> {
  for (const cache of await cachesIn(fs, folder)) {
    const manifest = await fs.stat(joinPath(cache.path, MANIFEST))
    if (manifest?.kind === 'file') return manifest
  }
  return null
}

/**
 * The compiled model `path` is or lies in, outermost first, or null: what a reveal shows and the
 * browser stands beside, never inside.
 */
export async function modelHolding(fs: FileSystem, path: string): Promise<string | null> {
  const parts = normalizePath(path).split('/').filter(Boolean)
  for (let at = 1; at <= parts.length; at++) {
    const folder = parts.slice(0, at).join('/')
    if (await compiledManifestIn(fs, folder)) return folder
  }
  return null
}

/**
 * What a model is called in a scene: its folder's name, as a compile that places it names it —
 * `Models/Hero/native/full/manifest.json` is « Hero », not the cache « full ».
 */
export function modelNameOf(manifest: string): string {
  return basename(modelFolderOfManifest(manifest)) || 'Model'
}

/**
 * The model folder a compiled manifest stands for, laid exactly as the compiler lays it — a
 * folder, its cache, the manifest: `Models/Hero` of `Models/Hero/native/full/manifest.json` —, or
 * null for any other file: any file may be called manifest.json, and any folder `native`.
 */
export function compiledModelFolderOf(path: string): string | null {
  // Any string a field holds is asked, one climbing above the project too: it is no model.
  const clean = projectPathOf(path)
  if (clean === null) return null
  const parts = clean.split('/')
  const native = parts.length - 3
  const cache = parts[native + 1] ?? ''
  // A dotted cache is none the browser lists (`compiledManifestIn`): one being staged.
  if (native < 1 || parts[native] !== NATIVE_FOLDER || isHiddenEntry(cache)) return null
  if (!isCompiledManifest(clean)) return null
  return parts.slice(0, native).join('/')
}

/** The model's folder a manifest stands in: `Models/Hero` of `Models/Hero/native/full/…`. */
export function modelFolderOfManifest(manifest: string): string {
  const parts = normalizePath(manifest).split('/')
  const native = parts.lastIndexOf(NATIVE_FOLDER)
  return native > 0 ? parts.slice(0, native).join('/') : dirname(manifest)
}

/** The `level.addActor` input that places a compiled model, where it fell or at the origin. */
export function placedModel(manifest: string, position?: [number, number, number]) {
  return {
    kind: 'model',
    name: modelNameOf(manifest),
    ...(position ? { position } : {}),
    patch: { source: manifest },
  }
}
