import { PanelHeader } from '@pasquelin/panels'
import { useTranslation } from 'react-i18next'
import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { runAction } from '@/core/actions/registry'
import { TileMark } from '@/components/TileMark'
import { openProjectAsset } from '@/features/content/contentCommands'
import { EntryCard } from '@/features/content/EntryCard'
import { folderOf, kindWordOf } from '@/features/content/entryFacts'
import { documentFileOf } from '@/features/document/documentKinds'
import { documentFace, fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { isClearThumbnail } from '@/features/content/thumbnails'
import { useProjectFolderName } from '@/features/content/useProjectFolderName'
import { useThumbnail } from '@/features/content/useThumbnail'
import { sameValues } from '@/helpers/objects'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { assetKindOf } from '@/model/project'
import { projectFs, useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { documentId, fileTitleOf, openDocumentIds, type HeldDocument } from '../documents'
import {
  forgetRefusedDocument,
  readRecentDocumentsAgain,
  recentDocumentsIn,
  useRecentDocumentsRevision,
} from '../recentDocuments'

const NONE: readonly HeldDocument[] = []

/** A tile neither moves nor takes anything: the centre is no folder. */
const nothing = (): void => undefined

/**
 * Only a file gone wakes the row: a write adds no document, and a move or a trash inside the editor
 * already rewrites the list (`followRecentDocuments`), which reads it again. A thumbnail evicted is
 * no document, as `useFilesSettled`'s own filter says.
 */
const touches = ({ kind, path }: FileChange): boolean =>
  kind === 'remove' && !isUnder(path, THUMBNAILS_FOLDER)

/**
 * Opens `document` again, in the view it was last opened in: the code editor when it was read as
 * code, which a double-click would not choose for a file with an editor of its own; else as a
 * double-click in the browser opens it — a model by its source in a tab of its own. Refused — no
 * tab of it after —, its entry goes when the document is gone (`forgetRefusedDocument`).
 */
async function reopen(document: HeldDocument, projectId: string): Promise<void> {
  const { kind, path } = document
  if (kind === 'code') await runAction('code.open', { path })
  else await openProjectAsset(path, kind === 'model')
  if (!openDocumentIds().includes(documentId(kind, path)))
    await forgetRefusedDocument(projectFs(), projectId, document)
}

/**
 * One document opened lately: the Content Browser's tile (`EntryCard`) with its kind's face — its
 * picture where the browser draws one, framed, else its kind's glyph large, never the plain sheet
 * the browser draws for a file of no document —, the kind's mark in the corner over a picture
 * (`TileMark`), and a tooltip that names the kind and the folder of its file. A click opens it
 * again; the row is read again after, so a file the click found gone leaves it.
 */
function RecentDocumentTile({
  document,
  projectId,
  root,
}: {
  document: HeldDocument
  projectId: string
  root: string
}) {
  const { t } = useTranslation()
  const { kind, path } = document
  const asset = assetKindOf(path)
  const preview = useThumbnail(path)
  const kindWord = kindWordOf({ asset }, t)

  return (
    <button
      type="button"
      data-sc={`field:documents.recent.${path}`}
      onClick={() => void reopen(document, projectId).finally(readRecentDocumentsAgain)}
      className="relative block w-28 shrink-0 cursor-pointer"
    >
      <EntryCard
        name={fileTitleOf(path)}
        // The browser's glyph for a document of its own, the kind's for every other file: never
        // the plain sheet, which says nothing of what the file is.
        icon={documentFace(asset)?.icon ?? KIND_ICON[asset]}
        ink={fileInk(asset)}
        kind="document"
        preview={preview}
        clear={isClearThumbnail(path)}
        hint={t('documents.recentHint', {
          kind: kindWord,
          folder: folderOf(documentFileOf(kind, path), root),
        })}
        open={false}
        dragIds={[path]}
        pickable={false}
        accepts={false}
        onDropInto={nothing}
        onPickUp={nothing}
        onRelease={nothing}
      />
      {/* Without a picture the glyph is the face itself, and a second one would only repeat it. */}
      {preview !== undefined && <TileMark icon={KIND_ICON[asset]} label={kindWord} />}
    </button>
  )
}

/**
 * The project's documents opened last, most recent first, one row of tiles under a title row of
 * its own — above the template library, in a centre with no document open. Nothing at all, not
 * even its title, while the project has none: the library is then the first thing to read.
 */
export function RecentDocuments() {
  const { t } = useTranslation()
  const projectId = useProjectStore(state => state.project?.id ?? null)
  const revision = useRecentDocumentsRevision(projectId)
  const root = useProjectFolderName()
  const documents = useFilesAnswer(
    (fs: FileSystem) => (projectId ? recentDocumentsIn(fs, projectId) : Promise.resolve(NONE)),
    // A read that failed leaves the row as it was: each file's own read already settles to « gone ».
    { none: NONE, failed: nothing, deps: [projectId, revision], touches, same: sameValues },
  )

  if (!projectId || documents.length === 0) return null
  return (
    <section className="shrink-0">
      <PanelHeader title={t('documents.recentDocuments')} />
      <ul className="m-0 flex list-none gap-2 overflow-x-auto p-0 px-2 pb-2">
        {documents.map(document => (
          <li key={document.path}>
            <RecentDocumentTile document={document} projectId={projectId} root={root} />
          </li>
        ))}
      </ul>
    </section>
  )
}
