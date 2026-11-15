import { act, allActions } from '@/core/actions/registry'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { pickAndImportFiles, pickAndImportProjectZip } from '@/features/content/importFiles'
import { placeChosenPicture } from '@/features/image/placeActions'
import { frontPathOf } from './documents'
import { i18n } from '@/i18n/i18n'
import { listProjects } from '@/project/projects'
import { canPickFolder } from '@/vfs/handleFs'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import {
  askExtendMargins,
  askText,
  showInfo,
  showModules,
  showProjectBrowser,
  showSettings,
} from './dialogStore'
import { resetLayout } from './panels'

/**
 * Menu entries that need a person in front of the screen first: a name to type, a file to pick,
 * a question to answer. Each one ends in an action, so what it does is still an action.
 */

const t = (key: string) => i18n.t(key)

/**
 * Opening a project: a choice among the projects listed, in their window; with none listed, a
 * folder of the disk — the only other place a project lives —, rather than a window asking again.
 */
async function openProject(): Promise<void> {
  const listed = await listProjects()
  if (listed.length > 0 || !canPickFolder()) return showProjectBrowser()
  act('project.openFolder', {}, 'menu')
}

export const COMMANDS = {
  // ADS's File › New… and New project…: the one « Nouveau document » window, on what the screen
  // in front makes or on the project's own section.
  newDocument: () => void createDocumentOfKind(null),
  newProject: () => void createDocumentOfKind('project'),
  openProject: () => void openProject(),
  importProject: () => void pickAndImportProjectZip(),
  closeProject: () => act('project.close', {}, 'menu'),
  saveLevelAs: async () => {
    const current = useLevelStore.getState().level?.name ?? 'Scene'
    const name = await askText(
      t('project.saveAsTitle'),
      t('project.levelName'),
      `${current} copy`,
      t('common.save'),
    )
    if (name) act('level.saveAs', { name }, 'menu')
  },
  importAssets: () => void pickAndImportFiles(),
  // A picture of the project chosen in the picker, placed as a layer of the picture in front.
  placeImage: () => void placeChosenPicture(),
  // Image › AI › Extend: its margins asked, then the edit prepared on the picture in front.
  aiExtend: async () => {
    const path = frontPathOf('image')
    const margins = path && (await askExtendMargins(path))
    if (path && margins) act('image.prepareAiEdit', { path, edit: 'extend', margins }, 'menu')
  },
  resetLayout,
  projectSettings: () => void showSettings(),
  modules: () => void showModules(),
  about: () => void showInfo('about'),
  licences: () => void showInfo('licences'),
  // The settings section ADS gives its own way in; the status bar's AI indicator opens it too.
  mcpSetup: () => void showSettings('mcp'),
  shortcuts: () => void showSettings('shortcuts'),
  copyActions: async () => {
    const text = allActions()
      .map(a => `${a.name} [${a.risk}] — ${a.description}`)
      .join('\n')
    await navigator.clipboard.writeText(text)
    writeLog('info', 'editor', `${allActions().length} actions copied`)
  },
} satisfies Record<string, () => unknown>

export type CommandId = keyof typeof COMMANDS
