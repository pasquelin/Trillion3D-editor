import type { UiBox, UiBoxes } from '@shared/domain/ui'

/**
 * Where the stage last laid each interface's elements out, for the Details panel: a switch from
 * « auto » to a length starts from the size the element has on the page. Not a store — nothing
 * re-renders on it; the panel reads it when the person changes the sizing.
 */
const laid = new Map<string, UiBoxes>()

export const holdGuiBoxes = (documentId: string, boxes: UiBoxes): void => {
  laid.set(documentId, boxes)
}

export const guiBoxOf = (documentId: string, id: string): UiBox | null =>
  laid.get(documentId)?.get(id) ?? null
