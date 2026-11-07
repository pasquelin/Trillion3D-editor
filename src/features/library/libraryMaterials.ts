import {
  MaterialTemplate,
  templateAsset,
  templateDomain,
} from '@/features/material/materialTemplates'
import { MATERIAL_EXTENSION, type MaterialDomain } from '@/model/materialAsset'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import type { AssetSource } from '@/runtime/build'
import { editorAssets } from '@/vfs/projectUrls'

/** Where the preview believes a starting point not written yet stands. */
const FOLDER = '.library-preview/'

const pathOf = (id: string): string => `${FOLDER}${id}${MATERIAL_EXTENSION}`

const templateAt = (path: string, table: MaterialNodeTable) => {
  if (!path.startsWith(FOLDER) || !path.endsWith(MATERIAL_EXTENSION)) return null
  const id = MaterialTemplate.safeParse(path.slice(FOLDER.length, -MATERIAL_EXTENSION.length))
  return id.success ? templateAsset(id.data, table) : null
}

/**
 * The material preview reads files: this answers it for a starting point, so a tile is shown without
 * writing anything into the project. Anything else it asks (a texture) is the project's.
 */
export function materialSource(table: MaterialNodeTable): AssetSource {
  return {
    url: editorAssets.url,
    async read(path) {
      return templateAt(path, table) ?? editorAssets.read(path)
    },
  }
}

/** The domain of a tile of the library; `null` for one that is no material worn by anything. */
export function materialDomainOf(id: string): MaterialDomain | null {
  const template = MaterialTemplate.safeParse(id)
  return template.success ? templateDomain(template.data) : null
}

/** The virtual file of a starting point, and the domain the preview shows it in. */
export type MaterialShown = { path: string; domain: MaterialDomain }

export function materialShown(id: string): MaterialShown | null {
  const domain = materialDomainOf(id)
  return domain && { path: pathOf(id), domain }
}
