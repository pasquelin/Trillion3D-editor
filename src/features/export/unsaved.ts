import { z } from 'zod'
import { isPersonSource, type ActionSource } from '@/core/actions/registry'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { askCloseChoice } from '@/features/shell/dialogStore'
import {
  saveDocuments,
  unsavedDocuments,
  unsavedList,
} from '@/features/shell/Document/unsavedDocuments'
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
 * an agent is refused with the list, unless it said what to do. Answers whether the export goes on.
 */
export async function settleUnsavedBeforeExport(
  source: ActionSource,
  { saveFirst, ignoreUnsaved }: UnsavedAnswer,
): Promise<boolean> {
  const unsaved = unsavedDocuments()
  if (unsaved.length === 0 || ignoreUnsaved) return true
  // Saved as a new file beside them — a compressed sound as a WAV, a JPEG as a PNG: the game keeps
  // reading the file it names.
  const beside = unsaved.filter(
    ({ kind, path }) => DOCUMENT_KIND_SPECS[kind].savesBeside?.(path) === true,
  )
  let save = saveFirst
  if (!save) {
    if (!isPersonSource(source))
      throw new Error(
        `Not exported: the export reads the saved files, and ${unsaved.length} document(s) hold unsaved work: ${unsavedList(unsaved)}. Pass saveFirst: true to save them first (what ⌘S writes), or ignoreUnsaved: true to export the files as they are saved.${beside.length ? ` ${unsavedList(beside)}: their format is not written back (a compressed sound, a picture that is not a PNG), their edits are saved as a new file beside each (a .wav, a .png) and the exported game still uses the original.` : ''}`,
      )
    const body = i18n.t('export.unsaved.body', { files: unsavedList(unsaved) })
    const note = beside.length
      ? i18n.t('export.unsaved.beside', { files: unsavedList(beside) })
      : ''
    const choice = await askCloseChoice(
      i18n.t('export.unsaved.title'),
      note ? `${body} ${note}` : body,
      { save: i18n.t('export.unsaved.saveAll'), discard: i18n.t('export.unsaved.exportAnyway') },
    )
    if (choice === 'cancel') return false
    save = choice === 'save'
  }
  if (!save) return true
  const failed = await saveDocuments(unsaved, source)
  if (failed.length)
    throw new Error(
      `Not exported: ${unsavedList(failed)} could not be saved (the Output Log says why)`,
    )
  return true
}
