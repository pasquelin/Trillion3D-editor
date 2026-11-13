import { RefusalForPerson, type ActionSource } from '@/core/actions/registry'
import {
  dropDocuments,
  refuseUnsaid,
  settleBeforeClosing,
  unsavedDocuments,
  type LeavingAnswer,
} from '@/features/shell/Document/unsavedDocuments'
import {
  closeSequencer,
  openDocument,
  openDocumentIds,
  sequencerTrail,
  shownSequence,
  type HeldDocument,
} from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { levelDocumentState, SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
import { normalizePath } from '@/vfs/types'

/**
 * One Level Sequence is open at a time, in its tab and the Sequencer, as the reference editor's,
 * on a trail: going down into a sub-sequence or back up to a sequence on the trail asks nothing,
 * what the ones left hold unsaved staying kept (`openSequence`, `documents.ts`). The whole trail's
 * unsaved work is settled together, once, as a close settles it, when the trail ends: the
 * sequence's tab closed, a sequence opened that is not on it, the level's tab closed, another
 * scene opened.
 */

/**
 * Whether a document is one of the sequences the trail entered — what its end settles. The trail
 * is read each time a settling looks: a sequence gone into while its question is open is settled
 * with the rest.
 */
export const onTrail = (document: HeldDocument): boolean =>
  document.kind === 'levelSequence' && sequencerTrail().entered.includes(document.path)

/**
 * A sequence a settling lets go waits for the Sequencer to stop showing it: its view, open till
 * then, would read it back from its file (`settleBeforeClosing`).
 */
const inSequencer = (document: HeldDocument): boolean => document.kind === 'levelSequence'

/**
 * The sequences of the trail settled before `coming` is shown: all it entered, `coming` aside;
 * none when `coming` is on the way down it shows — the way back up.
 */
function endingTrail(coming: string | undefined): (document: HeldDocument) => boolean {
  const at = coming === undefined ? undefined : normalizePath(coming)
  return document =>
    document.path !== at &&
    !(at !== undefined && sequencerTrail().trail.includes(at)) &&
    onTrail(document)
}

/**
 * The Level Sequences holding unsaved work, in two: those the trail entered, in the order it
 * entered them (`unsaved`), and the others (`offTrail`) — edited by path, unseen, while the trail
 * held its own: asked about when the project or the page is left.
 */
export function sequencerUnsaved(): { unsaved: string[]; offTrail: string[] } {
  const { entered } = sequencerTrail()
  const sequences = unsavedDocuments().flatMap(({ kind, path }) =>
    kind === 'levelSequence' ? [path] : [],
  )
  return {
    unsaved: entered.filter(path => sequences.includes(path)),
    offTrail: sequences.filter(path => !entered.includes(path)),
  }
}

/** Whether a sequence can be shown: a scene's tab is open, whose world its tab's view draws. */
export const sequencerCanOpen = (): boolean => openDocumentIds().includes('level')

/**
 * Readies the Sequencer for another sequence — `coming`, or one about to be made. Refused while no
 * scene's tab is open: a sequence's tab is a view of the open scene. When the one coming ends the
 * trail, every sequence it entered is settled together — a person asked Save, Don't save or Cancel
 * for each, an agent refused with the list unless it said `saveFirst` or `discardUnsaved`. What
 * Don't save let go is the caller's to drop as the Sequencer shows the next one
 * (`dropDocuments`); null on a Cancel, the trail kept with its work.
 */
export async function settleSequencer(
  source: ActionSource,
  answer: LeavingAnswer,
  coming?: string,
): Promise<HeldDocument[] | null> {
  if (!sequencerCanOpen())
    throw new RefusalForPerson(
      "No scene is open: a sequence's tab is a view of the open scene. Open one first (level.open)",
      [i18n.t('sequencer.sceneNeeded')],
    )
  return settleBeforeClosing(source, answer, endingTrail(coming), inSequencer)
}

/**
 * An agent's `levelSequence.create` that said nothing of what the trail holds unsaved: refused at
 * once, before its folder or its name is laid down — as the settling would refuse it after.
 */
export const refuseUnsaidTrail = (source: ActionSource, answer: LeavingAnswer): void =>
  refuseUnsaid(source, answer, endingTrail(undefined))

/**
 * A settling as the `leave` a creation or an opening asks once what comes is known to — and
 * `drop`, what its answers let go, for the caller to call in the tick a view of theirs goes.
 */
export function leaving(settle: () => Promise<HeldDocument[] | null>): {
  leave: () => Promise<boolean>
  drop: () => void
} {
  let dropped: readonly HeldDocument[] = []
  return {
    leave: async () => {
      const settled = await settle()
      dropped = settled ?? []
      return settled !== null
    },
    drop: () => {
      dropDocuments(dropped)
      dropped = []
    },
  }
}

/**
 * Another scene put in the open one's place by `run` — `level.open`, `level.create` —, which asks
 * `leave` once that scene is known to come: the open scene's unsaved work settled then, with the
 * Sequencer's trail, which goes with its scene — all asked about in one question round before
 * anything is written, a Cancel keeping all; the same scene read again keeps its trail. The
 * Sequencer is closed only once the new scene stands — a replacement that fails after its
 * question, a scene made over one already there, keeps both —, what Don't save let go dropped in
 * that same tick: the Sequencer's view, open till then, would read it back.
 */
export async function replacingScene<T>(
  source: ActionSource,
  answer: LeavingAnswer,
  coming: string | undefined,
  run: (leave: () => Promise<boolean>) => Promise<T>,
): Promise<T> {
  // An opening, not a path: the scene renamed meanwhile is the same one.
  const opening = () => levelDocumentState(SCENE_DOCUMENT)?.opening
  const left = opening()
  // Whether the trail goes: not when the scene coming is the one open, read again.
  let ends = false
  const { leave, drop } = leaving(() => {
    ends = coming === undefined || scenePathOf(useLevelStore.getState()) !== normalizePath(coming)
    return settleBeforeClosing(
      source,
      answer,
      document => document.kind === 'level' || (ends && onTrail(document)),
      inSequencer,
    )
  })
  try {
    return await run(leave)
  } finally {
    drop()
    if (ends && opening() !== left) closeSequencer()
  }
}

/**
 * Brings `path` into the Sequencer for an action working on it, as its tab once came forward: back
 * up to it on the trail, else on a trail of its own — kept out while that would end a trail
 * holding unsaved work, which only a settling answers: the action then works on the file held,
 * unseen, as an agent works on any file it shows nowhere (`sequencerUnsaved`'s `offTrail`).
 */
export function showSequence(path: string): void {
  // Each edit brings its sequence: the one shown needs no look at what is held, only to come
  // forward — hidden behind another document, it would play unseen, no Stop in reach.
  const shown = shownSequence() === normalizePath(path)
  if (shown || !unsavedDocuments().some(endingTrail(path))) openDocument('levelSequence', path)
}
