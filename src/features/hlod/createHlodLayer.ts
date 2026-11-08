import { templateStem } from '@/features/library/templateWords'
import { ENGINE_CHAIN } from '@/features/compile/hlodModel'
import { withoutKey } from '@shared/collections'
import {
  HLOD_LAYER_EXTENSION,
  layerFileOf,
  hlodLayerTemplate,
  type HlodLayerFile,
  type HlodLayerTemplate,
} from '@/model/hlodLayer'
import { newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { writeJson } from '@/vfs/types'
import { hlodLayerDocuments } from './hlodLayerDocuments'

/**
 * A layer written from a starting point into the folder of the `hlod` role (`HLOD/`, laid with its
 * marker if missing) or into `folder`, then held as its tab will show it.
 */
export async function createHlodLayerFile(options: {
  template: HlodLayerTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; layer: HlodLayerFile }> {
  const folder = await writeFolderFor('hlod', options.folder)
  await projectFs().mkdir(folder)
  const path = await newDocumentPath({
    name: options.name,
    stem: templateStem('hlodLayer', options.template),
    folder,
    extension: HLOD_LAYER_EXTENSION,
  })
  const layer = hlodLayerTemplate(options.template)
  await writeJson(projectFs(), path, layer)
  hlodLayerDocuments.hold(path, layer)
  return { path, layer }
}

/**
 * The engine's own default chain, written as layer files and held: the layers its compiler makes of
 * a bare `hlod` (`expertHlod`, its `levels` 4 by default), each named as there and linked to the
 * next by its path. Its paths, nearest first; made from the far end, so each layer names one that
 * already exists.
 */
export async function createHlodChain(folder?: string): Promise<string[]> {
  const target = await writeFolderFor('hlod', folder)
  await projectFs().mkdir(target)
  const paths: string[] = []
  let parent: string | undefined
  for (const { name, ...engineLayer } of [...ENGINE_CHAIN].reverse()) {
    const path = await newDocumentPath({
      stem: typeof name === 'string' ? name : 'hlod',
      folder: target,
      extension: HLOD_LAYER_EXTENSION,
    })
    // The engine names its parent by name; a file names it by path.
    const settings = withoutKey(engineLayer, 'parent')
    const layer = layerFileOf(parent ? { ...settings, parent } : settings)
    await writeJson(projectFs(), path, layer)
    hlodLayerDocuments.hold(path, layer)
    paths.unshift(path)
    parent = path
  }
  return paths
}
