import { editorUrl, servedFolder } from '@/engine/loadEngine'
import { fetchBytes } from '@/runtime/assetRead'
import type { TemplateAsset } from '@/templates/hero'
import { joinPath, type FileSystem } from '@/vfs/types'

/**
 * A template's shipped folders (the Hero mascot's compiled cache) copied from the app into the
 * new project, as ADS installs its bundled character: each folder lists itself in `files.json`.
 */
export async function copyTemplateAssets(
  fs: FileSystem,
  assets: readonly TemplateAsset[],
): Promise<void> {
  for (const { from, to } of assets)
    for (const file of await servedFolder(from))
      await fs.write(joinPath(to, file), await fetchBytes(editorUrl(`${from}/${file}`)))
}
