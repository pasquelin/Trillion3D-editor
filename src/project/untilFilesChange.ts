import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { isWatchedFileSystem, onFileChange, type FileChange } from '@/stores/project'
import { walkFiles, type FileEntry, type FileSystem } from '@/vfs/types'

/**
 * What the changes told since an answer was kept do to it: the answer they leave — itself when
 * they touch nothing of it — or null when only computing it again can tell.
 */
export type FilesPatch<T> = (
  answer: T,
  changes: readonly FileChange[],
  fs: FileSystem,
) => T | null | Promise<T | null>

type Holder = { changed(change: FileChange): void; forget(): void }

const holders = new Set<Holder>()

onFileChange(change => {
  // The browser's thumbnails are in no listing and cite nothing.
  if (!isUnder(change.path, THUMBNAILS_FOLDER)) holders.forEach(holder => holder.changed(change))
})
// A picked folder can change behind the editor's back: coming back to the page reads it again.
if (typeof window !== 'undefined')
  window.addEventListener('focus', () => holders.forEach(holder => holder.forget()))

/**
 * Past this many changes waiting, computing again is cheaper than patching: a patch reads the disk
 * for every path written.
 */
const PATCH_LIMIT = 256

/**
 * `compute` over the whole project, shared by every reader until the editor changes a file: the
 * tree, the search, each picker, Map Check and File Info would each walk it, ≈95 ms per 2 000
 * files apiece. Given `patch`, the changes are applied to the answer kept when it is next asked
 * for, rather than computed again: a compile writes hundreds of files in bursts. Only a file
 * system whose changes are told (`watchedFileSystem`) is kept: any other is computed at every
 * call. A failure is not kept.
 */
export function untilFilesChange<T>(
  compute: (fs: FileSystem) => Promise<T>,
  patch?: FilesPatch<T>,
): (fs: FileSystem) => Promise<T> {
  let held: { fs: FileSystem; answer: Promise<T> } | null = null
  let waiting: FileChange[] = []
  const hold = (fs: FileSystem, answer: Promise<T>): Promise<T> => {
    const mine = { fs, answer }
    held = mine
    answer.catch(() => {
      if (held === mine) held = null
    })
    return answer
  }
  const forget = () => {
    held = null
    waiting = []
  }
  holders.add({
    forget,
    changed(change) {
      if (!patch || waiting.length >= PATCH_LIMIT) forget()
      else if (held) waiting.push(change)
    },
  })
  return fs => {
    if (!isWatchedFileSystem(fs)) return compute(fs)
    if (held?.fs !== fs) {
      waiting = []
      return hold(fs, compute(fs))
    }
    if (!patch || !waiting.length) return held.answer
    const changes = waiting
    waiting = []
    return hold(
      fs,
      held.answer.then(async kept => (await patch(kept, changes, fs)) ?? compute(fs)),
    )
  }
}

/** `walkFiles`'s order: by path, as `localeCompare` sorts. */
function sortedIndex(files: readonly FileEntry[], path: string): number {
  let low = 0
  let high = files.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((files[middle]?.path ?? '').localeCompare(path) < 0) low = middle + 1
    else high = middle
  }
  return low
}

/** Each path `changes` wrote, read again off the disk once they were all made; null when gone. */
export async function landedWrites(
  changes: readonly FileChange[],
  fs: FileSystem,
): Promise<ReadonlyMap<string, FileEntry | null>> {
  const written = [
    ...new Set(changes.flatMap(({ path, kind }) => (kind === 'write' ? [path] : []))),
  ]
  const read = await Promise.all(written.map(path => fs.stat(path)))
  return new Map(written.map((path, at) => [path, read[at] ?? null]))
}

/**
 * The walk after `changes`, each written path read again off the disk: what a fresh walk finds,
 * for a stat per file written instead of a list per folder of the project.
 */
async function patchedWalk(
  files: readonly FileEntry[],
  changes: readonly FileChange[],
  fs: FileSystem,
): Promise<readonly FileEntry[]> {
  const landed = await landedWrites(changes, fs)
  const next = new Map(files.map(entry => [entry.path, entry]))
  for (const { path, kind } of changes) {
    if (kind === 'remove') {
      for (const at of next.keys()) if (at === path || isUnder(at, path)) next.delete(at)
    } else if (kind === 'write') {
      // Read once every change was made: a path written then removed is gone either way.
      const entry = landed.get(path)
      if (entry?.kind === 'file') next.set(path, { ...entry, path })
      else next.delete(path)
    }
    // A folder made holds no file yet.
  }
  const out = files.flatMap(entry => {
    const kept = next.get(entry.path)
    return kept ? [kept] : []
  })
  // Only a file the walk did not hold is placed: the others kept their place.
  for (const path of landed.keys()) {
    const entry = next.get(path)
    const at = sortedIndex(out, path)
    if (entry && out[at]?.path !== path) out.splice(at, 0, entry)
  }
  return out
}

/** Every file under the root, the trash and the editor's own included, as `walkFiles` reads it. */
export const projectFiles: (fs: FileSystem) => Promise<readonly FileEntry[]> = untilFilesChange(
  fs => walkFiles(fs),
  patchedWalk,
)
