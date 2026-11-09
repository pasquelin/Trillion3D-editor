import { loadMaterialNodes } from '@/engine/materialNodes'
import type { MaterialDesc } from '@/model/level'
import { MATERIAL_EXTENSION, newMaterial, type MaterialAsset } from '@/model/materialAsset'
import { templateStem } from '@/features/library/templateWords'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { materialDocuments } from './materialDocuments'
import { templateAsset, type MaterialTemplate } from './materialTemplates'

/** A material asset written where `name` and `folder` say, held as its document. */
async function writeMaterial(
  asset: MaterialAsset,
  base: string,
  name: string | undefined,
  folder: string | undefined,
): Promise<string> {
  const files = projectFs()
  const path = await newDocumentPath({
    name,
    stem: base,
    folder: await writeFolderFor('materials', folder),
    extension: MATERIAL_EXTENSION,
    files,
  })
  await making(path, () => materialDocuments.create(path, asset))
  return path
}

/**
 * A material file made from a starting point, in the folder of the materials role (Materials by
 * default, found by its role marker, laid down if missing) or of `folder`.
 */
export async function createMaterialFile(options: {
  template: MaterialTemplate
  name?: string
  folder?: string
  parent?: string
}): Promise<{ path: string; asset: MaterialAsset }> {
  const parent = options.parent ? normalizePath(options.parent) : ''
  const template = parent ? 'instance' : options.template
  const asset = templateAsset(template, await loadMaterialNodes(), parent)
  const base = parent
    ? `${
        parent
          .split('/')
          .at(-1)
          ?.replace(/\.mtlx$/i, '') ?? 'Material'
      }_Inst`
    : templateStem('material', template)
  const path = await writeMaterial(asset, base, options.name, options.folder)
  return { path, asset }
}

/**
 * An actor's own material made a file of its own, from the mesh's properties: the same values,
 * translucent when it was seen through. A plane stays drawn from both sides by its shape, not by
 * the file, so the file does not turn every other wearer two sided.
 */
export async function extractMaterialFile(
  desc: MaterialDesc,
  options: { name: string; folder?: string },
): Promise<string> {
  const material = newMaterial(desc)
  const seenThrough = (desc.opacity ?? 1) < 1 && desc.kind !== 'shadow'
  const asset: MaterialAsset = {
    ...material,
    properties: {
      ...material.properties,
      blendMode: seenThrough ? 'translucent' : 'opaque',
    },
  }
  return writeMaterial(asset, options.name, undefined, options.folder)
}
