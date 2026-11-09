import { editorUrl, servedFolder } from '@/engine/loadEngine'
import { fetchBytes } from '@/runtime/assetRead'
import type { TemplateAsset } from '@/templates/hero'
import { joinPath, type FileSystem } from '@/vfs/types'

/**
 * A template's shipped folders (the Hero mascot's compiled cache) copied from the app into the
 * project, as ADS installs its bundled character: each folder lists itself in `files.json`. Its
 * `whole` file goes last. A file already there with content is kept, so a copy cut short — a
 * network fault, a closed tab, a file left empty mid-write — is completed by the next one.
 */
export async function copyTemplateAssets(
  fs: FileSystem,
  assets: readonly TemplateAsset[],
): Promise<void> {
  for (const { from, to, whole } of assets) {
    const served = await servedFolder(from)
    const ordered = [
      ...served.filter(file => file !== whole),
      ...served.filter(file => file === whole),
    ]
    for (const file of ordered) {
      const path = joinPath(to, file)
      const there = await fs.stat(path)
      if (there && there.size > 0) continue
      await fs.write(path, await fetchBytes(editorUrl(`${from}/${file}`)))
    }
  }
}

/**
 * Whether `asset`'s folder was laid whole in `fs`: its `whole` file is there.
 * One laid whole is left as it is — what was removed from it since, by a compile or by hand, stays
 * removed.
 */
export async function laidWhole(fs: FileSystem, asset: TemplateAsset): Promise<boolean> {
  // Empty, it was cut short mid-write, as `copyTemplateAssets` reads one.
  return ((await fs.stat(joinPath(asset.to, asset.whole)))?.size ?? 0) > 0
}
