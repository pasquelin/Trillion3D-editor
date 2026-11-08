import { HLOD_LAYER_EXTENSION } from '@/model/hlodLayer'
import { projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'

/** The layer file a scene or an actor is pointed at, refused when it is none of the project's. */
export async function checkLayerFile(path: string): Promise<string> {
  const clean = normalizePath(path)
  if (!clean.toLowerCase().endsWith(HLOD_LAYER_EXTENSION))
    throw new Error(`An HLOD layer is a ${HLOD_LAYER_EXTENSION} file: ${clean}`)
  if ((await projectFs().stat(clean))?.kind !== 'file')
    throw new Error(`No HLOD layer at ${clean}: make one with hlodLayer.create`)
  return clean
}
