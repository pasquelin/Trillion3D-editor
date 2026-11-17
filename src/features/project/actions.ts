import { z } from 'zod'
import { GameModePatch } from '@/model/gameMode'
import { moduleOfGameMode } from '@/model/kindModules'
import { DEFAULT_PLAYER_MODE, SequencePlaySettings } from '@/model/level'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { KEPT, LeavingAnswer, settleLeaving } from '@/features/shell/Document/unsavedDocuments'
import {
  closeProject,
  createProject,
  deleteProject,
  forgetProject,
  knownProject,
  listProjects,
  openFolder,
  openProject,
  renameProject,
  updateProject,
} from '@/project/projects'
import { isDocumentDirty, SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
import { noProject, openProjectId, useProjectStore } from '@/stores/project'
import { TEMPLATES } from '@/templates/templates'
import { canPickFolder } from '@/vfs/handleFs'
import { englishReady, i18n } from '@/i18n/i18n'

/** Projects: list, create from a template, open, close, rename, forget, delete. */

const needsGesture = () =>
  canPickFolder() ? null : 'This browser cannot open folders of the disk (use Chrome or Edge)'

/** Said by every action that replaces the open project. */
const LEAVES =
  'Every document holding unsaved work (scene, interface, script…) is settled first: a person is asked, an agent passes saveFirst or discardUnsaved, or is refused with their list.'

export const PROJECT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'project.list',
    title: 'actions.project.list',
    description:
      'Lists the projects this browser knows: id, name, storage (opfs = browser storage, folder = a folder of the disk) and when each was last opened.',
    input: z.object({}),
    risk: 'read',
    run: async () =>
      (await listProjects()).map(({ id, name, storage, opened, created }) => ({
        id,
        name,
        storage,
        opened,
        created,
      })),
  }),
  defineAction({
    name: 'project.templates',
    title: 'actions.project.templates',
    description: 'Lists the templates a new project can start from, with what each contains.',
    input: z.object({}),
    risk: 'read',
    run: async () => {
      await englishReady()
      return TEMPLATES.map(t => ({
        id: t.id,
        title: i18n.t(t.title, { lng: 'en' }),
        description: i18n.t(t.description, { lng: 'en' }),
      }))
    },
  }),
  defineAction({
    name: 'project.create',
    title: 'actions.project.create',
    description: `Creates a project from a template (see project.templates) in the browser storage and opens it with its start scene. storage "folder" asks the user to pick a folder and only works from a click in the editor. ${LEAVES}`,
    input: LeavingAnswer.extend({
      name: z.string().min(1),
      template: z.string().default('basic'),
      storage: z.enum(['opfs', 'folder']).default('opfs'),
    }),
    risk: 'files',
    run: async ({ name, template, storage, ...answer }, source) => {
      const project = await createProject({ name, template, storage }, () =>
        settleLeaving(source, answer),
      )
      return project ? { id: project.id, name: project.name, startLevel: project.startLevel } : KEPT
    },
  }),
  defineAction({
    name: 'project.open',
    title: 'actions.project.open',
    description: `Opens a known project by id (see project.list) and its start scene. ${LEAVES}`,
    input: LeavingAnswer.extend({ id: z.string() }),
    risk: 'files',
    run: async ({ id, ...answer }, source) => {
      const project = await openProject(id, () => settleLeaving(source, answer))
      return project ? { id: project.id, name: project.name, startLevel: project.startLevel } : KEPT
    },
  }),
  defineAction({
    name: 'project.openFolder',
    title: 'actions.project.openFolder',
    description: `Asks the user to pick a project folder of the disk and opens it. Needs a click in the editor: not callable by an agent alone. ${LEAVES}`,
    input: LeavingAnswer,
    risk: 'files',
    unavailable: needsGesture,
    run: async (answer, source) => {
      const project = await openFolder(() => settleLeaving(source, answer))
      return project ? { id: project.id, name: project.name } : KEPT
    },
  }),
  defineAction({
    name: 'project.info',
    title: 'actions.project.info',
    description:
      'Describes the open project: id, name, description, start scene, where it is stored, and the open scene.',
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: () => {
      const { project, record } = useProjectStore.getState()
      // The scene's, edited or waiting behind a model open as a scene.
      const levelState = useLevelStore.getState()
      return {
        ...project,
        storage: record?.storage,
        openLevel: scenePathOf(levelState),
        unsaved: isDocumentDirty(levelState, SCENE_DOCUMENT),
      }
    },
  }),
  defineAction({
    name: 'project.update',
    title: 'actions.project.update',
    description: `Renames the open project, or changes its description, the scene the game starts on (startLevel: a project path to a .scene.json), its game mode (game: what every scene plays with unless it holds its own, as level.updateSettings sets it — player { avatar the avatar file every scene plays (Avatars/<Name>.avatar.json, spawned at the Player Start a scene begins at; avatar.create makes one), mode firstPerson, thirdPerson or topDown, character the engine's character fields by name (engine.schema objects=character: walkSpeed, jumpSpeed, jumpMaxCount, eyeHeight, capsuleHeight, minPitch, lookSpeed, headBob, canCrouch…; the arm's and the capsule's are the avatar's parts), each in the engine's units, radians for an angle, turnSpeed the degrees a second the body turns }, gui the .ui.json interfaces shown from the start, controls the player's .input.json control map, startSequence the Level Sequence the game plays once as it begins, on whichever scene — not at each scene nor when one starts again —, right after the Sequence Players starting with that scene, its cuts over theirs: { sequence: a .seq.json project path or file name, and the settings game.playSequence takes (${Object.keys(SequencePlaySettings.shape).join(', ')}), each merged on its own }; merged, a field given null back to its default: ${DEFAULT_PLAYER_MODE}, the engine's own character fields, no interface, the built-in keys, no start sequence), the scene the editor opens the project on (editor.startLevel; null for the last one opened in this browser) or its autosave (editor.autosaveSeconds: the period at which the open scene is saved, 0 for never; Settings › General › Autosave sets 30).`,
    input: z.object({
      name: z.string().min(1).optional(),
      description: z.string().optional(),
      startLevel: z.string().optional(),
      game: GameModePatch.optional(),
      editor: z
        .object({
          autosaveSeconds: z.number().min(0).optional(),
          startLevel: z.string().nullable().optional(),
        })
        .optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    // A game mode field of a module the project switched off (the start sequence) is refused.
    module: ({ game }) => Object.keys(game ?? {}).map(moduleOfGameMode),
    // Merged over the file, not over what the store held: two changes made together both land.
    run: patch => updateProject(patch),
  }),
  defineAction({
    name: 'project.close',
    title: 'actions.project.close',
    description: `Closes the open project and shows the project browser. ${LEAVES}`,
    input: LeavingAnswer,
    risk: 'files',
    unavailable: noProject,
    run: async (answer, source) => {
      if (!(await settleLeaving(source, answer))) return KEPT
      closeProject()
    },
  }),
  defineAction({
    name: 'project.rename',
    title: 'actions.project.rename',
    description:
      'Renames a known project by id (see project.list), open or not: the name the list, the header and its .project.json show. Only the name: a project in the browser storage is filed under its id, and a folder of the disk keeps its folder name. The open project is renamed in place: nothing is closed, no unsaved work is touched. A folder project that is not open may need the browser’s permission to its folder, which only a click in the editor gives. Refuses an unknown id, an empty name, or a folder the browser no longer reaches.',
    input: z.object({ id: z.string(), name: z.string().min(1) }),
    risk: 'files',
    run: async ({ id, name }) => {
      const renamed = await renameProject(id, name)
      return { id: renamed.id, name: renamed.name, storage: renamed.storage }
    },
  }),
  defineAction({
    name: 'project.forget',
    title: 'actions.project.forget',
    description:
      'Removes a project that is a folder of the disk (storage folder) from the list of known projects. Its folder and files stay untouched, and project.openFolder on that folder puts it back. The open project stays open. Refuses a project stored in the browser (storage opfs): no folder could find it again, so use project.delete.',
    input: z.object({ id: z.string() }),
    risk: 'files',
    run: async ({ id }) => {
      const forgotten = await forgetProject(id)
      return { forgotten: forgotten.id }
    },
  }),
  defineAction({
    name: 'project.delete',
    title: 'actions.project.delete',
    description: `Erases a project stored in the browser (storage opfs) and all its files for good: no .trash/, no undo, so confirm with the user first (the editor’s own Delete row asks them). Refuses a folder of the disk (storage folder): the editor never erases one; project.forget removes it from the list. The open project is closed first: ${LEAVES}`,
    input: LeavingAnswer.extend({ id: z.string() }),
    risk: 'destructive',
    run: async ({ id, ...answer }, source) => {
      const record = await knownProject(id)
      if (record.storage === 'folder')
        throw new Error(
          `${record.name} is a folder of the disk: the editor never erases one. project.forget removes it from the list and leaves its files.`,
        )
      const open = openProjectId() === id
      if (open && !(await settleLeaving(source, answer))) return KEPT
      await deleteProject(record)
      return { deleted: id }
    },
  }),
]
