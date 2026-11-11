import { z } from 'zod'
import {
  isPersonSource,
  RefusalForPerson,
  refusalOf,
  runPart,
  sayToPerson,
  type ActionSource,
} from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { i18n } from '@/i18n/i18n'
import { askCloseChoice, type CloseChoice } from '../dialogStore'
import {
  closePanel,
  documentId,
  documentIdParts,
  documentOf,
  fileTitleOf,
  holdsStill,
  tabTitleOf,
  useFrontDocument,
  type DocumentKind,
  type HeldDocument,
} from '../documents'

/**
 * What a tab's going does with its unsaved work, kind by kind (`documentKinds.ts`, ADS's
 * `documentIo`). The save is the action ⌘S runs where one exists, so a close writes exactly what
 * ⌘S writes.
 */

/**
 * What a save action says of the document, when it says it: where it is held now (`path`), and
 * the PNG a picture was written as (`png`, `image.save`).
 */
const Saved = z.object({ path: z.string(), png: z.string().optional() })

/**
 * A document a save could not write, and why — `beside` when the save wrote the work into another
 * file, as it was made to, and said so itself in the Output Log; `toPerson`, the reason in the
 * person's own words, when the save gave them (`RefusalForPerson`).
 */
export type SaveFailure = {
  document: HeldDocument
  error: string
  beside: boolean
  toPerson?: readonly string[]
}

/** How a save went: done, the document held at `path` now; or not, and why. */
type Saving = { saved: true; path: string } | { saved: false; failure: SaveFailure }

/**
 * Saves a document as ⌘S and a close's Save do. Not done when the save refused, or wrote the work
 * into another file while the document stays where it was, unsaved: a picture whose PNG a tab
 * already held. Done otherwise, even when an edit landed meanwhile — that is new work, which
 * whoever settles unsaved work asks about again. Never said here: its save action runs as a part,
 * and whoever asked says the failure once. Never rejects.
 */
export async function saveDocument(
  kind: DocumentKind,
  path: string,
  source: ActionSource,
): Promise<Saving> {
  const io = DOCUMENT_KIND_SPECS[kind]
  const failed = (error: string, beside = false, toPerson?: readonly string[]): Saving => ({
    saved: false,
    failure: { document: { kind, path }, error, beside, ...(toPerson ? { toPerson } : {}) },
  })
  try {
    if (io.action) {
      const answered = Saved.safeParse(await runPart(io.action, { path }, source)).data
      const held = answered?.path ?? path
      // The agent's words: a person was told by the save itself, in theirs.
      if (answered?.png && answered.png !== held)
        return failed(
          `its work was written to ${answered.png}, which another tab holds, and ${path} stays unsaved`,
          true,
        )
      return { saved: true, path: held }
    }
    // A save of its own writes edits only: a clean sound would be copied beside itself.
    if (io.save && io.dirty?.is(path)) await io.save(path, source)
    return { saved: true, path }
  } catch (thrown) {
    const { error, toPerson } = refusalOf(thrown)
    return failed(error, false, toPerson)
  }
}

/** Documents a save could not write, with why: the sentence an agent is told. */
export const failedSaid = (failed: readonly SaveFailure[]): string =>
  failed.map(({ document, error }) => `${document.path} could not be saved: ${error}`).join('; ')

/**
 * A failed save as a person is told it, in their language — `tabStays` when it stopped a close,
 * whose tab stays open —; null for work written beside, which the save itself said.
 */
export function failedSaveLine(
  { document, error, beside, toPerson }: SaveFailure,
  tabStays = false,
): string | null {
  if (beside) return null
  const said = { path: document.path, error: toPerson?.join(' ') ?? error }
  return tabStays ? i18n.t('documents.closeSaveFailed', said) : i18n.t('documents.saveFailed', said)
}

/**
 * Saves that did not write, as whoever asked them says it — ⌘S, a leave, an export: the agent's
 * sentence, `lead` and `tail` around it, and each failure told to a person in their language —
 * none for work a save wrote beside, which it said itself.
 */
export class SavesFailed extends RefusalForPerson {
  constructor(failures: readonly SaveFailure[], lead = '', tail = '') {
    super(
      `${lead}${failedSaid(failures)}.${tail}`,
      failures.flatMap(failure => failedSaveLine(failure) ?? []),
    )
  }
}

/**
 * File › Save and ⌘S on the tab in front when none of its surfaces answers: what closing it would
 * save. Null where there is nothing to save, or for the level, which is its menu row's own action.
 * A save that did not write says why in the Output Log, once.
 */
export function frontSave(): (() => void) | null {
  const front = documentIdParts(useFrontDocument.getState().id)
  if (!front?.path) return null
  const { kind, path } = front
  const { action, save, saves } = DOCUMENT_KIND_SPECS[kind]
  if ((!action && !save) || saves?.(path) === false) return null
  return () =>
    void saveDocument(kind, path, 'menu').then(saving => {
      if (!saving.saved) sayToPerson('documents', refusalOf(new SavesFailed([saving.failure])))
    })
}

/** Don't save: the edits go, and the file is read again on its next opening. */
export const discardDocument = (kind: DocumentKind, path: string): void =>
  DOCUMENT_KIND_SPECS[kind].discard?.(path)

/** Whether a document holds work its file lacks, as its kind tells: what a close asks about. */
export const holdsUnsavedWork = ({ kind, path }: HeldDocument): boolean =>
  DOCUMENT_KIND_SPECS[kind].dirty?.is(path) === true

/** What is done with a tab's unsaved work when it was said beforehand rather than asked. */
export type SaidChoice = Exclude<CloseChoice, 'cancel'>

/** The Save / Don't save / Cancel question about a document, named by its tab, else its file. */
export const askToSave = ({ kind, path }: HeldDocument): Promise<CloseChoice> =>
  askCloseChoice(
    i18n.t('documents.saveTitle', {
      title: tabTitleOf(documentId(kind, path)) ?? fileTitleOf(path),
    }),
    i18n.t('documents.saveBody'),
  )

/** Whether the tab of `document` holds it still: open, the same kind, the same file. */
const tabHoldsStill = (document: HeldDocument): boolean =>
  holdsStill(documentOf(documentId(document.kind, document.path)), document)

/**
 * How a tab's closing went: closed, with what it held — the PNG a picture was saved as beside
 * it —; or not, nothing more done to any tab: `gone`, the tab named not open any more by its turn,
 * once the person answered or once its save was done, or holding another file by then (closed or
 * moved meanwhile, another scene opened into the level's tab) — `saved` when a save of this close
 * had written the document before —; or kept with its work, on a person's
 * Cancel, for an agent that said nothing or whose save saw new work land meanwhile (`again`),
 * because its save did not write, or saved, the document gone to `at` while its old tab stayed.
 */
export type TabClosing =
  | { closed: HeldDocument }
  | { kept: 'cancel' }
  | { kept: 'gone'; path: string; saved: boolean }
  | { kept: 'unsaid'; document: HeldDocument }
  | { kept: 'again'; document: HeldDocument }
  | { kept: 'failed'; failure: SaveFailure }
  | { kept: 'stayed'; document: HeldDocument; at: string }

/**
 * Closes a tab, asking first when it holds unsaved work: Save, Don't save or Cancel — unless the
 * answer was `said` beforehand. An agent that said nothing is never asked: no window reaches it.
 * `asked` is the file the tab held when its close was asked. The tab named and nothing else: gone
 * by its turn, once the person answered or once its save was done, or holding another file by
 * then, nothing is done. Work landing during its save is new: a person is asked again, an agent
 * refused, its answer having been about the work before.
 */
export async function closeTabAsking(
  tabId: string,
  asked: string,
  source: ActionSource,
  said: SaidChoice | null,
): Promise<TabClosing> {
  const document = documentOf(tabId)
  if (document?.path !== asked) return { kept: 'gone', path: asked, saved: false }

  const agent = !isPersonSource(source)
  let held = document
  let saved = false
  const gone = (): TabClosing => ({ kept: 'gone', path: held.path, saved })
  while (holdsUnsavedWork(held)) {
    if (agent && !said) return { kept: 'unsaid', document: held }
    if (agent && saved) return { kept: 'again', document: held }
    const choice = said && !saved ? said : await askToSave(held)
    if (choice === 'cancel') return { kept: 'cancel' }
    if (!tabHoldsStill(held)) return gone()
    if (choice === 'discard') {
      discardDocument(held.kind, held.path)
      break
    }
    const saving = await saveDocument(held.kind, held.path, source)
    if (!saving.saved) return { kept: 'failed', failure: saving.failure }
    // Where the save says the document is now, never where it meant to go: a move refused
    // leaves it where it was, and the tab there may be another document's. Moved, while its old
    // tab stayed: that tab holds work still, and is not this close's to take.
    const moved = saving.path !== held.path
    if (moved && documentOf(documentId(held.kind, held.path)) !== null)
      return { kept: 'stayed', document: held, at: saving.path }
    held = { kind: held.kind, path: saving.path }
    saved = true
  }

  // A scene opened into the level's tab while its own was saved: the tab is the other scene's.
  if (!tabHoldsStill(held)) return gone()
  closePanel(documentId(held.kind, held.path))
  DOCUMENT_KIND_SPECS[held.kind].closed?.(held.path)
  return { closed: held }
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
  if (document) io?.closed?.(document.path)
}
