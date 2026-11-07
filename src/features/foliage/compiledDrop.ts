import { isCompiledManifest } from '@/model/compiledModel'
import { writeLog } from '@/stores/editor'

/**
 * A model dropped on a foliage field, taken only once compiled: foliage draws the compiled model,
 * so anything else is turned away in the log with `refused`.
 */
export const onCompiledModel =
  (refused: string, take: (manifest: string) => void) =>
  (asset: { id: string }): void => {
    if (isCompiledManifest(asset.id)) take(asset.id)
    else writeLog('warning', 'foliage', refused)
  }
