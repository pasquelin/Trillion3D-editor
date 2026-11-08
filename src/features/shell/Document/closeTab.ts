import { z } from 'zod'
import { messageOf } from '@shared/guards'
import { runAction, type ActionSource } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { i18n } from '@/i18n/i18n'
import { documentIsMarkedModified } from '@/stores/documentModified'
import { writeLog } from '@/stores/editor'
import { askCloseChoice } from '../dialogStore'
import {
  closePanel,
  documentId,
  documentIdParts,
  documentOf,
  tabTitleOf,
  useFrontDocument,
  type DocumentKind,
} from '../documents'

/**
 * What a tab's going does with its unsaved work, kind by kind (`documentKinds.ts`, ADS's
 * `documentIo`). The save is the action ⌘S runs where one exists, so a close writes exactly what
 * ⌘S writes.
 */

/** Where a save action says the document now lives: the path it answers, when it names one. */
const Saved = z.object({ path: z.string() })

/**
 * Saves a document as ⌘S and a close's Save do: where it now lives — a save action that moved it
 * (a picture saved as a PNG beside its file) answers the new path — or null when it could not be
 * written.
 */
export async function saveDocument(
  kind: DocumentKind,
  path: string,
  source: ActionSource = 'ui',
): Promise<string | null> {
  const io = DOCUMENT_KIND_SPECS[kind]
  if (io.action) {
    const result = await runAction(io.action, { path }, source)
    if (!result.ok) return null
    return Saved.safeParse(result.data).data?.path ?? path
  }
  // A save of its own writes edits: a clean sound would be copied beside itself.
  if (!io.save || !io.isDirty?.(path)) return path
  return (await io.save(path, source)) ? path : null
}

/**
 * File › Save and ⌘S on the tab in front when none of its surfaces answers: what closing it would
 * save. Null where there is nothing to save, or for the level, which is its menu row's own action.
 */
export function frontSave(): (() => void) | null {
  const front = documentIdParts(useFrontDocument.getState().id)
  if (!front?.path) return null
  const { kind, path } = front
  const { action, save, saves } = DOCUMENT_KIND_SPECS[kind]
  if ((!action && !save) || saves?.(path) === false) return null
  return () =>
    void saveDocument(kind, path, 'menu').catch(error =>
      writeLog('error', 'documents', `${path} could not be saved: ${messageOf(error)}`),
    )
}

/** Don't save: the edits go, and the file is read again on its next opening. */
export const discardDocument = (kind: DocumentKind, path: string): void =>
  DOCUMENT_KIND_SPECS[kind].discard?.(path)

/**
 * Closes a tab, asking first when it holds unsaved work: Save, Don't save or Cancel. Answered, so
 * a run of closings can stop on a cancel.
 */
export async function closeTabAsking(tabId: string): Promise<boolean> {
  const document = documentOf(tabId)
  if (!document) {
    closePanel(tabId)
    return true
  }
  const io = DOCUMENT_KIND_SPECS[document.kind]

  // The save may have moved the file, and its tab with it: a picture saved as a PNG beside it.
  let closing = tabId
  if (documentIsMarkedModified(tabId)) {
    const title = i18n.t('documents.saveTitle', { title: tabTitleOf(tabId) ?? document.path })
    const choice = await askCloseChoice(title, i18n.t('documents.saveBody'))
    if (choice === 'cancel') return false
    if (choice === 'save') {
      const saved = await saveDocument(document.kind, document.path)
      if (saved === null) return false
      // Where the save says the document is now, never where it meant to go: a move refused
      // leaves it where it was, and the tab there may be another document's.
      closing = documentId(document.kind, saved)
    }
    if (choice === 'discard') io.discard?.(document.path)
  }

  closePanel(closing)
  io.closed?.()
  // Saved elsewhere while its own tab stayed open: that tab was not closed, and holds work still.
  return closing === tabId || documentOf(tabId) === null
}

/**
 * The tab of a document deleted from it, taken away with its edits and no second question — ADS's
 * `dropDocument`, once the delete has asked its own.
 */
export function dropTab(tabId: string): void {
  const document = documentOf(tabId)
  const io = document ? DOCUMENT_KIND_SPECS[document.kind] : null
  if (document) io?.discard?.(document.path)
  closePanel(tabId)
  io?.closed?.()
}

/**
 * For a gesture with no surface of its own to fail on — the tab's cross, a row of its menu.
 * Both fail the same way: into the Output Log, where a ⌘S that will not write already reports.
 */
export function closeTab(tabId: string): void {
  void closeTabAsking(tabId).catch(error =>
    writeLog('error', 'documents', `${tabId} could not be closed: ${messageOf(error)}`),
  )
}
