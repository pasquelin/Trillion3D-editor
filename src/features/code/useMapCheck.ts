import { useDeferredValue, useMemo } from 'react'
import { messageOf } from '@shared/guards'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { gameModeOf } from '@/model/gameMode'
import {
  mapCheck,
  playedSequences,
  stagedSequences,
  wornMaterials,
  type MapCheckFacts,
  type MapCheckIssue,
} from '@/model/mapCheck'
import { spawnedPawnFile } from '@/model/pawn'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useOpenGameMode } from '@/stores/project'
import { mapCheckFacts } from './mapCheckFacts'

const NONE: readonly MapCheckIssue[] = []

/**
 * The open scene's Map Check, its project's game mode with it: the disk read again after every
 * change of the project's files, or of the materials the scene wears, and the scene checked against
 * it as it is held — an actor given a path that leads nowhere is said at once, before it is saved.
 * Deferred: a drag's frames go first.
 */
export function useMapCheck(): readonly MapCheckIssue[] {
  const level = useDeferredValue(useLevelStore(state => state.level))
  // Read again when the scene starts or stops wearing a material, never on a move.
  const worn = useMemo(() => (level ? wornMaterials(level).join('\n') : ''), [level])
  const game = useOpenGameMode()
  const start = game?.startSequence
  // And when a Sequence Player of the scene, or the game mode's start sequence, starts or stops
  // playing a sequence.
  const played = useMemo(
    () => (level ? playedSequences(level, start).join('\n') : ''),
    [level, start],
  )
  const opening = start?.sequence
  // And when they come in another order: the first claims a file name two sequences share.
  const staged = useMemo(() => (level ? stagedSequences(level).join('\n') : ''), [level])
  const mode = level ? gameModeOf(game, level.settings) : undefined
  // The pawn the scene spawns, whose capsule two starts must not cross.
  const pawn = mode && spawnedPawnFile(mode.player)
  // And the interfaces it shows, whose buttons may open a scene or play a sequence when clicked.
  const gui = mode?.gui.join('\n') ?? ''
  // Another project's files are not this one's: nothing is said until this one is read.
  const facts = useFilesAnswer<MapCheckFacts | null>(
    from =>
      mapCheckFacts(
        from,
        worn ? worn.split('\n') : [],
        pawn,
        played ? played.split('\n') : [],
        staged ? staged.split('\n') : [],
        opening,
        gui ? gui.split('\n') : [],
      ),
    {
      none: null,
      failed: error => writeLog('error', 'mapCheck', messageOf(error)),
      deps: [worn, pawn, played, staged, opening, gui],
    },
  )
  return useMemo(() => (level && facts ? mapCheck(level, facts, game) : NONE), [level, facts, game])
}
