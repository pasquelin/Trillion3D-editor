import { fileFamily } from '@/features/document/fileDocumentFamily'
import { HLOD_LAYER_EXTENSION, HlodLayerFile } from '@/model/hlodLayer'
import { documentStemOf } from '@/model/project'
import { ProjectChanged } from '@/stores/project'
import { projectPathOf } from '@/vfs/types'
import { hlodLayerDocuments } from './hlodLayerDocuments'

/** The project's HLOD layer files as actions reach them: which is meant, read, edited, saved. */
export const hlodLayerFamily = fileFamily({
  kind: 'hlodLayer',
  documents: hlodLayerDocuments,
  schema: HlodLayerFile,
  extension: HLOD_LAYER_EXTENSION,
  noun: 'HLOD layer',
})

/**
 * Whether `path` names a layer file as the project writes one: a clean project path to a
 * `.hlod.json`. What a scene or a layer stores is one, as the actions write it; one written
 * otherwise by hand names none.
 */
export const isLayerPath = (path: string): boolean =>
  projectPathOf(path) === path && path.toLowerCase().endsWith(HLOD_LAYER_EXTENSION)

/** A path as a list or a message names it, never throwing on one that climbs out of the project. */
export const layerNameOf = (path: string): string =>
  projectPathOf(path) === null ? path : documentStemOf(path)

/**
 * The layer file a scene, an actor or a layer names, read: refused when it is none that reads. An
 * empty path is refused too, never taken for the layer whose tab is in front.
 */
export async function checkLayerFile(path: string): Promise<string> {
  if (projectPathOf(path) === null)
    throw new Error(`An HLOD layer is named by its project path, got "${path}"`)
  return hlodLayerFamily.target(path, false)
}

/**
 * A layer as a chain walks it: its parent, let go when the layer is always loaded — the engine
 * builds nothing above one whose actors never go (`chains.rs`), so its chain ends there.
 */
export const linkOf = (layer: HlodLayerFile): { parent?: string } =>
  layer.spatiallyLoaded === false ? {} : layer

/**
 * A layer and the layers that build it again farther, read from their files, nearest first;
 * `loop` is the layer the chain comes back to, null when it ends. One that does not read refuses,
 * or with `brokenEnds`, past the first, ends the chain as a broken link does in the panels —
 * unless it is `until`, a layer the chain must not reach, met as a loop before it is read. `built`
 * reads the chain the engine builds, which ends at an always-loaded layer (`linkOf`); else every
 * parent stored is followed, as a loop must be found before it is written, whatever is loaded.
 */
export async function readChain(
  start: string,
  {
    until,
    brokenEnds = false,
    built = false,
  }: { until?: string; brokenEnds?: boolean; built?: boolean } = {},
): Promise<{ chain: string[]; loop: string | null }> {
  const chain: string[] = []
  let next: string | undefined = start
  while (next !== undefined) {
    if (until !== undefined && projectPathOf(next) === until) return { chain, loop: until }
    let read: string
    try {
      read = await checkLayerFile(next)
    } catch (error) {
      // A layer that does not read ends it; another project opening during the read is no end.
      if (brokenEnds && chain.length > 0 && !(error instanceof ProjectChanged))
        return { chain, loop: null }
      throw error
    }
    if (chain.includes(read)) return { chain, loop: read }
    chain.push(read)
    const layer = hlodLayerFamily.value(read)
    next = (built ? linkOf(layer) : layer).parent
  }
  return { chain, loop: null }
}
