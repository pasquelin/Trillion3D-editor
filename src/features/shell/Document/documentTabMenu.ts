import {
  mdiClose,
  mdiCloseBoxMultipleOutline,
  mdiRenameOutline,
  mdiRun,
  mdiTrashCanOutline,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { messageOf } from '@shared/guards'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { runAction } from '@/core/actions/registry'
import { characterViewOf } from '@/features/character/characterDocs'
import { animationWaitsOn } from '@/features/character/characterNeeds'
import { deleteEntries } from '@/features/content/contentCommands'
import { renamedFileName } from '@/features/content/fileOps'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { documentFileOf } from '@/features/document/documentKinds'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { assetKindOf } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { basename, dirname, joinPath } from '@/vfs/types'
import { documentOf, openDocumentIds } from '../documents'
import { closeTab, closeTabAsking } from './closeTab'

export type DocumentTabMenuProps = {
  documentId: string
  /** The window's translator, as every menu of this studio takes it. */
  t: TFunction
  /** Hands the rename back to the tab, which owns the field — as `openLayerMenu` does its row. */
  onRename: () => void
}

/**
 * What can be done to a tab, right-clicked — ADS's `openDocumentTabMenu`, drawn as rows of the
 * editor's own context menu rather than a native one.
 *
 * Delete goes through the Content Browser's own, and asks its question: the file goes to the
 * project's trash, where ADS's is gone for good, so ADS's wording would be untrue here. Once it
 * went, the tab goes with what it held, as ADS's `dropDocument` takes it: a file trashed from
 * elsewhere leaves its tab open, and this one was asked for.
 */
export function documentTabMenuRows({
  documentId,
  t,
  onRename,
}: DocumentTabMenuProps): MenuRowSpec[] {
  const document = documentOf(documentId)
  const level = document?.kind === 'level'
  // A document held in another file (an image a model carries) has no file of its own to rename
  // or to trash: that file is another's.
  const carried =
    document !== null && documentFileOf(document.kind, document.path) !== document.path
  const character = document?.kind === 'character' ? document.path : null
  const view = character === null ? null : characterViewOf(character)
  // Nothing to play: no row, as the tab's own tool leaves its bar.
  const animates = view !== null && !animationWaitsOn(view)

  return [
    ...(character && animates
      ? [
          closingRow(
            {
              key: 'animation',
              label: t('character.window.open'),
              icon: mdiRun,
              tip: HINT_RIGHT(t('character.window.openHint')),
            },
            () => void runAction('character.openAnimation', { model: character }, 'ui'),
          ),
        ]
      : []),
    closingRow(
      {
        key: 'rename',
        label: t('documents.rename'),
        icon: mdiRenameOutline,
        tip: HINT_RIGHT(t(carried ? 'documents.renameModelImage' : 'documents.renameHint')),
        disabled: !document || carried,
      },
      onRename,
    ),
    closingRow(
      {
        key: 'close',
        label: t('documents.close'),
        icon: mdiClose,
        tip: HINT_RIGHT(t('documents.closeHint')),
      },
      () => closeTab(documentId),
    ),
    closingRow(
      {
        key: 'closeOthers',
        label: t('documents.closeOthers'),
        icon: mdiCloseBoxMultipleOutline,
        tip: HINT_RIGHT(t('documents.closeOthersHint')),
        disabled: openDocumentIds().length < 2,
      },
      () =>
        void closeOthers(documentId).catch(error =>
          writeLog('error', 'documents', `Tabs could not be closed: ${messageOf(error)}`),
        ),
    ),
    closingRow(
      {
        key: 'delete',
        label: t('documents.delete'),
        icon: mdiTrashCanOutline,
        // The open level is the one file the project refuses to delete: say why, not what.
        tip: HINT_RIGHT(
          t(
            level
              ? 'documents.deleteOpenLevel'
              : carried
                ? 'documents.deleteModelImage'
                : 'documents.deleteHint',
          ),
        ),
        disabled: !document || level || carried,
      },
      () => {
        if (!document) return
        // A model is its folder: its manifest alone would leave a broken compile behind.
        void deleteEntries([character ? modelFolderOfManifest(document.path) : document.path])
      },
    ),
  ]
}

/**
 * The other tabs, one after another rather than all at once: each may ask about unsaved work,
 * and three dialogs stacked on top of each other is not a question anyone can answer. A cancel
 * stops the run — the user said no to closing, not to this one tab.
 */
async function closeOthers(keptId: string): Promise<void> {
  for (const id of openDocumentIds()) {
    if (id === keptId) continue
    if (!(await closeTabAsking(id))) return
  }
}

/**
 * The name typed on a tab, given to its file by the Content Browser's own rule
 * (`renamedFileName`), so one file is not named two ways.
 */
export async function renameDocument(documentId: string, typed: string): Promise<void> {
  const document = documentOf(documentId)
  if (!document || documentFileOf(document.kind, document.path) !== document.path) return
  // A character's tab holds the compile's manifest, which the engine finds by name: it is the
  // model that is renamed, its folder.
  const model = document.kind === 'character'
  const path = model ? modelFolderOfManifest(document.path) : document.path
  const renamed = renamedFileName(basename(path), model ? 'folder' : assetKindOf(path), typed)
  if (renamed === null) return
  // The tab follows its file, with what it holds (`followMoves`), as the level's does.
  await runAction('files.move', { from: path, to: joinPath(dirname(path), renamed) }, 'ui')
}
