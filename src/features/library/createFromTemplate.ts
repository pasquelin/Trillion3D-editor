import type { FolderRole } from '@shared/domain/folderRole'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'

/**
 * A document written from a template into the folder of `role` (or `folder`) at a free path named
 * `name` or after `stem`, then held as its tab will show it — what every « new from a starting
 * point » does, made once. `value` may name itself after the path it lands on; `check` refuses a
 * folder before anything is written.
 */
export async function createFromTemplate<T>(options: {
  role: FolderRole
  extension: string
  stem: string
  name?: string
  folder?: string
  value: T | ((path: string) => T)
  check?: (folder: string) => void
  create: (path: string, value: T) => Promise<unknown>
}): Promise<{ path: string; value: T }> {
  const files = projectFs()
  const folder = await writeFolderFor(options.role, options.folder)
  options.check?.(folder)
  const path = await newDocumentPath({
    name: options.name,
    stem: options.stem,
    folder,
    extension: options.extension,
    files,
  })
  const value = options.value instanceof Function ? options.value(path) : options.value
  await making(path, () => options.create(path, value))
  return { path, value }
}
