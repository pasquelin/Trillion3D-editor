import { foldForFileName } from '@shared/domain/fileName'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'

/**
 * Naming a new document, which is naming a file — ADS's `checkDocumentName` and
 * `untitledDocumentName`, on the editor's own file-name rule (`safeFileName`).
 */

/** Long enough for a sentence of a title, short enough for every file system to hold it. */
const DOCUMENT_NAME_MAX_LENGTH = 80

/** What a file system holds in one name, in bytes: ext4 counts those, not characters. */
const FILE_NAME_MAX_BYTES = 255

type DocumentNameFailure = 'empty' | 'too-long' | 'invalid' | 'duplicate'

/** What each refusal reads as, under the field. */
export const DOCUMENT_NAME_REFUSALS: Record<DocumentNameFailure, string> = {
  empty: 'documents.nameEmpty',
  'too-long': 'documents.nameTooLong',
  invalid: 'documents.nameInvalid',
  duplicate: 'documents.nameTaken',
}

/**
 * Whether a name can be given, and what is wrong with it otherwise. `taken` is what the folder
 * already holds, file names with their extension.
 *
 * A name the editor would rewrite is refused rather than cleaned: the document would then be
 * called something nobody typed.
 */
export function checkDocumentName(
  name: string,
  extension: string,
  taken: readonly string[],
): DocumentNameFailure | null {
  const trimmed = name.trim()
  if (trimmed.length === 0) return 'empty'
  if ([...trimmed].length > DOCUMENT_NAME_MAX_LENGTH) return 'too-long'
  if (new TextEncoder().encode(`${trimmed}${extension}`).length > FILE_NAME_MAX_BYTES)
    return 'too-long'
  if (safeFileName(trimmed) !== trimmed) return 'invalid'

  // `scène.scene.json` takes `Scène.scene.json` on APFS and NTFS alike.
  const wanted = foldForFileName(`${trimmed}${extension}`)
  return taken.some(file => foldForFileName(file) === wanted) ? 'duplicate' : null
}

/** The first of a series of titles no file of the folder holds yet. */
function firstFree(
  taken: readonly string[],
  extension: string,
  titleOf: (n: number) => string,
): string {
  const names = new Set(taken.map(foldForFileName))
  // Ends on the first free one: there are only ever as many taken as the folder holds.
  for (let n = 1; ; n += 1) {
    const title = titleOf(n)
    if (!names.has(foldForFileName(`${title}${extension}`))) return title
  }
}

/**
 * The first free name of the kind's shape — « Niveau 1 », then « Niveau 2 ». What the field opens
 * on: named after its kind, as ADS's are, so two kinds never share an « Untitled 1 ».
 */
export const untitledDocumentName = (
  taken: readonly string[],
  kindLabel: string,
  extension: string,
): string => firstFree(taken, extension, n => i18n.t('documents.untitled', { kind: kindLabel, n }))

/**
 * The first free name from a starting point's own words — « Fumée », then « Fumée-2 » —, what the
 * field offers once a template is picked and what a tile of the library is named. Cleaned, since
 * a caption may hold what a file name cannot (a slash, a colon).
 */
export function freeDocumentName(
  taken: readonly string[],
  caption: string,
  extension: string,
): string {
  const stem = safeFileName(caption.trim())
  // The action's own series (`availableDocumentPath`), so the name offered is the one it would pick.
  return firstFree(taken, extension, n => (n === 1 ? stem : `${stem}-${n}`))
}
