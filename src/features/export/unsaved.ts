import { z } from 'zod'
import { isPersonSource, type ActionSource } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import type { BesideReason } from '@/features/image/imageFiles'
import { askCloseChoice, type CloseChoice } from '@/features/shell/dialogStore'
import {
  heldAmong,
  inTurn,
  saveRound,
  unsaidRefusal,
  unsavedDocuments,
  unsavedList,
} from '@/features/shell/Document/unsavedDocuments'
import type { HeldDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'

/** What an export does with documents that hold unsaved work, said by its caller. */
export const UnsavedAnswer = z.object({
  saveFirst: z
    .boolean()
    .default(false)
    .describe('Save every document holding unsaved work first, as ⌘S does, then export'),
  ignoreUnsaved: z
    .boolean()
    .default(false)
    .describe('Export the files as they are saved, leaving unsaved work out (and unsaved)'),
})
export type UnsavedAnswer = z.infer<typeof UnsavedAnswer>

/**
 * An export reads the files, where play mode sees the documents as they are held: unsaved edits
 * are settled before it packages. A person is asked — Save all, Export without saving, Cancel —;
 * an agent is refused at once with the list, unless it said what to do. Saved, what is unsaved is
 * read again until nothing is: a person is asked again about work that came meanwhile, an agent's
 * new work on what it saved refused — its answer was about the work before. In turn with every
 * other settling of unsaved work (`inTurn`). Answers whether the export goes on.
 */
export async function settleUnsavedBeforeExport(
  source: ActionSource,
  { saveFirst, ignoreUnsaved }: UnsavedAnswer,
): Promise<boolean> {
  if (ignoreUnsaved) return true
  const now = unsavedDocuments()
  if (now.length === 0) return true
  if (!saveFirst && !isPersonSource(source)) throw unsaidExport(now)
  return inTurn(async () => {
    const saved: HeldDocument[] = []
    for (let unsaved = unsavedDocuments(); unsaved.length; unsaved = unsavedDocuments()) {
      if (!saveFirst) {
        const choice = await askToExport(unsaved, saved)
        if (choice === 'cancel') return false
        if (choice === 'discard') return true
      }
      await saveRound(unsaved, saved, source, { said: saveFirst, lead: 'Not exported: ' })
    }
    return true
  })
}

/**
 * A person's Save all, Export without saving or Cancel, about the work unsaved now — saying, when
 * the question comes again, which of it was saved already and took new edits while it was written,
 * and which of that a Save all writes beside it once more: a new copy per answer, never silent.
 */
function askToExport(
  unsaved: readonly HeldDocument[],
  saved: readonly HeldDocument[],
): Promise<CloseChoice> {
  const again = heldAmong(unsaved, saved)
  const againBeside = again.filter(document => besideWhy(document) !== null)
  const note = (documents: readonly HeldDocument[], say: (files: string) => string) =>
    documents.length ? [say(unsavedList(documents))] : []
  const notes = [
    i18n.t('export.unsaved.body', { files: unsavedList(unsaved) }),
    ...note(again, files => i18n.t('export.unsaved.again', { files })),
    ...besideNotes(unsaved).map(({ words, files }) => i18n.t(words.person, { files })),
    ...note(againBeside, files => i18n.t('export.unsaved.againBeside', { files })),
  ]
  return askCloseChoice(i18n.t('export.unsaved.title'), notes.join(' '), {
    save: i18n.t('export.unsaved.saveAll'),
    discard: i18n.t('export.unsaved.exportAnyway'),
  })
}

/** Why a document is saved as a new file beside its own (`savesBeside`), null when over it. */
const besideWhy = ({ kind, path }: HeldDocument): BesideReason | null =>
  DOCUMENT_KIND_SPECS[kind].savesBeside?.(path) ?? null

/**
 * What is said of those saved as a new file beside them, by why — a compressed sound as a WAV, a
 * JPEG as a PNG, a picture read reduced at its reduced size: the game keeps reading the file it
 * names. A person's words (`person`, their key), an agent's (`agent`).
 */
const BESIDE: Record<BesideReason, { person: string; agent: string }> = {
  format: {
    person: 'export.unsaved.beside',
    agent:
      'their format is not written back (a compressed sound, a picture that is not a PNG), their edits are saved as a new file beside each (a .wav, a .png) and the exported game still uses the original.',
  },
  reduced: {
    person: 'export.unsaved.besideReduced',
    agent:
      'they were opened reduced, their edits are saved as a new picture beside each at the reduced size, and the exported game still uses the original at full size.',
  },
}

/** Each reason some of `unsaved` is saved beside, its words with the list of those it holds for. */
const besideNotes = (unsaved: readonly HeldDocument[]) =>
  Object.entries(BESIDE).flatMap(([reason, words]) => {
    const beside = unsaved.filter(document => besideWhy(document) === reason)
    return beside.length ? [{ words, files: unsavedList(beside) }] : []
  })

/** An agent's export with unsaved work it said nothing about. */
function unsaidExport(unsaved: readonly HeldDocument[]): Error {
  const notes = besideNotes(unsaved).map(({ words, files }) => ` ${files}: ${words.agent}`)
  return unsaidRefusal(
    unsaved,
    `ignoreUnsaved: true to export the files as they are saved.${notes.join('')}`,
    'Not exported: the export reads the saved files, and ',
  )
}
