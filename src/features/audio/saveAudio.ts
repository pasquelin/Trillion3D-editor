import { z } from 'zod'
import { runPart, type ActionSource } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { extname } from '@/vfs/types'
import { audioEdits } from './audioEdits'

/** Whether a sound's edits are saved beside it: a compressed file cannot be written over. */
export const savesBeside = (path: string): boolean => extname(path).toLowerCase() !== '.wav'

const Written = z.object({ path: z.string() })

/**
 * « Enregistrer » asked of a sound with unsaved edits — by its tab closing, or by an export's
 * « Enregistrer tout » — for `source`: a WAV takes them back (`audio.apply`); a compressed file
 * gets them as a new WAV beside it, as ADS's « Appliquer » writes a derived file and never the take
 * itself. Its actions are parts of what asked: a refusal rejects, with its reason.
 */
export async function saveAudio(path: string, source: ActionSource): Promise<void> {
  if (!savesBeside(path)) {
    await runPart('audio.apply', { path }, source)
    return
  }
  const version = audioEdits.versionOf(path)
  const saved = await runPart('audio.saveAs', { path }, source)
  // The edits live in the new file now: still held on the source, they would stay unsaved, and
  // every save after this one would write another copy of them. Edits made while it was written
  // are in no file: the take keeps them, unsaved, and the next save writes them with the rest.
  if (audioEdits.versionOf(path) === version) audioEdits.applied(path)
  // What names the source keeps naming it — ADS never moves every use of a take onto bytes one
  // edit asked for — so the person is told which file the game plays.
  const written = Written.parse(saved).path
  writeLog('warning', 'audio', i18n.t('audio.savedBeside', { source: path, path: written }))
}
