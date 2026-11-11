import { actionNamed, RefusalForPerson, refusalOf, runAction } from '@/core/actions/registry'
import { BLOCKED } from '@/features/compile/compileUi'
import { modelsCompiledFrom } from '@/features/compile/sourceModels'
import { keyedQueue } from '@/helpers/keyedQueue'
import { i18n } from '@/i18n/i18n'
import { keptOriginalIn, modelFolderOfManifest } from '@/model/compiledModel'
import { projectFs } from '@/stores/project'
import { isGltfPath } from '@/runtime/gltfContainer'
import { extname, normalizePath } from '@/vfs/types'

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

/** The glTF file a model is compiled from, as its compile settings name it; null for another kind. */
async function gltfSourceOf(manifest: string): Promise<string | null> {
  // Imported on the way: the compile's modules arrive with the first call, not with the catalogue.
  const { readModelSettings } = await import('@/features/compile/modelSettings')
  const { source } = await readModelSettings(modelFolderOfManifest(manifest))
  return source && isGltfPath(source) ? source : null
}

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
async function modelsOf(source: string, first?: string): Promise<string[]> {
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

/** The model compiled again from its source: answers the job started, for `compile.wait`. */
async function recompile(manifest: string): Promise<unknown> {
  const rebuilt = await runAction(
    'compile.rebuild',
    // The edit that asked shows its own row (`withProgress`): no second one for its compile.
    { model: modelFolderOfManifest(manifest), followed: false },
    'ui',
  )
  if (!rebuilt.ok) {
    const said = `Source written, not recompiled (compile.rebuild asks again): ${rebuilt.error}`
    throw rebuilt.toPerson ? new RefusalForPerson(said, rebuilt.toPerson) : new Error(said)
  }
  return rebuilt.data
}

/**
 * A model compiled again, or why not: what an edit answers of each model of its source — and,
 * when the refusal gave them, its lines in a person's words (`toPerson`).
 */
export type Recompiled = {
  model: string
  job: unknown
  error: string | null
  toPerson?: readonly string[]
}

/**
 * Why a model was not compiled again, in the person's words: its refusal's own lines, else the
 * page's block, else that no compile started.
 */
export async function notCompiledWhy({ toPerson }: Recompiled): Promise<readonly string[]> {
  if (toPerson) return toPerson
  // Fetched with a refusal alone: it reaches the bridge as it loads.
  const { compileBlock, pageBlockNow } = await import('@/features/compile/compileAvailability')
  const block = compileBlock(pageBlockNow())
  return [i18n.t(block ? BLOCKED[block] : 'character.material.compileNotStarted')]
}

/**
 * Each model compiled again, a refusal answered in its place rather than thrown: the source is
 * written already, and the next compile makes it good.
 */
const recompileEach = (manifests: readonly string[]): Promise<Recompiled[]> =>
  Promise.all(
    manifests.map(model =>
      recompile(model).then(
        (job): Recompiled => ({ model, job, error: null }),
        (thrown: unknown): Recompiled => {
          const { error, toPerson } = refusalOf(thrown)
          return { model, job: null, error, ...(toPerson ? { toPerson } : {}) }
        },
      ),
    ),
  )

/**
 * `source` rewritten by `write` — an edit (`editSource`), the file put back (`restoreOriginal`) —,
 * told every model compiled from it, `first` first when given; then each compiled again, this one
 * first.
 */
export async function rewriteSource(
  source: string,
  first: string | undefined,
  write: (models: readonly string[]) => Promise<void>,
): Promise<Recompiled[]> {
  const models = await modelsOf(source, first)
  await write(models)
  return recompileEach(models)
}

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
  const { kept, missing } = await keptOriginals(source, models)
  // Read only for a model that lacks its copy: the first copy is a whole model file.
  if (missing.length) {
    const [first] = kept
    const before = first ? await fs.read(first) : bytes
    for (const path of missing) await fs.write(path, before)
  }
  await fs.write(source, edited)
}

/** Where `models` keep `source` as it first was: the copies there, and where one is missing. */
async function keptOriginals(
  source: string,
  models: readonly string[],
): Promise<{ kept: string[]; missing: string[] }> {
  const fs = projectFs()
  const paths = models.map(model => originalOf(model, source))
  const there = await Promise.all(paths.map(async path => (await fs.stat(path)) !== null))
  return {
    kept: paths.filter((_, at) => there[at]),
    missing: paths.filter((_, at) => !there[at]),
  }
}

/**
 * `source` back as it first was, from the copy any of its `models` kept — one compiled after the
 * first edit kept none —, every copy let go of: none is needed now.
 */
export async function restoreOriginal(source: string, models: readonly string[]): Promise<void> {
  refuseWithoutCompile()
  const { kept } = await keptOriginals(source, models)
  const [first] = kept
  if (!first)
    throw new Error(`${source} has not been changed by an edit: there is nothing to go back to`)
  const fs = projectFs()
  await fs.write(source, await fs.read(first))
  await Promise.all(kept.map(path => fs.remove(path)))
}
