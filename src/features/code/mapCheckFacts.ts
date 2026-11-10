import { cachedOn } from '@/engines/core/cachedOn'
import { orElse } from '@shared/promises'
import { pathsCitedBy, type MapCheckFacts } from '@/model/mapCheck'
import { materialEditorState } from '@/model/materialMtlx'
import { parsedPawn } from '@/model/pawn'
import { capsuleSizeOf, type CapsuleSize } from '@/model/pawnParts'
import { projectFiles } from '@/project/untilFilesChange'
import { fileRevision } from '@/stores/project'
import { readJson, readText, type FileEntry, type FileSystem } from '@/vfs/types'

type Indexed = { files: ReadonlySet<string>; entries: ReadonlyMap<string, FileEntry> }

/** The listing by path, built once per listing: every edit of the level asks again. */
const byPath = new WeakMap<readonly FileEntry[], Indexed>()

type Cited = { stamp: string; paths: Promise<string[]> }

/**
 * What each material of a project cites, kept while its file is as it was read: its size and date
 * on the disk (a change from outside), and the editor's own writes of it (`fileRevision`).
 */
const citedIn = new WeakMap<FileSystem, Map<string, Cited>>()

async function citedBy(fs: FileSystem, path: string): Promise<string[]> {
  try {
    const state = materialEditorState(await readText(fs, path))
    return state === undefined ? [] : pathsCitedBy(state)
  } catch {
    // A material that does not read is the material editor's to say; it cites nothing here.
    return []
  }
}

/** The capsule of the pawn file `path` (`spawnedPawnFile`); none for no pawn, or one unread. */
async function pawnCapsule(
  fs: FileSystem,
  path: string | undefined,
): Promise<CapsuleSize | undefined> {
  const pawn = path ? parsedPawn(await orElse(readJson(fs, path), null)) : null
  return pawn ? capsuleSizeOf(pawn.actors.find(actor => actor.kind === 'bodyCapsule')) : undefined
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
  const cited = cachedOn(citedIn, fs, () => new Map<string, Cited>())
  const read = await Promise.all(
    worn.flatMap(path => {
      const entry = entries.get(path)
      if (!entry) return []
      const stamp = `${entry.size}|${entry.modified}|${fileRevision(path)}`
      let held = cited.get(path)
      if (held?.stamp !== stamp) cited.set(path, (held = { stamp, paths: citedBy(fs, path) }))
      return [held.paths.then((paths): [string, string[]] => [path, paths])]
    }),
  )
  return { files, materials: new Map(read), capsule: await pawnCapsule(fs, pawn) }
}
