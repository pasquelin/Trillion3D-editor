import { useTranslation } from 'react-i18next'
import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { runAction } from '@/core/actions/registry'
import { useCategoryFolds } from '@/components/CategoryPanel/CategoryPanel'
import { SECTION_RULE, SECTION_YIELDS } from '@/components/panelStyles'
import { PropertySectionHead } from '@/components/PropertySectionHead'
import { RailRow } from '@/components/WindowNav/RailRow'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { openProjectAsset } from '@/features/content/contentCommands'
import { folderOf, kindWordOf } from '@/features/content/entryFacts'
import { documentFileOf } from '@/features/document/documentKinds'
import { documentFace, fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { useProjectFolderName } from '@/features/content/useProjectFolderName'
import { cn } from '@/helpers/cn'
import { sameValues } from '@/helpers/objects'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import { assetKindOf } from '@/model/project'
import { projectFs, useProjectStore, type FileChange } from '@/stores/project'
import type { TreeFoldPanel } from '@/stores/treeFolds'
import type { FileSystem } from '@/vfs/types'
import { documentId, fileTitleOf, openDocumentIds, type HeldDocument } from '../documents'
import {
  forgetRefusedDocument,
  readRecentDocumentsAgain,
  recentDocumentsIn,
  useRecentDocumentsRevision,
} from '../recentDocuments'

const NONE: readonly HeldDocument[] = []

/** A read that failed changes nothing. */
const nothing = (): void => undefined

/**
 * Only a file gone wakes the list: a write adds no document, and a move or a trash inside the editor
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
 * One document opened lately: a row of the library's columns (`RailRow`), with the glyph and hue
 * the Content Browser gives its file — a document of its own its own glyph, never the plain sheet
 * —, its name, and a tooltip that names the kind and the folder of its file. A click, or Enter,
 * opens it again; the list is read again after, so a file the click found gone leaves it.
 */
function RecentDocumentRow({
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

  return (
    <RailRow
      label={fileTitleOf(path)}
      icon={{ path: documentFace(asset)?.icon ?? KIND_ICON[asset], ink: fileInk(asset) }}
      hint={t('documents.recentHint', {
        kind: kindWordOf({ asset }, t),
        folder: folderOf(documentFileOf(kind, path), root),
      })}
      // Opened, it is no longer what the centre shows: nothing here stays picked.
      active={false}
      // The column stands against the window's right edge: rightwards, the hint would leave it.
      hintSide="left"
      onSelect={() => void reopen(document, projectId).finally(readRecentDocumentsAgain)}
      scId={`documents.recent.${path}`}
    />
  )
}

/** The one section the list is, as the library's fold order counts sections. */
const RECENT_SECTION = 'recent'
const SHOWN: readonly { id: string }[] = [{ id: RECENT_SECTION }]
const ABSENT: readonly { id: string }[] = []

type RecentDocumentsProps = {
  /** The library's fold slot: the title row's « fold all » folds this list with its families. */
  foldSlot: TreeFoldPanel
}

/**
 * The project's documents opened last, most recent first (`RECENT_DOCUMENTS` at most), a list
 * under a section heading at the top of the library's right column, above the template picked.
 * The section gives way to the template: on a low centre it shrinks and its list scrolls, so the
 * template picked and « Créer » stay in sight. Nothing at all, not even its heading, while the
 * project has none: the column then holds the template alone.
 */
export function RecentDocuments({ foldSlot }: RecentDocumentsProps) {
  const { t } = useTranslation()
  const projectId = useProjectStore(state => state.project?.id ?? null)
  const revision = useRecentDocumentsRevision(projectId)
  const root = useProjectFolderName()
  const documents = useFilesAnswer(
    (fs: FileSystem) => (projectId ? recentDocumentsIn(fs, projectId) : Promise.resolve(NONE)),
    // A read that failed leaves the list as it was: each file's own read already settles to « gone ».
    { none: NONE, failed: nothing, deps: [projectId, revision], touches, same: sameValues },
  )
  const shown = projectId !== null && documents.length > 0
  // Folded with the families of the centre, by the same order: drawn, it is one more section.
  const { folded, toggle } = useCategoryFolds(foldSlot, shown ? SHOWN : ABSENT, false)

  if (!projectId || !shown) return null
  const open = !folded.has(RECENT_SECTION)
  return (
    <section className={cn(SECTION_RULE, SECTION_YIELDS)}>
      <PropertySectionHead
        title={t('documents.recentDocuments')}
        open={open}
        toggle={() => toggle(RECENT_SECTION)}
        scId="documents.recent"
      />
      {open && (
        <WindowNav>
          {documents.map(document => (
            <RecentDocumentRow
              key={document.path}
              document={document}
              projectId={projectId}
              root={root}
            />
          ))}
        </WindowNav>
      )}
    </section>
  )
}
