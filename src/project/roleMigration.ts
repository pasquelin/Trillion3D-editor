import type { PathChange } from '@shared/domain/fileOp'
import { isUnder } from '@shared/domain/folder'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { freePathAmong } from '@/features/content/fileOps'
import { PROJECT_ROLES } from '@/model/project'
import { SEQUENCE_EXTENSION } from '@/model/sequence'
import { sequenceFromOtio } from '@/model/sequenceOtio'
import { joinPath, readJson, walkEntries, type FileSystem } from '@/vfs/types'
import { moveFiles, onDisk, type MoveOutcome } from './fileOps'
import type { RoleFolders } from '@shared/domain/folderRole'
import { resolveRoleFolders, writeRoleCache } from './folderRoles'
import { NOISE } from './layoutMigration'
import { layProjectRoles } from './roleFolders'

/**
 * What an opening settles of the role folders: every folder a project holds laid where it is
 * missing — a project made before them had a folder only for the kinds it had a file of — and the
 * Level Sequences the Sequencer filed in ADS's `Video` moved to the editor's `Sequences`.
 */

type RoleSettlement = {
  /** The role folders laid, where the project had none. */
  laid: readonly string[]
  /** The sequences that left the video folder, and the documents that followed them. */
  moved: Pick<MoveOutcome, 'done' | 'failed' | 'rewritten'>
  /** The video folder left as it was because it holds sequences among other files, else `null`. */
  kept: string | null
  /** Where every role now stands: what the opening keeps, with no second read. */
  settled: RoleFolders
}

const NOTHING_MOVED: RoleSettlement['moved'] = { done: [], failed: [], rewritten: [] }

/** A Level Sequence, read whole: ADS's own montages are `.otio` too, and are no sequence. */
async function isLevelSequence(fs: FileSystem, path: string): Promise<boolean> {
  if (!path.toLowerCase().endsWith(SEQUENCE_EXTENSION)) return false
  try {
    sequenceFromOtio(await readJson(fs, path))
    return true
  } catch {
    // Unreadable, or a timeline of another kind: what ADS's video role holds stays in it.
    return false
  }
}

/**
 * What `.otio` files are: Level Sequences, ADS's montages or both. Read one at a time, and no
 * further once both are known.
 */
async function sequencesAmong(
  fs: FileSystem,
  files: readonly { path: string }[],
): Promise<{ sequences: boolean; montages: boolean }> {
  const found = { sequences: false, montages: false }
  for (const file of files) {
    if (await isLevelSequence(fs, file.path)) found.sequences = true
    else found.montages = true
    if (found.sequences && found.montages) break
  }
  return found
}

/**
 * The Level Sequences of `video` moved to `sequences`, through the one move, so every document
 * naming them follows — only when the folder holds nothing else, so ADS's montages are never
 * parted from it. The folder and its marker stay, emptied or not: ADS lays them back at each of
 * its openings, and taken away at each of the editor's, the two would fight over the project.
 */
async function moveSequences(
  fs: FileSystem,
  video: string,
  sequences: string,
): Promise<Pick<RoleSettlement, 'moved' | 'kept'>> {
  const files = (await walkEntries(fs, video)).filter(
    entry => entry.kind === 'file' && entry.name !== ROLE_MARKER && !NOISE.has(entry.name),
  )
  // A video, a picture: ADS's video folder, told by its names with nothing read, and left be.
  if (files.some(file => !file.path.toLowerCase().endsWith(SEQUENCE_EXTENSION)))
    return { moved: NOTHING_MOVED, kept: null }
  const among = await sequencesAmong(fs, files)
  if (!among.sequences) return { moved: NOTHING_MOVED, kept: null }
  if (among.montages) return { moved: NOTHING_MOVED, kept: video }

  // A sequence of that name in `Sequences` already is never written over: `Intro 2.otio`.
  const claimed = new Set<string>()
  const changes: PathChange[] = []
  for (const file of files) {
    const target = joinPath(sequences, file.path.slice(video.length + 1))
    changes.push({ from: file.path, to: await freePathAmong(onDisk(fs), target, claimed) })
  }
  return { moved: await moveFiles(fs, changes), kept: null }
}

/**
 * Lays the role folders a project lacks and moves its sequences out of the video folder. Never
 * moves, renames nor removes a folder that holds its role's marker; the cache is written once,
 * after.
 */
export async function settleRoleFolders(fs: FileSystem): Promise<RoleSettlement> {
  const { roles: found, walked } = await resolveRoleFolders(fs)
  const roles = await layProjectRoles(fs, found)
  const laid = PROJECT_ROLES.flatMap(role =>
    found[role] === undefined && roles[role] !== undefined ? [roles[role]] : [],
  )
  const { video, sequences } = roles
  // A `Sequences` filed inside `Video` is walked with it, its sequences moved into themselves:
  // such a project is left be.
  const { moved, kept } =
    video !== undefined && sequences !== undefined && sequences !== video
      ? isUnder(sequences, video)
        ? { moved: NOTHING_MOVED, kept: video }
        : await moveSequences(fs, video, sequences)
      : { moved: NOTHING_MOVED, kept: null }
  // Rewritten only when what it says changed — a sequence moved leaves every role where it was:
  // a settled project opens with no write at all.
  if (walked || laid.length) await writeRoleCache(fs, roles)
  return { laid, moved, kept, settled: roles }
}
