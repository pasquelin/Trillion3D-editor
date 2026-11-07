import { actionNamed, runAction } from '@/core/actions/registry'
import { keyedQueue } from '@/helpers/keyedQueue'
import { keptOriginalIn, modelFolderOfManifest } from '@/model/compiledModel'
import { projectFs } from '@/stores/project'
import { extname } from '@/vfs/types'
import { gltfSourceOf } from './modelSource'

/**
 * A model's edits reach its SOURCE file, which a recompile turns into what scenes and games load.
 * The file as it first was stays beside the compile's own files, hidden: the way back.
 */

/** What is asked of a model's source, one after the other. */
export const inTurn = keyedQueue()

/** The source a model's edits can be written to, read from its compile settings. */
async function editableSource(manifest: string): Promise<{ source: string; original: string }> {
  const source = await gltfSourceOf(manifest)
  const folder = modelFolderOfManifest(manifest)
  if (!source) throw new Error(`${folder} has no glTF source file to write its edits into`)
  return { source, original: keptOriginalIn(folder, extname(source)) }
}

/** Nothing is written that could not be compiled: the source and its model would part ways. */
function refuseWithoutCompile(): void {
  const reason = actionNamed('compile.rebuild')?.unavailable?.()
  if (reason) throw new Error(`Nothing written: ${reason}`)
}

/** The model compiled again from its source: answers the job started, for `compile.wait`. */
export async function recompile(manifest: string): Promise<unknown> {
  const rebuilt = await runAction(
    'compile.rebuild',
    { model: modelFolderOfManifest(manifest) },
    'ui',
  )
  if (!rebuilt.ok)
    throw new Error(`Source written, not recompiled (compile.rebuild asks again): ${rebuilt.error}`)
  return rebuilt.data
}

/** Rewrites the model's source, keeping it once as it was. Answers its path. */
export async function editSource(
  manifest: string,
  edit: (bytes: Uint8Array) => Uint8Array,
): Promise<string> {
  refuseWithoutCompile()
  const { source, original } = await editableSource(manifest)
  const fs = projectFs()
  const bytes = await fs.read(source)
  // Before anything is written: an edit that refuses leaves no trace.
  const edited = edit(bytes)
  if (!(await fs.stat(original))) await fs.write(original, bytes)
  await fs.write(source, edited)
  return source
}

/** Whether the model's source was changed by its tab, so it can go back. */
export async function hasOriginal(manifest: string): Promise<boolean> {
  try {
    const { original } = await editableSource(manifest)
    return (await projectFs().stat(original)) !== null
  } catch {
    return false
  }
}

/** The source back as it first was, the copy let go of. */
export async function restoreOriginal(manifest: string): Promise<{ source: string }> {
  refuseWithoutCompile()
  const { source, original } = await editableSource(manifest)
  const fs = projectFs()
  if (!(await fs.stat(original)))
    throw new Error(`${source} has not been changed by an edit: there is nothing to go back to`)
  await fs.write(source, await fs.read(original))
  await fs.remove(original)
  return { source }
}
