import type { UiDocument, UiTrouble } from '@shared/domain/ui'
import { uiFromPayload, uiPayload } from '@shared/domain/uiDocument'
import { isRecord } from '@shared/guards'
import { currentNames } from '@shared/legacyNames'
import { uiDocumentSchema } from '@shared/domain/uiSchema'
import type { GuiState } from '@/engines/gui/guiState'
import { flattened } from '@/runtime/ui/uiTree'
import { newId } from '@/helpers/ids'
import { i18n } from '@/i18n/i18n'
import { GUI_EXTENSION } from '@/model/project'
import { guiEntryOf, holdGui, isGuiDirty, markGuiSaved, useGuis } from '@/stores/gui'
import { projectFs, takeBackUnlessOpen } from '@/stores/project'
import { normalizePath, readText } from '@/vfs/types'
import { guiFromLibrary, type GuiTemplate } from './guiLibrary'

/**
 * An interface on its way to and from its file — AI Desktop Studio's `.ui.json`, byte for byte:
 * the studio's block first (`aidesktopstudio: { documentId, documentKind: 'gui' }`, which is what
 * ADS lists a file by), then `$schema` and the document, indented, a newline at the end. A project
 * moved from one editor to the other opens its interfaces unchanged.
 */

/** ADS's `STUDIO_METADATA_KEY`, `DOCUMENT_ID_KEY` and `DOCUMENT_KIND_KEY`. */
const STUDIO_KEY = 'aidesktopstudio'
const DOCUMENT_ID = 'documentId'
const DOCUMENT_KIND = 'documentKind'

export const isGuiPath = (path: string): boolean => path.toLowerCase().endsWith(GUI_EXTENSION)

/** The stamp a file carries, its id minted the first time it is written. */
function stampOf(held: Record<string, unknown>): Record<string, unknown> {
  const id =
    typeof held[DOCUMENT_ID] === 'string' && held[DOCUMENT_ID] ? held[DOCUMENT_ID] : newId()
  return { ...held, [DOCUMENT_ID]: id, [DOCUMENT_KIND]: 'gui' }
}

export function guiFileText(document: UiDocument, held: Record<string, unknown>): string {
  return `${JSON.stringify({ [STUDIO_KEY]: stampOf(held), ...uiPayload(document) }, null, 2)}\n`
}

export type ReadGui = { state: GuiState; trouble: UiTrouble | null; stamp: Record<string, unknown> }

/** A file's text read back, under the names it holds now (`currentNames`). A troubled read still
 *  carries a document — an empty one. */
export function readGuiText(text: string): ReadGui {
  let payload: unknown = null
  try {
    payload = currentNames(uiDocumentSchema, JSON.parse(text))
  } catch {
    // Not JSON at all: `uiFromPayload` answers « unreadable » for it.
  }
  const read = uiFromPayload(payload, newId)
  const held = isRecord(payload) && isRecord(payload[STUDIO_KEY]) ? payload[STUDIO_KEY] : {}
  return { state: { document: read.document, selectedIds: [] }, trouble: read.trouble, stamp: held }
}

/** Reads an interface into the store from its file, whatever the store held. */
async function loadGui(path: string): Promise<ReadGui> {
  const read = readGuiText(await readText(projectFs(), path))
  holdGui(path, read.state, read.trouble, read.stamp)
  return read
}

/** The interface in the store, read from its file the first time it is asked for. */
export async function ensureGui(path: string): Promise<void> {
  const clean = normalizePath(path)
  if (!isGuiPath(clean)) throw new Error(`An interface is a ${GUI_EXTENSION} file: ${clean}`)
  if (guiEntryOf(clean)) return
  const entry = await projectFs().stat(clean)
  if (entry?.kind !== 'file')
    throw new Error(`No interface at ${clean}. Create one with gui.create.`)
  await loadGui(clean)
}

/** What refuses a save, in words for the person: a file that did not open is never written over. */
function guiRefusesToSave(trouble: UiTrouble | null): string | null {
  if (!trouble) return null
  return i18n.t(
    trouble === 'too-new' ? 'documents.saveRefusedGuiTooNew' : 'documents.saveRefusedGuiUnreadable',
  )
}

export async function saveGui(path: string): Promise<void> {
  const entry = guiEntryOf(path)
  if (!entry) throw new Error(`The interface ${path} is not open`)
  const refused = guiRefusesToSave(entry.trouble)
  if (refused) throw new Error(refused)
  const stamp = stampOf(entry.stamp)
  await projectFs().write(path, guiFileText(entry.state.document, stamp))
  markGuiSaved(path, stamp)
}

/**
 * A new file from a template, at a path a picker gave out (`newDocumentPath`); written, then taken
 * back and refused once another project opened meanwhile, as `createFile` is.
 */
export async function createGuiFile(path: string, template: GuiTemplate): Promise<void> {
  const document = guiFromLibrary(template, newId, i18n.t('gui.controls'))
  const stamp = stampOf({})
  const files = projectFs()
  await files.write(path, guiFileText(document, stamp))
  await takeBackUnlessOpen(files, path)
  holdGui(path, { document, selectedIds: [] }, null, stamp)
}

/**
 * The file changed on disk (an agent's `files.write`, another tab): read again when nothing here
 * is unsaved, keeping what was selected. A save of our own reads back the same text and is left.
 */
export async function rereadGui(path: string): Promise<void> {
  const entry = guiEntryOf(path)
  if (!entry || isGuiDirty(useGuis.getState(), path)) return
  let text: string
  try {
    text = await readText(projectFs(), path)
  } catch {
    // Deleted or moved: the Content Browser closes the tab.
    return
  }
  const now = guiEntryOf(path)
  if (!now || isGuiDirty(useGuis.getState(), path)) return
  if (!now.trouble && text === guiFileText(now.state.document, now.stamp)) return
  const read = readGuiText(text)
  const held = new Set(flattened(read.state.document.root).map(element => element.id))
  const selectedIds = now.state.selectedIds.filter(id => held.has(id))
  holdGui(path, { ...read.state, selectedIds }, read.trouble, read.stamp)
}
