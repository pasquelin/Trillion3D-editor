import { useRef, useState } from 'react'
import { isUnder } from '@shared/domain/folder'
import { INDEX_FOLDER, REMOTE_ASSETS_FILE } from '@shared/domain/project'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { isInCompiledCache } from '@/model/compiledModel'
import { heldRemoteAssets } from '@/project/remoteAssets'
import type { FileSystem } from '@/vfs/types'

const NONE: ReadonlyMap<string, string> = new Map()

const sameHeld = (one: ReadonlyMap<string, string>, other: ReadonlyMap<string, string>) =>
  one.size === other.size && [...one].every(([id, path]) => other.get(id) === path)

/**
 * Which of these assets the project already holds, by where — ADS's `useRemoteTwins` on the index
 * the editor keeps. Read again when the index is written or a file goes: not on each of the hundreds
 * of files a compile writes or a recompile prunes, which change nothing here, nor on the editor's
 * own files under `.index/` (a thumbnail evicted), which hold no asset. A download or a generation
 * writes its lines once its files are there (`createLibraryPull`, `createJobManager`), so the read
 * that write wakes finds them. A tile found held is asked about again only once its path changed or
 * a removal reached it.
 */
export function useHeldAssets(assetIds: readonly string[]): ReadonlyMap<string, string> {
  const [held, setHeld] = useState(NONE)
  // The last answer, and what was removed since: what the next read starts from, in that project.
  const last = useRef<{
    fs: FileSystem | null
    held: ReadonlyMap<string, string>
    removed: string[]
  }>({ fs: null, held: NONE, removed: [] })
  useFilesSettled(
    async (fs, alive) => {
      const before = last.current.fs === fs ? last.current : undefined
      const found = await heldRemoteAssets(fs, assetIds, before)
      // A read overtaken leaves the removals it saw to the next one, which sees them too.
      if (!alive()) return
      last.current = { fs, held: found, removed: [] }
      // The same answer keeps its map: every tile of the library is drawn from it.
      setHeld(shown => (sameHeld(shown, found) ? shown : found))
    },
    [assetIds],
    change => {
      if (change.path === REMOTE_ASSETS_FILE) return true
      if (change.kind !== 'remove' || isUnder(change.path, INDEX_FOLDER)) return false
      if (isInCompiledCache(change.path)) return false
      last.current.removed.push(change.path)
      return true
    },
  )
  return held
}
