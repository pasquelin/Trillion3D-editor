import { useState } from 'react'
import { sameOrder } from '@shared/collections'
import { orElse } from '@shared/promises'
import { projectPathsKept, projectPathsSeen } from '@/features/content/fileOps'
import { useProjectStore } from '@/stores/project'
import { useFilesSettled } from './useFilesSettled'

const NONE: readonly string[] = []

/**
 * The project's files that `wanted` keeps, sorted, read again once a burst of file changes has
 * settled: every picker reads the one listing the project shares (`projectListing`) instead of
 * walking it. `key` names what `wanted` keeps, the way an effect's deps would: the pickers naming it
 * share one list, filtered once per change. The same list keeps its identity, so a write elsewhere
 * redraws no picker. `wanted` null reads nothing: a field whose host lists its own files.
 */
export function useProjectPaths(
  wanted: ((path: string) => boolean) | null,
  key: string,
): readonly string[] {
  // The last listing at once: mounted empty, a picker would call its own file « missing » until read.
  const [paths, setPaths] = useState<readonly string[]>(() => {
    const fs = useProjectStore.getState().fs
    return (fs && wanted && projectPathsSeen(fs, wanted, key)) || NONE
  })
  useFilesSettled(
    async (fs, alive) => {
      if (!wanted) return
      const found = await orElse(projectPathsKept(fs, wanted, key), NONE)
      if (alive()) setPaths(held => (sameOrder(held, found) ? held : found))
    },
    [key, wanted === null],
    wanted ? undefined : READS_NOTHING,
  )
  return paths
}

/** A change no listing is read for. */
const READS_NOTHING = (): boolean => false
