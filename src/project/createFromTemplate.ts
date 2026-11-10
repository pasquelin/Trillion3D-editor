import type { FolderRole } from '@shared/domain/folderRole'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/**
 * A document written from a template into the folder of `role` (or `folder`) at a free path named
 * `name` or after `stem` by `create` (a document family's own holds it as its tab will show it) —
 * what every « new from a starting point » does, made once. `value` may name itself after the
 * path it lands on; `check` refuses a folder before anything is written. `files` is the project
 * the path was picked in, for a `create` that writes the file itself (`writeText`); `making`
 * refuses to start once another project is open.
 */
export async function createFromTemplate<T>(options: {
  role: FolderRole
  extension: string
  stem: string
  name?: string
  folder?: string
  value: T | ((path: string) => T)
  check?: (folder: string) => void
  create: (path: string, value: T, files: FileSystem) => Promise<unknown>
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
  // Inside `making`: a value that throws gives back the name it was picked under.
  const value = await making(path, async () => {
    const made = options.value instanceof Function ? options.value(path) : options.value
    await options.create(path, made, files)
    return made
  })
  return { path, value }
}

/** `create` for a document that is its text alone: the file holds it as it is. */
export const writeText = (path: string, text: string, files: FileSystem): Promise<void> =>
  files.write(path, text)
