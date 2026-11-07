import { messageOf } from '@shared/guards'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { isInCompiledCache } from '@/model/compiledModel'
import { assetKindOf } from '@/model/project'
import { writeLog } from '@/stores/editor'
import type { FileChange } from '@/stores/project'
import { inputMapProblems, type InputMapProblem } from './inputMapProblems'
import { projectInputMaps } from './projectInputMaps'

const NONE: readonly InputMapProblem[] = []

/**
 * Whether a change may move a control map: one written, or anything removed — a removed folder
 * may have held one. A compiled model's cache never does.
 */
const touchesMaps = ({ path, kind }: FileChange): boolean =>
  kind === 'remove' ? !isInCompiledCache(path) : assetKindOf(path) === 'inputMap'

/**
 * The project's control-map problems, as play mode reads the maps (`projectInputMaps`): a map held
 * open counts with its unsaved edits, which is what a game run now would play. Read again after
 * every change of a map's file the editor makes — saved from its tab, written by an agent, made,
 * moved or thrown away.
 */
export function useInputMapProblems(): readonly InputMapProblem[] {
  return useFilesAnswer(async () => inputMapProblems(await projectInputMaps()), {
    none: NONE,
    failed: error => writeLog('error', 'inputMap', messageOf(error)),
    touches: touchesMaps,
  })
}
