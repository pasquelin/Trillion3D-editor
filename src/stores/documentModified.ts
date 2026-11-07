import { listeners } from '@/helpers/listeners'

/**
 * Which open document holds unsaved work — the registry of AI Desktop Studio's `dockviewApi.ts`
 * (`markedModified`), without the Dockview half: there it sits beside the tab API, and the
 * editor's tab API (`features/shell/documents.ts`) is where `markDocumentModified` and the
 * removal of a tab call these two writers.
 *
 * The mark lives on the tab chrome rather than in the title string: a coloured asterisk cannot be
 * a character of Dockview's label, and every document kind that learns to save would otherwise
 * pick its own glyph.
 */

const markedModified = new Map<string, boolean>()
const modified = listeners()

/** Notes whether a document has unsaved work — what `markDocumentModified` writes. */
export function noteModified(documentId: string, next: boolean): void {
  if (markedModified.get(documentId) === next) return
  markedModified.set(documentId, next)
  modified.emit()
}

/** Forgets a closed document — what `closePanel` does once the tab is gone. */
export function forgetModified(documentId: string): void {
  if (markedModified.delete(documentId)) modified.emit()
}

export function documentIsMarkedModified(documentId: string): boolean {
  return markedModified.get(documentId) === true
}

export const subscribeDocumentModified = modified.on
