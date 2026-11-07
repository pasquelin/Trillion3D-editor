import { useState } from 'react'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { useLevelStore } from '@/stores/level'
import { fileInfoOf, type FileInfo } from '../fileInfo'

/**
 * What the window shows of `path`, read again after every change of the project's files and of
 * the open scene — whose unsaved edits are what it cites now. `reading` until the first answer.
 */
export function useFileInfo(path: string): { info: FileInfo | null; reading: boolean } {
  const level = useLevelStore(state => state.level)
  const [read, setRead] = useState<{ path: string; info: FileInfo | null } | null>(null)

  useFilesSettled(
    async (fs, alive) => {
      const info = await fileInfoOf(fs, path).catch(() => null)
      if (alive()) setRead({ path, info })
    },
    [path, level],
  )

  const answered = read?.path === path
  return { info: answered ? read.info : null, reading: !answered }
}
