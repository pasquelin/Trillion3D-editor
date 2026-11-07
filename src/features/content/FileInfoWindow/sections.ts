import type { FileInfo } from '../fileInfo'

/**
 * The runs of a file's information window, in the order its page lists them — ADS's
 * `FileInfoSectionId` on what the editor knows: no catalogue, no copies, no Git, and the other
 * direction of the references, what the file itself cites.
 */
export type FileInfoSectionId = 'general' | 'uses' | 'dependencies' | 'sizeMap'

const FILE_INFO_SECTIONS: readonly FileInfoSectionId[] = [
  'general',
  'uses',
  'dependencies',
  'sizeMap',
]

/**
 * Which runs this entry has — `general` always. ABSENT rather than empty, ADS's arbitration: only a
 * file (or a model, one asset) can be cited, and only a document of the editor cites — « it cites
 * nothing » under a picture would read as a fact about a question that does not apply.
 */
export function fileInfoSectionsOf(
  info: Pick<FileInfo, 'type' | 'document' | 'uses'>,
): FileInfoSectionId[] {
  return FILE_INFO_SECTIONS.filter(
    id =>
      id === 'general' ||
      (id === 'uses' && info.type !== 'folder') ||
      (id === 'dependencies' && info.document) ||
      // A map of one tile says nothing the size above does not.
      (id === 'sizeMap' && info.document && info.uses.length > 0),
  )
}
