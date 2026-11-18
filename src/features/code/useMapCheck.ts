import { useDeferredValue, useMemo } from 'react'
import { messageOf } from '@shared/guards'
import { useProjectModules } from '@/engine/openProjectModules'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { mapCheck, type MapCheckFacts, type MapCheckIssue } from '@/model/mapCheck'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useOpenGameMode } from '@/stores/project'
import { mapCheckFacts, mapCheckReads } from './mapCheckFacts'

const NONE: readonly MapCheckIssue[] = []

/** A list held as one string, a line a member, and back: an equal list keeps the deps still. */
const lineOf = (list: readonly string[] | undefined): string => list?.join('\n') ?? ''
const listOf = (lines: string): string[] => (lines ? lines.split('\n') : [])

/**
 * The open scene's Map Check, its project's game mode with it: the disk read again after every
 * change of the project's files, or of the materials the scene wears, and the scene checked against
 * it as it is held — an actor given a path that leads nowhere is said at once, before it is saved.
 * Deferred: a drag's frames go first.
 */
export function useMapCheck(): readonly MapCheckIssue[] {
  const level = useDeferredValue(useLevelStore(state => state.level))
  const game = useOpenGameMode()
  const modules = useProjectModules()
  const reads = useMemo(() => (level ? mapCheckReads(level, game) : null), [level, game])
  // Read again, never on a move, when the scene starts or stops wearing a material; when a Sequence
  // Player of the scene, or the game mode's start sequence, starts or stops playing a sequence, or
  // they come in another order (the first claims a file name two sequences share); when the avatar it
  // spawns changes, whose capsule two starts must not cross; when it shows another interface, whose
  // buttons may open a scene or play a sequence when clicked.
  const worn = lineOf(reads?.worn)
  const played = lineOf(reads?.played)
  const staged = lineOf(reads?.staged)
  const gui = lineOf(reads?.gui)
  const avatar = reads?.avatar
  const opening = reads?.opening
  // Another project's files are not this one's: nothing is said until this one is read.
  const facts = useFilesAnswer<MapCheckFacts | null>(
    from =>
      mapCheckFacts(
        from,
        listOf(worn),
        avatar,
        listOf(played),
        listOf(staged),
        opening,
        listOf(gui),
      ),
    {
      none: null,
      failed: error => writeLog('error', 'mapCheck', messageOf(error)),
      deps: [worn, avatar, played, staged, opening, gui],
    },
  )
  return useMemo(
    () => (level && facts ? mapCheck(level, facts, game, modules) : NONE),
    [level, facts, game, modules],
  )
}
