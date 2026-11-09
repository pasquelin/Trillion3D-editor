import { z } from 'zod'
import { isRecord } from '@shared/guards'
import {
  isPersonSource,
  RefusalForPerson,
  refusalOf,
  sayToPerson,
  type ActionResult,
  type ActionSource,
} from '@/core/actions/registry'
import { heldPaths } from '@/features/document/documentKinds'
import { i18n } from '@/i18n/i18n'
import { keyedQueue } from '@/helpers/keyedQueue'
import { writeLog } from '@/stores/editor'
import {
  documentOf,
  holdsStill,
  openTabsSaid,
  type DocumentKind,
  type HeldDocument,
} from '../documents'
import {
  askToSave,
  closeTabAsking,
  discardDocument,
  failedSaid,
  failedSaveLine,
  holdsUnsavedWork,
  saveDocument,
  type SaidChoice,
  type SaveFailure,
  type TabClosing,
} from './closeTab'

/**
 * Every document the editor holds with unsaved work, its tab open or not (an agent edits without
 * one): what play mode already sees and what a build from the files would miss. Foliage types are
 * not among them: their files are written as they change (`foliageAssetSync.ts`).
 */
export function unsavedDocuments(): HeldDocument[] {
  return heldPaths()
    .filter(holdsUnsavedWork)
    .map(({ kind, path }) => ({ kind, path }))
}

/**
 * What an action replacing the project or the scene, or closing tabs, does with unsaved work, said
 * by an agent. An action taking it is at least of risk `files`: it can save or drop that work. Not
 * `destructive`: a save writes a document over its own file, as `level.save` does, and a sound's
 * edit chain `audio.apply` drops goes with its tab anyway; the hint would have a browser confirm
 * every scene an agent opens.
 */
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

/** What an answer said beforehand does with unsaved work, Save first winning; null if nothing. */
const saidOf = ({ saveFirst, discardUnsaved }: LeavingAnswer): SaidChoice | null =>
  saveFirst ? 'save' : discardUnsaved ? 'discard' : null

/** Enough paths to recognise the work; the count says the rest. */
const PATHS_SHOWN = 8

/** The documents named in a refusal. */
export function unsavedList(documents: readonly HeldDocument[]): string {
  const paths = documents.map(document => document.path)
  const rest = paths.length - PATHS_SHOWN
  return rest > 0 ? `${paths.slice(0, PATHS_SHOWN).join(', ')} … (+${rest})` : paths.join(', ')
}

/**
 * An agent's call that would pass over unsaved work it said nothing about: the list, and what it
 * can say instead of saving it — `lead` opening the sentence where the call has more to tell.
 */
export const unsaidRefusal = (
  unsaved: readonly HeldDocument[],
  instead: string,
  lead = '',
): Error =>
  new Error(
    `${lead}${unsaved.length} document(s) hold unsaved work: ${unsavedList(unsaved)}. Pass saveFirst: true to save them first (what ⌘S writes), or ${instead}`,
  )

/** An agent's call that would drop unsaved work it said nothing about. */
const refusalFor = (unsaved: readonly HeldDocument[]): Error =>
  unsaidRefusal(unsaved, 'discardUnsaved: true to drop it.')

/** What an action answers when the person kept the work where it is: Cancel on its question. */
export const KEPT = { cancelled: true }

/** Whether an action's answer is `KEPT`. */
export const wasKept = (data: unknown): boolean => isRecord(data) && data.cancelled === true

/** Whether an action ran to its end: not refused, and not called off by the person it asked. */
export const wentAhead = (result: ActionResult): boolean => result.ok && !wasKept(result.data)

const settling = keyedQueue()

/**
 * `run` once every settling of unsaved work asked before it is done — a close, a project or scene
 * left, an export —, in the order asked: one question can be on screen at a time. A refusal
 * needing no wait is said before, never in turn.
 */
export const inTurn = <T>(run: () => Promise<T>): Promise<T> => settling('unsaved', run)

/**
 * Unsaved work settled before what holds it goes — a project closed, switched or made, or
 * (`only: 'level'`) the open scene replaced. Called by those actions themselves, as ADS's
 * `settleLeaving` sits in its project store's `open` rather than in each row offering it, so no
 * way in can forget it, an agent's included. A person is asked of each document, ADS's « Save /
 * Don't save / Cancel », every answer given before anything is written; an agent, which no window
 * reaches, is refused at once with the list unless it said `saveFirst` or `discardUnsaved`. Work
 * that comes while the person answers or the saves write is settled as well, the same way, before
 * the leave goes through. Don't save covers the document as it stands when the leave completes:
 * its edits made meanwhile, during other saves, go with it, unasked. In turn (`inTurn`). False on
 * a Cancel; throws, with why, when a save failed (`SavesFailed`).
 */
export async function settleLeaving(
  source: ActionSource,
  answer: LeavingAnswer = UNSAID,
  only?: DocumentKind,
): Promise<boolean> {
  const unsaved = () => unsavedDocuments().filter(document => !only || document.kind === only)
  const now = unsaved()
  if (now.length === 0) return true
  const said = saidOf(answer)
  if (!said && !isPersonSource(source)) throw refusalFor(now)
  return inTurn(async () => {
    // Don't save: dropped once everything is answered, so a Cancel later still keeps it.
    const dropped: HeldDocument[] = []
    const saved: HeldDocument[] = []
    let pending = unsaved()
    while (pending.length) {
      const answers = said ? null : await answersFor(pending)
      if (answers === 'cancel') return false
      const save = (document: HeldDocument) => answers?.get(document) ?? said === 'save'
      await saveRound(pending.filter(save), saved, source, {
        said: said !== null,
        tail: ' Nothing was left.',
      })
      dropped.push(...pending.filter(document => !save(document)))
      const left = unsaved()
      const droppedLeft = heldAmong(left, dropped)
      pending = left.filter(document => !droppedLeft.includes(document))
    }
    for (const document of dropped) discardDocument(document.kind, document.path)
    return true
  })
}

/**
 * One round of a settling's saves, once its question is answered: `documents` saved as ⌘S saves,
 * each one written recorded in `saved` where its save says it is now. An answer `said` beforehand
 * covers the work it saw: a document this settling saved already that took new work meanwhile is
 * refused, never saved again unasked. Throws, with why, when one could not be saved
 * (`SavesFailed`) — `lead` and `tail` around the agent's sentence. Answers the compile jobs the
 * saves started: a model's image saved is in its compiled model once they are done.
 */
export async function saveRound(
  documents: readonly HeldDocument[],
  saved: HeldDocument[],
  source: ActionSource,
  { said, lead = '', tail = '' }: { said: boolean; lead?: string; tail?: string },
): Promise<string[]> {
  const again = said ? heldAmong(documents, saved) : []
  if (again.length) throw new Error(`${lead}${cameAgainSaid(again)}${tail}`)
  const written = await saveDocuments(documents, source)
  if (written.failed.length) throw new SavesFailed(written.failed, lead, tail)
  saved.push(...written.saved)
  return written.compiling
}

/** Of `documents`, those `among` names still: the same kind, the same file. */
export const heldAmong = (
  documents: readonly HeldDocument[],
  among: readonly HeldDocument[],
): HeldDocument[] => documents.filter(document => among.some(one => holdsStill(one, document)))

/**
 * A leave or an export stopped by saves that did not write: the agent's sentence, `lead` and
 * `tail` around it, and each failure told to a person in their language — none for work a save
 * wrote beside, which it said itself.
 */
class SavesFailed extends RefusalForPerson {
  constructor(failures: readonly SaveFailure[], lead: string, tail: string) {
    super(
      `${lead}${failedSaid(failures)}.${tail}`,
      failures.flatMap(failure => failedSaveLine(failure) ?? []),
    )
  }
}

/** Documents an agent saved that took new work meanwhile: its answer was about the work before. */
const cameAgainSaid = (documents: readonly HeldDocument[]): string =>
  `${unsavedList(documents)}: saved, then new unsaved work came while it was written; call again to settle it.`

/** A person's answer for each document, Save or not. */
async function answersFor(
  unsaved: readonly HeldDocument[],
): Promise<Map<HeldDocument, boolean> | 'cancel'> {
  const answers = new Map<HeldDocument, boolean>()
  for (const document of unsaved) {
    const choice = await askToSave(document)
    if (choice === 'cancel') return 'cancel'
    answers.set(document, choice === 'save')
  }
  return answers
}

/**
 * What a run of closings did: the tabs closed, a person's Cancel, and what the agent is told of
 * the tabs gone by their turn.
 */
type ClosingRun = { closed: HeldDocument[]; notes: string[]; cancelled: boolean }

/**
 * Closes these tabs one after another, each as its cross does, in turn (`inTurn`). Unsaved work
 * follows `settleLeaving`'s rule: an agent says beforehand or is refused at once with the list —
 * and is never asked, should a tab take on work meanwhile —; a person is asked about each tab in
 * turn, and a Cancel stops the run: they said no to closing, not to this one tab. A save that
 * leaves its work unsaved stops it too, refused with why and where the tabs are — a person told
 * in their language. Each call closes the tabs it named, as its turn finds them: one not open any
 * more, or holding another file by then, is gone — nothing more done to it, the run going on;
 * said in the agent's notes, and to a person in the Output Log, as news rather than a failure.
 */
export async function closeTabs(
  ids: readonly string[],
  source: ActionSource,
  answer: LeavingAnswer,
): Promise<ClosingRun> {
  const said = saidOf(answer)
  // What each tab held when asked.
  const asked = ids.flatMap(id => {
    const document = documentOf(id)
    return document ? [{ id, document }] : []
  })
  if (!said && !isPersonSource(source)) {
    const unsaved = asked.map(tab => tab.document).filter(holdsUnsavedWork)
    if (unsaved.length) throw refusalFor(unsaved)
  }
  return inTurn(() => closeInTurn(asked, source, said))
}

/** The tabs of one call, its turn come: each closed by what the call said. */
async function closeInTurn(
  asked: readonly { id: string; document: HeldDocument }[],
  source: ActionSource,
  said: SaidChoice | null,
): Promise<ClosingRun> {
  const run: ClosingRun = { closed: [], notes: [], cancelled: false }
  const person = isPersonSource(source)
  for (const { id, document } of asked) {
    const closing = await closeTabAsking(id, document.path, source, said)
    if ('closed' in closing) {
      run.closed.push(closing.closed)
      continue
    }
    if (closing.kept === 'cancel') return { ...run, cancelled: true }
    if (closing.kept === 'gone') {
      if (person) writeLog('info', 'documents', goneLine(closing))
      else run.notes.push(goneSaid(closing))
      continue
    }
    const stopped = stoppedAt(closing, run.closed)
    throw person ? new RefusalForPerson(stopped.message, toPersonOf(closing)) : stopped
  }
  return run
}

type Gone = Extract<TabClosing, { kept: 'gone' }>
type Stopped = Extract<TabClosing, { kept: 'unsaid' | 'again' | 'failed' | 'stayed' }>

/** A tab gone by its turn, in the agent's words. */
const goneSaid = ({ path, saved }: Gone): string =>
  saved
    ? `${path} was saved; its tab is not open any more (closed or replaced meanwhile).`
    : `${path} is not open any more (closed or moved meanwhile); nothing was done.`

/** A tab gone by its turn, in the person's words. */
const goneLine = ({ path, saved }: Gone): string =>
  saved ? i18n.t('documents.closeSavedGone', { path }) : i18n.t('documents.closeGone', { path })

/** A run stopped short on a tab: why, what it closed before, and what is open. */
function stoppedAt(kept: Stopped, closed: readonly HeldDocument[]): Error {
  const why =
    kept.kept === 'unsaid'
      ? refusalFor([kept.document]).message
      : kept.kept === 'again'
        ? `${cameAgainSaid([kept.document])} Its tab stays open.`
        : kept.kept === 'failed'
          ? `${failedSaid([kept.failure])}. Its tab stays open.`
          : `${kept.document.path} was saved, and is held at ${kept.at} now; its old tab stays open.`
  const before = closed.length
    ? `Closed before it: ${closed.map(held => held.path).join(', ')}`
    : 'Nothing was closed'
  return new Error(`${why} ${before}. ${openTabsSaid()}`)
}

/**
 * Why a person's run stopped, in their language: none for work written beside, which the save
 * said itself; none for what only an agent meets.
 */
function toPersonOf(kept: Stopped): string[] {
  if (kept.kept === 'failed') {
    const line = failedSaveLine(kept.failure, true)
    return line ? [line] : []
  }
  if (kept.kept === 'stayed')
    return [i18n.t('documents.closeMoved', { path: kept.document.path, at: kept.at })]
  return []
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
    // A save that failed is said once, here, in the person's language; the page stays all the same.
    void settleLeaving('ui')
      .catch(error => sayToPerson('documents', refusalOf(error)))
      .finally(() => {
        asking = false
      })
  }
  target.addEventListener('beforeunload', refuse)
  return () => target.removeEventListener('beforeunload', refuse)
}

/**
 * Saves each as ⌘S does, one after the other: those written, where each save says it is held now
 * (a picture saved as a PNG beside it, there), the compile jobs they started, and those that could
 * not be, with why.
 */
async function saveDocuments(
  documents: readonly HeldDocument[],
  source: ActionSource,
): Promise<{ saved: HeldDocument[]; compiling: string[]; failed: SaveFailure[] }> {
  const saved: HeldDocument[] = []
  const compiling: string[] = []
  const failed: SaveFailure[] = []
  for (const document of documents) {
    const saving = await saveDocument(document.kind, document.path, source)
    if (saving.saved) {
      saved.push({ kind: document.kind, path: saving.path })
      compiling.push(...saving.compiling)
    } else failed.push(saving.failure)
  }
  return { saved, compiling, failed }
}
