import { useState, type DependencyList } from 'react'
import { useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { useFilesSettled } from './useFilesSettled'

type FilesAnswerOptions<T> = {
  /** What is said until the open project's first answer: another project's is not this one's. */
  none: T
  /** Told a read that failed, with the project read; the last answer stays on screen. */
  failed: (error: unknown, from: FileSystem) => void
  /** What `read` asks of besides the files, as `useFilesSettled` takes them. */
  deps?: DependencyList
  /** Only the changes it keeps read again (`useFilesSettled`). */
  touches?: (change: FileChange) => boolean
  /**
   * Whether an answer read again says what the held one does: then the held one is kept, and
   * nothing that reads it redraws.
   */
  same?: (held: T, next: T) => boolean
}

/**
 * What `read` answers of the open project's files, read again once the editor's changes have
 * settled (`useFilesSettled`), and held for that project only.
 */
export function useFilesAnswer<T>(
  read: (fs: FileSystem) => Promise<T>,
  { none, failed, deps = [], touches, same = Object.is }: FilesAnswerOptions<T>,
): T {
  const fs = useProjectStore(state => state.fs)
  const [held, setHeld] = useState<{ fs: FileSystem; answer: T } | null>(null)
  useFilesSettled(
    async (from, alive) => {
      try {
        const answer = await read(from)
        if (alive())
          setHeld(held =>
            held?.fs === from && same(held.answer, answer) ? held : { fs: from, answer },
          )
      } catch (error) {
        // Told with the project read: one closed meanwhile is no one's failure now.
        if (alive()) failed(error, from)
      }
    },
    deps,
    touches,
  )
  return held?.fs === fs ? held.answer : none
}
