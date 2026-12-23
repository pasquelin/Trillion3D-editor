import { z } from 'zod'
import { inBatches } from '@shared/collections'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { downloadBytes } from '@/features/content/bytes'
import { zipFiles } from '@/features/content/zip'
import { formatBytes } from '@/helpers/format'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { noProject, useProjectStore } from '@/stores/project'
import { handleFileSystem } from '@/vfs/handleFs'
import { COMPILE_ACTIONS } from '@/features/compile/actions'
import type { GameBuild } from './buildGame'
import { buildAfterCompiles } from './compilesBeforeExport'
import { SCENE_EXPORT_ACTIONS } from './sceneActions'
import { settleUnsavedBeforeExport, UnsavedAnswer } from './unsaved'

/** The open project as a game anyone can play in a browser, with no editor around it. */

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: 'readwrite'
    id?: string
  }) => Promise<FileSystemDirectoryHandle>
}

// Chromium only: `showDirectoryPicker` is absent from lib.dom and from other browsers.
const folderPicker = () => (window as PickerWindow).showDirectoryPicker

const sizeOf = (bytes: number) => formatBytes(bytes, unit => i18n.t(`units.${unit}`), i18n.language)

const gameName = () => safeFileName(useProjectStore.getState().project?.name ?? 'Game')

/** A game's files written side by side, as a compile writes its pages (`compile/jobs.ts`). */
const WRITES_AT_ONCE = 6

/** The build (the script compiler) is fetched with the first export. */
const builder = () => import('./buildGame')

/** What the export's answer notes: of the wait for the compiles, then of the build. */
function answerNotes(waited: { notes?: string[] }, build: GameBuild): { notes?: string[] } {
  const notes = [...(waited.notes ?? []), ...build.notes]
  return notes.length > 0 ? { notes } : {}
}

const GAME_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'export.game',
    title: 'actions.export.game',
    description:
      'Exports the open project as a playable web game: one zip <project>-web.zip holding index.html, the engine (less the files only the modules the project switched off ask: the physics off leaves out its worker and WebAssembly; an engine built without its list of those files, engine/modules.json, is carried whole, which notes says), the game runtime, the project content and every script compiled to JavaScript. Unzipped and served over HTTP (npx serve .), it plays in any WebGPU browser. download false only builds and checks it: a script that does not compile refuses the export with its file and line. Every compile still running of a model a scene names — a save that recompiled a model, compile.rebuild, the models a scene prepares, those it is still starting — is waited for first, so the game packs each model as it ends; a model a scene names whose latest compile failed or was cancelled (its bridge gone included) refuses the export, named with why — compile.rebuild it. A scene’s HLOD build is waited for only while it writes its files: still computing, the game takes its last finished HLOD, which notes says, and the build writes nothing while the game is packed. A model compile waiting its turn behind an HLOD build that computes (the page compiles one at a time, and the build may take half an hour) refuses the export: compile.wait the build, or compile.cancel it. The export reads the saved files: while a document (scene, interface, script, control map, animation graph, sequence, material, particle system, data table, sound) holds unsaved work it is refused with their list, unless saveFirst (save them, as ⌘S does) or ignoreUnsaved (export what is saved). A compressed sound (.mp3, .ogg, .m4a, .flac) cannot be written back: saveFirst writes its edits as a new "<name> (edited).wav" beside it, and the game still plays the original wherever it is named. Returns the zip name, its size and what it holds.',
    input: UnsavedAnswer.extend({
      download: z.boolean().default(true).describe('Hand the zip to the browser as a download'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ download, ...unsaved }, source) => {
      if (!(await settleUnsavedBeforeExport(source, unsaved))) return { cancelled: true }
      const { buildGame } = await builder()
      const { built: build, waited } = await buildAfterCompiles(buildGame)
      const bytes = await zipFiles(build.files)
      const file = `${gameName()}-web.zip`
      if (download) downloadBytes(bytes, file, 'application/zip')
      writeLog(
        'info',
        'export',
        i18n.t('export.done', { file, files: build.files.size, size: sizeOf(bytes.byteLength) }),
      )
      return {
        file,
        bytes: bytes.byteLength,
        downloaded: download,
        files: build.files.size,
        runtimeFiles: build.runtime,
        contentFiles: build.content,
        scripts: build.scripts,
        ...answerNotes(waited, build),
      }
    },
  }),
  defineAction({
    name: 'export.gameToFolder',
    title: 'actions.export.gameToFolder',
    description:
      'Writes the same playable web game as export.game into a folder of the disk the person picks (files of the same name are replaced), unsaved documents settled as export.game settles them. Needs a click in the editor: not callable by an agent alone; agents use export.game.',
    input: UnsavedAnswer,
    risk: 'files',
    unavailable: () =>
      noProject() ??
      (folderPicker()
        ? null
        : 'This browser cannot write to a folder of the disk (use Chrome or Edge)'),
    run: async (unsaved, source) => {
      const picker = folderPicker()
      if (!picker)
        throw new Error('This browser cannot write to a folder of the disk (use Chrome or Edge)')
      // Asked before the picker: the answer's click is the activation the picker then needs.
      if (!(await settleUnsavedBeforeExport(source, unsaved))) return { cancelled: true }
      // The picker first: it needs the click's activation, which a long build would outlive.
      const folder = await picker({ mode: 'readwrite', id: 'trillion3d-export' })
      const { buildGame } = await builder()
      const { built: build, waited } = await buildAfterCompiles(buildGame)
      const target = handleFileSystem(folder, 'folder')
      await inBatches([...build.files], WRITES_AT_ONCE, ([path, bytes]) =>
        target.write(path, bytes),
      )
      writeLog(
        'info',
        'export',
        i18n.t('export.doneFolder', { folder: folder.name, files: build.files.size }),
      )
      return {
        folder: folder.name,
        files: build.files.size,
        scripts: build.scripts,
        ...answerNotes(waited, build),
      }
    },
  }),
]

/** The Build family: the web export, the scene as glTF, and model compiling (`features/compile`). */
export const EXPORT_ACTIONS: ActionDef[] = [
  ...GAME_ACTIONS,
  ...SCENE_EXPORT_ACTIONS,
  ...COMPILE_ACTIONS,
]
