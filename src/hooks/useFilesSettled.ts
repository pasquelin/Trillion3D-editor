import { useEffect, type DependencyList } from 'react'
import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { onFileChange, useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { useLatest } from './useLatest'

/** How long a burst of changes (a folder moved file by file, a compile's cache) is waited out. */
export const FILES_BURST_MS = 30

/** A thumbnail is the browser's own drawing, in no listing: each one drawn would wake every read. */
const isProjectFile = ({ path }: FileChange): boolean => !isUnder(path, THUMBNAILS_FOLDER)

/**
 * Runs `read` on the open project's files once the editor's changes have settled: when the project
 * opens, after every later burst of changes, and whenever `deps` change. Given `touches`, only the
 * changes it keeps wake it. `alive()` turns false once a newer read is on its way: what an older
 * one finds is no longer the answer.
 *
 * A change arms the read's timer without drawing the caller, which only what `read` answers does:
 * a write costs a panel of pictures nothing when it finds nothing new.
 */
export function useFilesSettled(
  read: (fs: FileSystem, alive: () => boolean) => Promise<void>,
  deps: DependencyList,
  touches?: (change: FileChange) => boolean,
): void {
  const fs = useProjectStore(state => state.fs)
  // What the last render asks, whenever a change wakes it: no render comes with the change.
  const latest = useLatest({ read, touches })

  useEffect(() => {
    if (!fs) return
    let letGo = () => {}
    const arm = () => {
      letGo()
      let alive = true
      const timer = setTimeout(() => void latest.current.read(fs, () => alive), FILES_BURST_MS)
      letGo = () => {
        alive = false
        clearTimeout(timer)
      }
    }
    arm()
    const stop = onFileChange(change => {
      if ((latest.current.touches ?? isProjectFile)(change)) arm()
    })
    return () => {
      stop()
      letGo()
    }
    // `read` and `touches` are read as they stand: what `read` asks of is in `deps`.
  }, [fs, latest, ...deps])
}
