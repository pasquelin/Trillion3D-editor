import { isRecord, messageOf } from '@shared/guards'
import { actionNamed, runAction } from '@/core/actions/registry'
import { onModelCompiled } from '@/features/compile/compileStore'
import { modelsCompiledFrom } from '@/features/compile/sourceModels'
import { keyedQueue } from '@/helpers/keyedQueue'
import { keptOriginalIn, modelFolderOfManifest } from '@/model/compiledModel'
import { projectFs } from '@/stores/project'
import { extname, normalizePath } from '@/vfs/types'
import { gltfSourceOf } from './modelSource'

/**
 * A model's edits reach its SOURCE file — its materials, an image painted into it, a motion's
 * notifies —, which a recompile turns into what scenes and games load. The file as it first was
 * stays beside each compile's own files, hidden: the way back. A source may make several models (a
 * subfolder, another target): each keeps the same first file, and each is compiled again.
 */

/** What is asked of a source file, one after the other, by the file's own path. */
const turns = keyedQueue()

/**
 * `task` in the turn of the file `source`: an image saved into it, its materials saved, a notify
 * written, the file put back never read it at once, whichever model or tab asked — the second
 * write would drop the first's change.
 */
export const inSourceTurn = <T>(source: string, task: () => Promise<T>): Promise<T> =>
  turns(normalizePath(source), task)

/**
 * `task`, told the source the model `manifest` is compiled from, in that source's turn: its
 * settings read once. Refused when the model names no glTF source to write its edits into.
 */
export async function inModelSourceTurn<T>(
  manifest: string,
  task: (source: string) => Promise<T>,
): Promise<T> {
  const source = await gltfSourceOf(normalizePath(manifest))
  if (!source)
    throw new Error(
      `${modelFolderOfManifest(manifest)} has no glTF source file to write its edits into`,
    )
  return inSourceTurn(source, () => task(source))
}

/** Where a model compiled from `source` keeps it as it first was. */
const originalOf = (manifest: string, source: string): string =>
  keptOriginalIn(modelFolderOfManifest(manifest), extname(source))

/**
 * Every model compiled from `source`, `first` first when given — by its folder, which a compiled
 * cache may name by another manifest.
 */
export async function modelsOf(source: string, first?: string): Promise<string[]> {
  const found = await modelsCompiledFrom(source)
  if (first === undefined) return found
  const own = normalizePath(first)
  const folder = modelFolderOfManifest(own)
  return [own, ...found.filter(one => modelFolderOfManifest(one) !== folder)]
}

/** Nothing is written that could not be compiled: the source and its model would part ways. */
function refuseWithoutCompile(): void {
  const reason = actionNamed('compile.rebuild')?.unavailable?.()
  if (reason) throw new Error(`Nothing written: ${reason}`)
}

/** The compiles started after an edit of a source, by job id: those the scene loads again. */
const editCompiles = new Set<string>()

/**
 * Told the manifest of each model compiled again after an edit of its source, once that compile is
 * done: an actor drawing it loads it again. Not a compile that places a new actor, which loads it.
 */
export const onSourceRecompiled = (listen: (manifest: string) => void): (() => void) =>
  onModelCompiled(job => {
    if (job.manifest && editCompiles.has(job.id)) listen(job.manifest)
  })

/** The model compiled again from its source: answers the job started, for `compile.wait`. */
export async function recompile(manifest: string): Promise<unknown> {
  const rebuilt = await runAction(
    'compile.rebuild',
    { model: modelFolderOfManifest(manifest) },
    'ui',
  )
  if (!rebuilt.ok)
    throw new Error(`Source written, not recompiled (compile.rebuild asks again): ${rebuilt.error}`)
  if (isRecord(rebuilt.data) && typeof rebuilt.data.id === 'string')
    editCompiles.add(rebuilt.data.id)
  return rebuilt.data
}

/** A model compiled again, or why not: what an edit answers of each model of its source. */
export type Recompiled = { model: string; job: unknown; error: string | null }

/**
 * Each model compiled again, a refusal answered in its place rather than thrown: the source is
 * written already, and the next compile makes it good.
 */
export const recompileEach = (manifests: readonly string[]): Promise<Recompiled[]> =>
  Promise.all(
    manifests.map(model =>
      recompile(model).then(
        (job): Recompiled => ({ model, job, error: null }),
        (error: unknown): Recompiled => ({ model, job: null, error: messageOf(error) }),
      ),
    ),
  )

/**
 * Rewrites `source`, each of `models` — those compiled from it — keeping it once as it first was:
 * the first file one of them kept already, else the file now, so that each one's way back is the
 * same. Refused, nothing written, when no compile can run. An edit answering null leaves the
 * source as it is: what it changed is a file beside it (a `.gltf`'s picture).
 */
export async function editSource(
  source: string,
  models: readonly string[],
  edit: (bytes: Uint8Array) => Uint8Array | null | Promise<Uint8Array | null>,
): Promise<void> {
  if (models.length) refuseWithoutCompile()
  const fs = projectFs()
  const bytes = await fs.read(source)
  // Before anything is written: an edit that refuses leaves no trace.
  const edited = await edit(bytes)
  if (edited === null) return
  const originals = models.map(model => originalOf(model, source))
  const kept = await Promise.all(originals.map(async path => (await fs.stat(path)) !== null))
  const first = originals.find((_, at) => kept[at])
  const before = first ? await fs.read(first) : bytes
  for (const [at, path] of originals.entries()) if (!kept[at]) await fs.write(path, before)
  await fs.write(source, edited)
}

/** The copies of `source` as it first was that its models keep. */
async function keptOriginals(source: string, models: readonly string[]): Promise<string[]> {
  const fs = projectFs()
  const paths = models.map(model => originalOf(model, source))
  const kept = await Promise.all(paths.map(async path => (await fs.stat(path)) !== null))
  return paths.filter((_, at) => kept[at])
}

/** Whether the model's source was changed by an edit, so it can go back — from any of its models. */
export async function hasOriginal(manifest: string): Promise<boolean> {
  try {
    const source = await gltfSourceOf(manifest)
    return (
      source !== null && (await keptOriginals(source, await modelsOf(source, manifest))).length > 0
    )
  } catch {
    return false
  }
}

/**
 * `source` back as it first was, from the copy any of its `models` kept — one compiled after the
 * first edit kept none —, every copy let go of: none is needed now.
 */
export async function restoreOriginal(source: string, models: readonly string[]): Promise<void> {
  refuseWithoutCompile()
  const kept = await keptOriginals(source, models)
  const [first] = kept
  if (!first)
    throw new Error(`${source} has not been changed by an edit: there is nothing to go back to`)
  const fs = projectFs()
  await fs.write(source, await fs.read(first))
  await Promise.all(kept.map(path => fs.remove(path)))
}
