import { useDeferredValue, useMemo } from 'react'
import { messageOf } from '@shared/guards'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { mapCheck, wornMaterials, type MapCheckFacts, type MapCheckIssue } from '@/model/mapCheck'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { mapCheckFacts } from './mapCheckFacts'

const NONE: readonly MapCheckIssue[] = []

/**
 * The open scene's Map Check: the disk read again after every change of the project's files, or of
 * the materials the scene wears, and the scene checked against it as it is held — an actor given a
 * path that leads nowhere is said at once, before it is saved. Deferred: a drag's frames go first.
 */
export function useMapCheck(): readonly MapCheckIssue[] {
  const level = useDeferredValue(useLevelStore(state => state.level))
  // Read again when the scene starts or stops wearing a material, never on a move.
  const worn = useMemo(() => (level ? wornMaterials(level).join('\n') : ''), [level])
  // Another project's files are not this one's: nothing is said until this one is read.
  const facts = useFilesAnswer<MapCheckFacts | null>(
    from => mapCheckFacts(from, worn ? worn.split('\n') : []),
    { none: null, failed: error => writeLog('error', 'mapCheck', messageOf(error)), deps: [worn] },
  )
  return useMemo(() => (level && facts ? mapCheck(level, facts) : NONE), [level, facts])
}
