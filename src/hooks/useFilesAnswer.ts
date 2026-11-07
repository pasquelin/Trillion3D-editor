import { useState, type DependencyList } from 'react'
import { useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { useFilesSettled } from './useFilesSettled'

type FilesAnswerOptions<T> = {
  /** What is said until the open project's first answer: another project's is not this one's. */
  none: T
  /** Told a read that failed; the last answer stays on screen. */
  failed: (error: unknown) => void
  /** What `read` asks of besides the files, as `useFilesSettled` takes them. */
  deps?: DependencyList
  /** Only the changes it keeps read again (`useFilesSettled`). */
  touches?: (change: FileChange) => boolean
}

/**
 * What `read` answers of the open project's files, read again once the editor's changes have
 * settled (`useFilesSettled`), and held for that project only.
 */
export function useFilesAnswer<T>(
  read: (fs: FileSystem) => Promise<T>,
  { none, failed, deps = [], touches }: FilesAnswerOptions<T>,
): T {
  const fs = useProjectStore(state => state.fs)
  const [held, setHeld] = useState<{ fs: FileSystem; answer: T } | null>(null)
  useFilesSettled(
    async (from, alive) => {
      try {
        const answer = await read(from)
        if (alive()) setHeld({ fs: from, answer })
      } catch (error) {
        failed(error)
      }
    },
    deps,
    touches,
  )
  return held?.fs === fs ? held.answer : none
}
