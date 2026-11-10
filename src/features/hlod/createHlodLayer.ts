import { createFromTemplate } from '@/features/library/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
import { ENGINE_CHAIN } from '@/features/compile/hlodModel'
import { withoutKey } from '@shared/collections'
import { messageOf } from '@shared/guards'
import {
  HLOD_LAYER_EXTENSION,
  layerFileOf,
  hlodLayerTemplate,
  type HlodLayerFile,
  type HlodLayerTemplate,
} from '@/model/hlodLayer'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { fileRevision, holdsOpenProject, projectFs, throwIfProjectChanged } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { hlodLayerDocuments } from './hlodLayerDocuments'

/**
 * `layer` written to a free path of `folder` named after `stem` (or `name`), then held; refused
 * once `files`, the project's it was asked in, are no longer the open project's: a chain made in
 * one project never ends in another.
 */
async function writeLayer(
  files: FileSystem,
  folder: string,
  naming: { name?: string; stem: string },
  layer: HlodLayerFile,
): Promise<string> {
  const path = await newDocumentPath({
    ...naming,
    folder,
    extension: HLOD_LAYER_EXTENSION,
    files,
  })
  await making(path, () => hlodLayerDocuments.create(path, layer))
  return path
}

/**
 * A layer written from a starting point into the folder of the `hlod` role or into `folder`, then
 * held as its tab will show it.
 */
export async function createHlodLayerFile(options: {
  template: HlodLayerTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; layer: HlodLayerFile }> {
  const { path, value } = await createFromTemplate({
    role: 'hlod',
    extension: HLOD_LAYER_EXTENSION,
    stem: templateStem('hlodLayer', options.template),
    name: options.name,
    folder: options.folder,
    value: hlodLayerTemplate(options.template),
    create: hlodLayerDocuments.create,
  })
  return { path, layer: value }
}

/**
 * The engine's own default chain, written as layer files and held: the layers its compiler makes of
 * a bare `hlod` (`expertHlod`, its `levels` 4 by default), each named as there and linked to the
 * next by its path. Its paths, nearest first; made from the far end, so each layer names one that
 * already exists.
 */
export async function createHlodChain(folder?: string): Promise<string[]> {
  const files = projectFs()
  const target = await writeFolderFor('hlod', folder)
  // Each layer written, nearest first, with its file's revision once written.
  const made: { path: string; revision: number }[] = []
  let parent: string | undefined
  try {
    for (const { name, ...engineLayer } of [...ENGINE_CHAIN].reverse()) {
      // The engine names its parent by name; a file names it by path.
      const settings = withoutKey(engineLayer, 'parent')
      const layer = layerFileOf(parent ? { ...settings, parent } : settings)
      const stem = typeof name === 'string' ? name : 'hlod'
      const path = await writeLayer(files, target, { stem }, layer)
      made.unshift({ path, revision: fileRevision(path) })
      parent = path
    }
  } catch (error) {
    // Half a chain is no engine chain: left, it would never be taken again, and each call after
    // would leave another half. Removed from the files it was written in. What is held here, and
    // each file's revision, tell of it only while they are the open project's: another one holds,
    // and its tabs write, its own files at the same paths.
    const left: string[] = []
    for (const { path, revision } of made) {
      if (holdsOpenProject(files)) {
        const held = hlodLayerDocuments.entryOf(path)
        // One changed meanwhile — in a tab here, saved from another, written by an agent — is
        // someone's: kept, and said.
        if (fileRevision(path) !== revision || (held && hlodLayerDocuments.isDirty(held))) {
          left.push(path)
          continue
        }
        hlodLayerDocuments.forget(path)
      }
      try {
        await files.remove(path)
      } catch {
        left.push(path)
      }
    }
    // Another project open: what is left of the chain is the last one's, not said in this one.
    throwIfProjectChanged(error)
    // One that could not be taken back is said, never left unseen.
    if (left.length)
      throw new Error(`${messageOf(error)}; left from the chain, to remove: ${left.join(', ')}`)
    throw error
  }
  return made.map(layer => layer.path)
}
