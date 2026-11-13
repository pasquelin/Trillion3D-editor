import type { FolderRole } from '@shared/domain/folderRole'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs, requireOpenProject } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/** What a « new from a starting point » is given. */
type FromTemplate<T> = {
  role: FolderRole
  extension: string
  stem: string
  name?: string
  folder?: string
  value: T | ((path: string) => T)
  check?: (folder: string) => void
  create: (path: string, value: T, files: FileSystem) => Promise<unknown>
}

/** A document made: where, and what it holds. */
type Made<T> = { path: string; value: T }

/**
 * A document written from a template into the folder of `role` (or `folder`) at a free path named
 * `name` or after `stem` by `create` (a document family's own holds it as its tab will show it) —
 * what every « new from a starting point » does, made once. `value` may name itself after the
 * path it lands on; `check` refuses a folder before anything is written. `files` is the project
 * the path was picked in, for a `create` that writes the file itself (`writeText`); `making`
 * refuses to start once another project is open. `leave`, given, is asked once the name is held —
 * what showing the new document ends, settled first (`levelFiles.ts`' `Leave`) —: null when it
 * called the creation off, refused when a file came to that path while its question was open.
 */
export function createFromTemplate<T>(options: FromTemplate<T>): Promise<Made<T>>
export function createFromTemplate<T>(
  options: FromTemplate<T> & { leave: (() => Promise<boolean>) | undefined },
): Promise<Made<T> | null>
export async function createFromTemplate<T>(
  options: FromTemplate<T> & { leave?: () => Promise<boolean> },
): Promise<Made<T> | null> {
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
  // Inside `making`: a value that throws, or a leave called off, gives back the name it was
  // picked under.
  const made = await making(path, async () => {
    if (options.leave) {
      const left = await options.leave()
      // Its project left during the question: nothing is made for it — refused, even on Cancel,
      // whose answer would let `making` take back a file it never wrote.
      requireOpenProject(files)
      if (!left) return null
      // A question left open outlasts the hold other tabs keep: a file they wrote there stays.
      if (await files.stat(path)) throw new Error(`${path} already exists`)
    }
    const value = options.value instanceof Function ? options.value(path) : options.value
    await options.create(path, value, files)
    return { value }
  })
  return made && { path, value: made.value }
}

/** `create` for a document that is its text alone: the file holds it as it is. */
export const writeText = (path: string, text: string, files: FileSystem): Promise<void> =>
  files.write(path, text)
