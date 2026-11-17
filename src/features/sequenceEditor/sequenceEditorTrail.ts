import type { ActionSource } from '@/core/actions/registry'
import {
  dropDocuments,
  refuseUnsaid,
  settleBeforeClosing,
  unsavedDocuments,
  type LeavingAnswer,
} from '@/features/shell/Document/unsavedDocuments'
import {
  openDocument,
  sequenceEditorTrail,
  shownSequence,
  type HeldDocument,
} from '@/features/shell/documents'
import { normalizePath } from '@/vfs/types'

/**
 * One Level Sequence is open at a time, in its tab and the Sequence editor, as the reference editor's,
 * on a trail: going down into a sub-sequence or back up to a sequence on the trail asks nothing,
 * what the ones left hold unsaved staying kept (`openSequence`, `documents.ts`). The whole trail's
 * unsaved work is settled together, once, as a close settles it, when the trail ends: the
 * sequence's tab closed, or a sequence opened that is not on it. A sequence is a document of its
 * own, opened with a scene or with none: the scene's tab closed, or another scene opened, leaves
 * it where it is (`workingScene.ts`).
 */

/**
 * Whether a document is one of the sequences the trail entered — what its end settles. The trail
 * is read each time a settling looks: a sequence gone into while its question is open is settled
 * with the rest.
 */
export const onTrail = (document: HeldDocument): boolean =>
  document.kind === 'levelSequence' && sequenceEditorTrail().entered.includes(document.path)

/**
 * A sequence a settling lets go waits for the Sequence editor to stop showing it: its view, open till
 * then, would read it back from its file (`settleBeforeClosing`).
 */
const inSequenceEditor = (document: HeldDocument): boolean => document.kind === 'levelSequence'

/**
 * The sequences of the trail settled before `coming` is shown: all it entered, `coming` aside;
 * none when `coming` is on the way down it shows — the way back up.
 */
function endingTrail(coming: string | undefined): (document: HeldDocument) => boolean {
  const at = coming === undefined ? undefined : normalizePath(coming)
  return document =>
    document.path !== at &&
    !(at !== undefined && sequenceEditorTrail().trail.includes(at)) &&
    onTrail(document)
}

/**
 * The Level Sequences holding unsaved work, in two: those the trail entered, in the order it
 * entered them (`unsaved`), and the others (`offTrail`) — edited by path, unseen, while the trail
 * held its own: asked about when the project or the page is left.
 */
export function sequenceEditorUnsaved(): { unsaved: string[]; offTrail: string[] } {
  const { entered } = sequenceEditorTrail()
  const sequences = unsavedDocuments().flatMap(({ kind, path }) =>
    kind === 'levelSequence' ? [path] : [],
  )
  return {
    unsaved: entered.filter(path => sequences.includes(path)),
    offTrail: sequences.filter(path => !entered.includes(path)),
  }
}

/**
 * Readies the Sequence editor for another sequence — `coming`, or one about to be made —, a scene open
 * or none. When the one coming ends the trail, every sequence it entered is settled together — a
 * person asked Save, Don't save or Cancel for each, an agent refused with the list unless it said
 * `saveFirst` or `discardUnsaved`. What Don't save let go is the caller's to drop as the Sequence editor
 * shows the next one (`dropDocuments`); null on a Cancel, the trail kept with its work.
 */
export const settleSequenceEditor = (
  source: ActionSource,
  answer: LeavingAnswer,
  coming?: string,
): Promise<HeldDocument[] | null> =>
  settleBeforeClosing(source, answer, endingTrail(coming), inSequenceEditor)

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
 * Brings `path` into the Sequence editor for an action working on it, as its tab once came forward: back
 * up to it on the trail, else on a trail of its own — kept out while that would end a trail
 * holding unsaved work, which only a settling answers: the action then works on the file held,
 * unseen, as an agent works on any file it shows nowhere (`sequenceEditorUnsaved`'s `offTrail`).
 */
export function showSequence(path: string): void {
  // Each edit brings its sequence: the one shown needs no look at what is held, only to come
  // forward — hidden behind another document, it would play unseen, no Stop in reach.
  const shown = shownSequence() === normalizePath(path)
  if (shown || !unsavedDocuments().some(endingTrail(path))) openDocument('levelSequence', path)
}
