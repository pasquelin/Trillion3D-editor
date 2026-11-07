import {
  mdiFolderOpenOutline,
  mdiPlaylistRemove,
  mdiRenameOutline,
  mdiTrashCanOutline,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { askConfirm } from '@/features/shell/dialogStore'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { ProjectRecord } from '@/stores/project'

/**
 * The browser's files, and only once the person has said so. `project.delete` asks nothing, the
 * wire can call it; the question is the row's, as ADS's `askThenTrash` asks before its `trash`.
 * A refused question leaves the project where it is.
 */
async function askThenDelete(t: TFunction, project: ProjectRecord): Promise<void> {
  const title = t('project.deleteTitle', { name: project.name })
  if (!(await askConfirm(title, t('project.deleteBrowser'), t('common.delete'), true))) return
  act('project.delete', { id: project.id }, 'menu')
}

/**
 * What can be done to a known project without opening it, as rows: ADS's, less « reveal », which
 * a browser has no file manager for, plus « open », which ADS's list does on a click alone.
 *
 * Each storage refuses one row, and says why rather than dropping it: a project of the browser
 * cannot be forgotten, since no folder could find it again, and a folder of the disk is never
 * erased by the editor. The menu keeps its shape whichever project it is opened on.
 *
 * `onRename` is optional so the menu can be offered where no field can open, as in ADS.
 */
export function projectMenuRows(
  t: TFunction,
  project: ProjectRecord,
  current: boolean,
  onRename?: () => void,
): MenuRowSpec[] {
  const inBrowser = project.storage === 'opfs'
  return [
    closingRow(
      {
        key: 'open',
        label: t('home.projects.open'),
        icon: mdiFolderOpenOutline,
        // The open one is a no-op, so it must not be the row that promises to replace it.
        disabled: current,
        tip: HINT_RIGHT(t(current ? 'project.currentHint' : 'project.useHint')),
      },
      () => act('project.open', { id: project.id }, 'menu'),
    ),
    closingRow(
      {
        key: 'rename',
        label: t('home.projects.rename'),
        icon: mdiRenameOutline,
        disabled: onRename === undefined,
        tip: HINT_RIGHT(t('home.projects.renameHint')),
      },
      () => onRename?.(),
    ),
    closingRow(
      {
        key: 'forget',
        label: t('home.projects.forget'),
        icon: mdiPlaylistRemove,
        disabled: inBrowser,
        tip: HINT_RIGHT(
          t(inBrowser ? 'home.projects.forgetBrowserHint' : 'home.projects.forgetHint'),
        ),
      },
      () => act('project.forget', { id: project.id }, 'menu'),
    ),
    // Closed BEFORE the question, as ADS's: a menu left standing under a modal question hangs
    // there for as long as nobody answers.
    closingRow(
      {
        key: 'delete',
        label: t('common.delete'),
        icon: mdiTrashCanOutline,
        disabled: !inBrowser,
        tip: HINT_RIGHT(t(inBrowser ? 'project.deleteHint' : 'home.projects.deleteFolderHint')),
      },
      () => void askThenDelete(t, project),
    ),
  ]
}
