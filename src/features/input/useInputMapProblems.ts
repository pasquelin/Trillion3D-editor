import { messageOf } from '@shared/guards'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { ControlMaps } from '@/runtime/inputMap'
import { gameModeOf, projectGameMode } from '@/model/gameMode'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { isInCompiledCache } from '@/model/compiledModel'
import { assetKindOf } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useOpenGameMode, type FileChange } from '@/stores/project'
import { inputMapProblems, type InputMapProblem } from './inputMapProblems'
import { projectInputMaps } from './projectInputMaps'

/**
 * Whether a change may move a control map: one written, or anything removed — a removed folder
 * may have held one. A compiled model's cache never does.
 */
const touchesMaps = ({ path, kind }: FileChange): boolean =>
  kind === 'remove' ? !isInCompiledCache(path) : assetKindOf(path) === 'inputMap'

const NONE: readonly InputMapProblem[] = []

/**
 * The project's control-map problems, as play mode reads the maps (`projectInputMaps`) for the open
 * scene's player (its game mode's keys and mode): a map held open counts with its unsaved edits,
 * which is what a game run now would play. The files are read again after every change of a map's
 * file the editor makes — saved from its tab, written by an agent, made, moved or thrown away —;
 * the problems again when the scene's or the project's game mode changes its keys or its mode.
 */
export function useInputMapProblems(): readonly InputMapProblem[] {
  const game = useOpenGameMode()
  const player = useLevelStore(
    useShallow(state => {
      // No scene open: what the project's game mode plays.
      const played = state.level ? gameModeOf(game, state.level.settings) : projectGameMode(game)
      return { controls: played.controls, mode: played.player.mode }
    }),
  )
  // Null until the files have answered: a player map not read yet is no missing one.
  const files = useFilesAnswer<ControlMaps | null>(projectInputMaps, {
    none: null,
    failed: error => writeLog('error', 'inputMap', messageOf(error)),
    touches: touchesMaps,
  })
  const { controls, mode } = player
  return useMemo(
    () => (files ? inputMapProblems(files, { controls, mode }) : NONE),
    [files, controls, mode],
  )
}
