import { isGltfPath } from '@/runtime/gltfContainer'
import { modelFolderOfManifest } from '@/model/compiledModel'

/** The glTF file a model is compiled from, as its compile settings name it; null for another kind. */
export async function gltfSourceOf(manifest: string): Promise<string | null> {
  // Imported on the way: the compile's modules arrive with the first call, not with the catalogue.
  const { readModelSettings } = await import('@/features/compile/modelSettings')
  const { source } = await readModelSettings(modelFolderOfManifest(manifest))
  return source && isGltfPath(source) ? source : null
}
