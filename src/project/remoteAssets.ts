import { z } from 'zod'
import { isAtOrUnder } from '@shared/domain/folder'
import { REMOTE_ASSETS_FILE } from '@shared/domain/project'
import { isInTrash } from '@/features/content/fileOps'
import { keyedQueue } from '@/helpers/keyedQueue'
import { unlessRefused } from '@/stores/project'
import { writeJson, type FileSystem } from '@/vfs/types'
import { readJsonFile } from './jsonFile'
import { rewriteJsonStrings, type Follow } from './storedPaths'

/**
 * Which files of the project hold which of the cloud's assets — what AI Desktop Studio's catalogue
 * keeps on a row (`remoteAssetId`), the editor having no catalogue: one small JSON under `.index/`,
 * the asset's id to the file's path. It is what stops a second download duplicating silently, and
 * what makes a tile say the project has it. Losing it loses that memory and nothing else.
 */
const RemoteAssetIndex = z.record(z.string(), z.string())
type RemoteAssetIndex = z.infer<typeof RemoteAssetIndex>

/**
 * What the index says; a file nobody can read says nothing, since the machine can start over. A
 * guard's refusal (`ProjectChanged`) is no empty index: written back, it would wipe the real one.
 */
async function readIndex(fs: FileSystem): Promise<RemoteAssetIndex> {
  const read = async () =>
    RemoteAssetIndex.parse((await readJsonFile(REMOTE_ASSETS_FILE, { fs })) ?? {})
  return await read().catch(unlessRefused<RemoteAssetIndex>({}))
}

/** One change at a time: a download and a move answering together would drop one another's. */
const turns = keyedQueue()

/**
 * One change of the index, in its turn, written when `edit` says it changed. A broken index or a
 * store refusing the write throws nothing: the file is there, and what failed is only the memory of
 * it, which must not fail the generation, the download or the move that touched it. A broken index
 * is written over, unlike a document: it is the machine's, and nobody's work is in it. Long work's
 * guard refusing it (`ProjectChanged`) is told: its file landed with no line, and its caller must
 * not say it is known.
 */
async function editIndex(
  fs: FileSystem,
  edit: (index: RemoteAssetIndex) => { value: unknown; changed: boolean },
): Promise<void> {
  // Any other failure is swallowed, as said above: the next download brings the file again.
  await turns(REMOTE_ASSETS_FILE, async () => {
    const { value, changed } = edit(await readIndex(fs))
    if (changed) await writeJson(fs, REMOTE_ASSETS_FILE, value)
  }).catch(unlessRefused(undefined))
}

/** Lines no write of the index took yet, by the files they go to, and the write that takes them. */
const waiting = new Map<FileSystem, { lines: Record<string, string>; written: Promise<void> }>()

/**
 * Each landed file, remembered under its asset. The lines waiting for the index's turn go in one
 * write when it comes: the whole index is read and written once for them, and the panels re-list
 * the project once. Refused only as `editIndex` says.
 */
export function rememberRemoteAssets(
  fs: FileSystem,
  landed: readonly { assetId: string; path: string }[],
): Promise<void> {
  if (landed.length === 0) return Promise.resolve()
  const lines = Object.fromEntries(landed.map(({ assetId, path }) => [assetId, path]))
  const pending = waiting.get(fs)
  if (pending) {
    Object.assign(pending.lines, lines)
    return pending.written
  }
  const batch = { lines, written: Promise.resolve() }
  waiting.set(fs, batch)
  const leave = () => {
    if (waiting.get(fs) === batch) waiting.delete(fs)
  }
  batch.written = editIndex(fs, index => {
    // Taken from here on: a line remembered now waits for the next write.
    leave()
    return { value: { ...index, ...batch.lines }, changed: true }
  }).finally(leave)
  return batch.written
}

/** What an earlier read found held, and the paths removed since: what a reader keeps between two. */
type HeldBefore = { held: ReadonlyMap<string, string>; removed: readonly string[] }

/**
 * Those of `assetIds` the project holds, by where: a file gone or thrown away holds nothing, so it
 * can be brought in again, and nothing has to tell the index it went. Given `before`, a file held
 * where the index still places it, and no removal reached since, is not asked of the store again.
 */
export async function heldRemoteAssets(
  fs: FileSystem,
  assetIds: readonly string[],
  before?: HeldBefore,
): Promise<ReadonlyMap<string, string>> {
  const index = await readIndex(fs)
  const named = assetIds.flatMap(id => {
    const path = index[id]
    return path === undefined || isInTrash(path) ? [] : [{ id, path }]
  })
  const stillHeld = ({ id, path }: { id: string; path: string }) =>
    before?.held.get(id) === path && !before.removed.some(gone => isAtOrUnder(path, gone))
  const found = await Promise.all(
    named.map(async one => (stillHeld(one) || (await fs.stat(one.path)) ? one : null)),
  )
  return new Map(found.flatMap(one => (one ? [[one.id, one.path]] : [])))
}

/**
 * The index follows a move, as every document that stores a path does: `followStoredPaths`, whose
 * walk leaves `.index/` out, hands it the `follow` it read the move with.
 */
export async function followRemoteAssets(fs: FileSystem, follow: Follow): Promise<void> {
  await editIndex(fs, index => rewriteJsonStrings(index, follow))
}
