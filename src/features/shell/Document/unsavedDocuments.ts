import { z } from 'zod'
import { isRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { isPersonSource, type ActionResult, type ActionSource } from '@/core/actions/registry'
import { heldPaths } from '@/features/document/documentKinds'
import { i18n } from '@/i18n/i18n'
import { askCloseChoice } from '../dialogStore'
import { documentId, fileTitleOf, tabTitleOf, type DocumentKind } from '../documents'
import { discardDocument, saveDocument } from './closeTab'

/**
 * Every document the editor holds with unsaved work, its tab open or not (an agent edits without
 * one): what play mode already sees and what a build from the files would miss. Foliage types are
 * not among them: their files are written as they change (`foliageAssetSync.ts`).
 */
export type UnsavedDocument = { kind: DocumentKind; path: string }

export function unsavedDocuments(): UnsavedDocument[] {
  return heldPaths()
    .filter(({ path, spec }) => spec.isDirty?.(path))
    .map(({ kind, path }) => ({ kind, path }))
}

/** What an action replacing the project or the scene does with unsaved work, said by an agent. */
export const LeavingAnswer = z.object({
  saveFirst: z
    .boolean()
    .default(false)
    .describe('Save every document holding unsaved work first, as ⌘S does, then go on'),
  discardUnsaved: z
    .boolean()
    .default(false)
    .describe('Go on and drop the unsaved work of the documents it closes'),
})
export type LeavingAnswer = z.infer<typeof LeavingAnswer>

/** Nothing said: a person is asked, an agent refused. */
const UNSAID: LeavingAnswer = { saveFirst: false, discardUnsaved: false }

/** Enough paths to recognise the work; the count says the rest. */
const PATHS_SHOWN = 8

/** The documents named in a refusal. */
export function unsavedList(documents: readonly UnsavedDocument[]): string {
  const paths = documents.map(document => document.path)
  const rest = paths.length - PATHS_SHOWN
  return rest > 0 ? `${paths.slice(0, PATHS_SHOWN).join(', ')} … (+${rest})` : paths.join(', ')
}

/** What an action answers when the person kept the work where it is: Cancel on its question. */
export const KEPT = { cancelled: true }

/** Whether an action's answer is `KEPT`. */
export const wasKept = (data: unknown): boolean => isRecord(data) && data.cancelled === true

/** Whether an action ran to its end: not refused, and not called off by the person it asked. */
export const wentAhead = (result: ActionResult): boolean => result.ok && !wasKept(result.data)

/**
 * Unsaved work settled before what holds it goes — a project closed, switched or made, or
 * (`only: 'level'`) the open scene replaced. Called by those actions themselves, as ADS's
 * `settleLeaving` sits in its project store's `open` rather than in each row offering it, so no
 * way in can forget it, an agent's included. A person is asked of each document, ADS's « Save /
 * Don't save / Cancel », every answer given before anything is written; an agent, which no window
 * reaches, is refused with the list unless it said `saveFirst` or `discardUnsaved`. False on a
 * Cancel; throws when a save failed.
 */
export async function settleLeaving(
  source: ActionSource,
  { saveFirst, discardUnsaved }: LeavingAnswer = UNSAID,
  only?: DocumentKind,
): Promise<boolean> {
  const unsaved = unsavedDocuments().filter(document => !only || document.kind === only)
  if (unsaved.length === 0) return true
  const answers = saveFirst || discardUnsaved ? null : await answersFor(source, unsaved)
  if (answers === 'cancel') return false
  const save = (document: UnsavedDocument) => answers?.get(document) ?? saveFirst
  const failed = await saveDocuments(unsaved.filter(save), source)
  if (failed.length) throw new Error(`${unsavedList(failed)} could not be saved: nothing was left`)
  for (const document of unsaved) if (!save(document)) discardDocument(document.kind, document.path)
  return true
}

/** A person's answer for each document, Save or not; an agent is refused. */
async function answersFor(
  source: ActionSource,
  unsaved: readonly UnsavedDocument[],
): Promise<Map<UnsavedDocument, boolean> | 'cancel'> {
  if (!isPersonSource(source))
    throw new Error(
      `${unsaved.length} document(s) hold unsaved work this would drop: ${unsavedList(unsaved)}. Pass saveFirst: true to save them first (what ⌘S writes), or discardUnsaved: true to drop it.`,
    )
  const answers = new Map<UnsavedDocument, boolean>()
  for (const document of unsaved) {
    const tab = tabTitleOf(documentId(document.kind, document.path))
    const title = i18n.t('documents.saveTitle', { title: tab ?? fileTitleOf(document.path) })
    const choice = await askCloseChoice(title, i18n.t('documents.saveBody'))
    if (choice === 'cancel') return 'cancel'
    answers.set(document, choice === 'save')
  }
  return answers
}

/**
 * The page refuses to go while a document holds unsaved work — a reload, a closed tab —, ADS's
 * `guardUnsavedWork`. `beforeunload` asks synchronously and no window can be awaited from it: the
 * browser asks its own question, and ours follow it, document by document, for whoever stays; once
 * each is answered nothing is unsaved, and the next attempt goes straight through.
 */
export function guardUnsavedWork(target: Window): () => void {
  // A second reload while the questions are still on screen would stack them again.
  let asking = false
  const refuse = (event: BeforeUnloadEvent): void => {
    if (unsavedDocuments().length === 0) return
    event.preventDefault()
    if (asking) return
    asking = true
    // A save that failed has said why in the Output Log, and the page stays all the same.
    void orElse(settleLeaving('ui'), false).finally(() => {
      asking = false
    })
  }
  target.addEventListener('beforeunload', refuse)
  return () => target.removeEventListener('beforeunload', refuse)
}

/** Saves each as ⌘S does, one after the other; answers those that could not be written. */
export async function saveDocuments(
  documents: readonly UnsavedDocument[],
  source: ActionSource = 'ui',
): Promise<UnsavedDocument[]> {
  const failed: UnsavedDocument[] = []
  for (const document of documents)
    if ((await saveDocument(document.kind, document.path, source)) === null) failed.push(document)
  return failed
}
