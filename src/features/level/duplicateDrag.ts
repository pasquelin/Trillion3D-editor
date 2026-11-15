import { refusalOfModules, sayToPerson } from '@/core/actions/registry'
import { duplicateActors } from '@/model/edits'
import { modulesOfDuplicate } from '@/model/kindModules'
import { editLevel, useLevelStore } from '@/stores/level'

/**
 * Alt+drag's copies: `ids` duplicated where they stand, in the drag's own undo step (`gesture`),
 * the originals moving on. What `level.duplicate` refuses is not made either
 * (`modulesOfDuplicate`): the person is told so as a refused action tells them, and the drag moves
 * the selection as a plain drag does.
 */
export function duplicateDragged(ids: readonly string[], gesture: string): void {
  const level = useLevelStore.getState().level
  const refused = level ? refusalOfModules(modulesOfDuplicate(level, ids)) : null
  if (refused) {
    sayToPerson('level.duplicate', refused)
    return
  }
  editLevel(gesture, current => duplicateActors(current, ids).level)
}
