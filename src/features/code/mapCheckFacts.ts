import { cachedOn } from '@/engines/core/cachedOn'
import { pathsCitedBy, type MapCheckFacts } from '@/model/mapCheck'
import { materialEditorState } from '@/model/materialMtlx'
import { readPawn } from '@/model/pawn'
import { pawnCapsuleOf, type CapsuleSize } from '@/model/pawnParts'
import { projectFiles } from '@/project/untilFilesChange'
import { fileRevision } from '@/stores/project'
import { readJson, readText, type FileEntry, type FileSystem } from '@/vfs/types'

type Indexed = { files: ReadonlySet<string>; entries: ReadonlyMap<string, FileEntry> }

/** The listing by path, built once per listing: every edit of the level asks again. */
const byPath = new WeakMap<readonly FileEntry[], Indexed>()

/** What a file was read for, and the stamp of the file it was read from. */
type Held<T> = { stamp: string; value: Promise<T> }

/**
 * What `read` answers of the file `entry`, kept while the file is as it was read: its size and date
 * on the disk (a change from outside), and the editor's own writes of it (`fileRevision`).
 */
function heldOf<T>(
  held: Map<string, Held<T>>,
  entry: FileEntry,
  read: () => Promise<T>,
): Promise<T> {
  const stamp = `${entry.size}|${entry.modified}|${fileRevision(entry.path)}`
  let one = held.get(entry.path)
  if (one?.stamp !== stamp) held.set(entry.path, (one = { stamp, value: read() }))
  return one.value
}

/** What each material of a project cites, and each pawn's capsule, per project. */
const citedIn = new WeakMap<FileSystem, Map<string, Held<string[]>>>()
const capsulesIn = new WeakMap<FileSystem, Map<string, Held<CapsuleSize | undefined>>>()

async function citedBy(fs: FileSystem, path: string): Promise<string[]> {
  try {
    const state = materialEditorState(await readText(fs, path))
    return state === undefined ? [] : pathsCitedBy(state)
  } catch {
    // A material that does not read is the material editor's to say; it cites nothing here.
    return []
  }
}

/** The capsule of the pawn file `path` (`spawnedPawnFile`); none for one unread. */
async function pawnCapsule(fs: FileSystem, path: string): Promise<CapsuleSize | undefined> {
  const pawn = await readPawn(at => readJson(fs, at), path)
  return pawn ? pawnCapsuleOf(pawn) : undefined
}

/**
 * What Map Check reads off the disk: every file of the project, what each material of `worn`
 * (`wornMaterials`) cites, read from the state a move rewrites (`materialEditorState`): the paths
 * checked are the paths a move would follow; and the capsule of the pawn the scene spawns.
 */
export async function mapCheckFacts(
  fs: FileSystem,
  worn: readonly string[],
  pawn: string | undefined,
): Promise<MapCheckFacts> {
  const listing = await projectFiles(fs)
  const { files, entries } = cachedOn(byPath, listing, () => ({
    files: new Set(listing.map(one => one.path)),
    entries: new Map(listing.map(one => [one.path, one])),
  }))
  const cited = cachedOn(citedIn, fs, () => new Map<string, Held<string[]>>())
  const capsules = cachedOn(capsulesIn, fs, () => new Map<string, Held<CapsuleSize | undefined>>())
  const body = pawn ? entries.get(pawn) : undefined
  const [read, capsule] = await Promise.all([
    Promise.all(
      worn.flatMap(path => {
        const entry = entries.get(path)
        if (!entry) return []
        const paths = heldOf(cited, entry, () => citedBy(fs, path))
        return [paths.then((held): [string, string[]] => [path, held])]
      }),
    ),
    body ? heldOf(capsules, body, () => pawnCapsule(fs, body.path)) : undefined,
  ])
  return { files, materials: new Map(read), capsule }
}
