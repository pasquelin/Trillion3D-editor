import { enterDocumentView, enterView, MAXIMIZED_VIEW, panelsStore } from './panels'

/**
 * Maximize viewport, on the dock's own mechanism: a view of the chassis whose zones hold
 * nothing (`@pasquelin/panels`' views keep their own open panels and give them back untouched on
 * the way back), so the centre takes the room while the header, the rails and the status bar stay.
 */
export const isMaximized = (): boolean => panelsStore.getState().view === MAXIMIZED_VIEW

export function setMaximized(on: boolean): boolean {
  if (on === isMaximized()) return on
  // Back to the arrangement of the tab now in front, which may not be the one maximised.
  if (on) enterView(MAXIMIZED_VIEW)
  else enterDocumentView()
  return on
}
