import { messageOf } from '@shared/guards'
import { keyedQueue } from '@/helpers/keyedQueue'
import { projectFs, throwIfProjectChanged } from '@/stores/project'
import { projectPathOf, writeJson, type FileSystem } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'

/** Every edit of a project's JSON file, one after the other per file, however its path is spelt. */
const queue = keyedQueue()

/**
 * `task` in the turn of the project's file `path`: an edit of it (`editJsonFile`), or a write that
 * `editJsonFile` cannot say — a scene saved whole, a file written only when what it holds asks
 * it —, which never lands under an edit of that file.
 */
export const inFileTurn = <T>(path: string, task: () => Promise<T>): Promise<T> =>
  queue(projectPathOf(path) ?? path, task)

type EditOptions<T> = {
  fs?: FileSystem
  /** Run once the file is written, still in its turn: a store set here never lands stale. */
  written?: (value: T) => void
}

/**
 * A JSON file of the project, `undefined` when there is none; one that is not JSON is refused,
 * never taken for absent: a file broken by hand is the project's to mend, not to write over.
 */
export async function readJsonFile(
  path: string,
  { fs = projectFs() }: { fs?: FileSystem } = {},
): Promise<unknown> {
  if (!(await fs.stat(path))) return undefined
  try {
    return await readDocument(fs, path)
  } catch (error) {
    // Long work's guard refusing the read: the file says nothing either way.
    throwIfProjectChanged(error)
    throw new Error(`${path} is not JSON (${messageOf(error)})`)
  }
}

/**
 * One change of a JSON file of the project: read from the disk first, so an edit lands on what a
 * move or another edit just wrote there, never on what a store held before it. `edit` is handed
 * the file's JSON (`undefined` when there is none yet) and answers what to write; a throw leaves
 * the file as it was. Answers what was written.
 */
export function editJsonFile<T>(
  path: string,
  edit: (current: unknown) => T | Promise<T>,
  { fs = projectFs(), written }: EditOptions<T> = {},
): Promise<T> {
  return inFileTurn(path, async () => {
    const next = await edit(await readJsonFile(path, { fs }))
    await writeJson(fs, path, next)
    written?.(next)
    return next
  })
}
