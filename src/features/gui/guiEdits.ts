import { holdsChildren, type UiElement, type UiElementType } from '@shared/domain/ui'
import { newUiElement } from '@shared/domain/uiDocument'
import { addUiElement } from '@/engines/gui/guiCommands'
import { newId } from '@/helpers/ids'
import { elementById, parentOf } from '@/runtime/ui/uiTree'
import { guiOf, runGuiCommand, useGuis } from '@/stores/gui'

/**
 * Where an added element hangs — ADS's `guiEdits.ts` policy, whichever surface asked: inside what
 * is selected when it holds children, beside it if not. `gui.addElement` calls this, and the
 * toolbar's Add calls the action.
 */
function addTargetIn(path: string): string {
  const state = guiOf(useGuis.getState(), path)
  const picked = state.selectedIds.at(-1)
  const element = picked ? elementById(state.document.root, picked) : null
  if (!element) return state.document.root.id

  return holdsChildren(element.type)
    ? element.id
    : (parentOf(state.document.root, element.id)?.id ?? state.document.root.id)
}

/** A new element of a type, hung where `addTargetIn` says unless a parent is named. Its id. */
export function addUiElementOfType(
  path: string,
  type: UiElementType,
  parentId: string = addTargetIn(path),
  index?: number,
  shape: (element: UiElement) => UiElement = element => element,
): string {
  const element = shape(newUiElement(type, newId))
  if (!runGuiCommand(path, addUiElement(parentId, element, index)))
    throw new Error(`${parentId} cannot hold a ${type}: only containers and buttons hold children`)
  return element.id
}
