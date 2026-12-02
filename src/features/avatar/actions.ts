import { z } from 'zod'
import { folderField } from '@shared/domain/folderRole'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { openLoadedDocument } from '@/features/shell/documents'
import { at, createActor, IDENTITY } from '@/model/factory'
import { actorsById, subtreeIds } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import {
  isAvatarPath,
  AVATAR_EXTENSION,
  AVATAR_FORMAT,
  AVATAR_VERSION,
  avatarFileOf,
  avatarText,
  AVATARS_FOLDER,
  splitStart,
} from '@/model/avatar'
import { createFromTemplate, writeText } from '@/project/createFromTemplate'
import {
  editedPieceFile,
  levelDocumentState,
  avatarDocumentKey,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { avatarScenes } from './avatarScene'

/**
 * Avatars as agents drive them: files of the project (`.avatar.json`), each what the player plays,
 * opened in a tab of its own and edited there with the scene's own actions, as a model open as a
 * scene is.
 */

const AVATAR_HINT = `An avatar is a ${AVATAR_EXTENSION} (JSON): { format: "${AVATAR_FORMAT}", version: ${AVATAR_VERSION}, name, actors }, the actors as a scene's (level.find answers them while its tab is in front), its root first: the body that moves — a group at a character's feet, a dynamic mesh for a vehicle — then what it carries: a character's bodyCapsule (its size: character { capsuleHeight, capsuleRadius }) with its model under it, an armCamera (character: the arm's engine fields, by name (engine.schema objects=character, arm…; level.actorSchema)) hung where it stands, its Camera at its socket, scripts as components. A scene spawns it at the Player Start it begins at.`

/** Where an empty avatar's arm hangs: at a standing body's eyes, 1.6 m up. */
const ARM_AT = at([0, 1.6, 0])

/** An empty avatar named `name`: its root, carrying a capsule, and an arm camera with its camera. */
function emptyAvatarActors(name: string): Actor[] {
  const root = createActor('group', { name })
  const capsule = { ...createActor('bodyCapsule', { name: 'Capsule' }), parentId: root.id }
  const arm = {
    ...createActor('armCamera', { name: 'ArmCamera' }),
    parentId: root.id,
    transform: ARM_AT,
  }
  const camera = {
    ...createActor('camera', { name: 'Camera' }),
    parentId: arm.id,
    transform: IDENTITY,
  }
  return [root, capsule, arm, camera]
}

/**
 * The actor `id` of the open scene and everything under it, its root first and brought to the
 * origin: an avatar stands where the Player Start it spawns at stands. A Player Start gives what it
 * holds, its root a group carrying its scripts (`splitStart`): the start stays the scene's mark.
 */
function sceneActorsFrom(id: string): Actor[] {
  const scene = levelDocumentState(SCENE_DOCUMENT)?.level
  if (!scene) throw new Error('No scene is open; call level.open')
  const byId = actorsById(scene)
  const from = byId.get(id)
  if (!from) throw new Error(`No actor with id ${id} in the scene. Call level.find.`)
  const under = subtreeIds(scene, id)
    .slice(1)
    .flatMap(one => byId.get(one) ?? [])
  if (from.kind === 'playerStart') return splitStart(from, under, from.name).avatar.actors
  return [{ ...from, transform: { ...from.transform, position: [0, 0, 0] } }, ...under]
}

const OPEN: ActionDef = defineAction({
  name: 'avatar.open',
  title: 'actions.avatar.open',
  description: `Opens an avatar in a tab of its own, edited with the scene's own actions while its tab is in front (level.find, level.select, level.updateActor, level.addActor, level.addComponent, level.undo…), each avatar with its own undo history; avatar.save writes it back. ${AVATAR_HINT} Returns path.`,
  input: z.object({
    path: z
      .string()
      .min(1)
      .describe(
        `The avatar's ${AVATAR_EXTENSION}, e.g. "${AVATARS_FOLDER}/Hero${AVATAR_EXTENSION}"`,
      ),
  }),
  risk: 'read',
  unavailable: noProject,
  run: async ({ path }) => {
    if (!isAvatarPath(path))
      throw new Error(`${path} is no avatar: an avatar is a ${AVATAR_EXTENSION}`)
    await openLoadedDocument('avatar', path, () => avatarScenes.open(path))
    return { path }
  },
})

const SAVE: ActionDef = defineAction({
  name: 'avatar.save',
  title: 'actions.avatar.save',
  description: `Writes an avatar open in its tab (avatar.open) back into its file, as ⌘S on its tab does: its actors as they stand, its root first. path is the avatar's file, the avatar whose tab is in front when left out. Refused for an avatar left with no actor. Returns path.`,
  input: z.object({
    path: z.string().optional().describe('The avatar’s file; the avatar in front when left out'),
  }),
  risk: 'files',
  unavailable: noProject,
  run: async ({ path }) => {
    const file = path ?? editedPieceFile(useLevelStore.getState(), 'avatar')
    if (!file) throw new Error('No avatar is open in front: name its path, or avatar.open it')
    const key = avatarDocumentKey(file)
    if (!levelDocumentState(key)?.level)
      throw new Error(`${file} is not open: avatar.open opens it`)
    await avatarScenes.save(file, held => {
      if (held.actors.length === 0)
        throw new Error(`${file} holds no actor: an avatar holds at least its root`)
      return projectFs().write(file, avatarText(avatarFileOf(held.name, held.actors)))
    })
    return { path: file }
  },
})

const CREATE: ActionDef = defineAction({
  name: 'avatar.create',
  title: 'actions.avatar.create',
  description: `Creates an avatar in <name>${AVATAR_EXTENSION} of the avatars role's folder (${AVATARS_FOLDER} by default, found by its role marker, laid down if missing) or of folder, then opens it in its tab. from: an actor of the open scene, written with everything under it, its root brought to the origin (the scene is left as it is); without it, an empty avatar: a root group named after the avatar carrying a Capsule (bodyCapsule, 0.9 m up, the engine's size) and an ArmCamera (armCamera 1.6 m up, 4 m long) with a Camera at its socket (main false). Refused when the name is taken. ${AVATAR_HINT} Returns path.`,
  input: z.object({
    name: z.string().min(1).describe('File name without extension, e.g. "Hero"'),
    from: z
      .string()
      .optional()
      .describe('Id of an actor of the open scene: it and every actor under it become the avatar'),
    folder: folderField('avatars'),
  }),
  risk: 'files',
  unavailable: noProject,
  run: async ({ name, from, folder }) => {
    const actors = from === undefined ? emptyAvatarActors(name) : sceneActorsFrom(from)
    const { path } = await createFromTemplate({
      role: 'avatars',
      extension: AVATAR_EXTENSION,
      stem: name,
      name,
      folder,
      value: avatarText(avatarFileOf(name, actors)),
      create: writeText,
    })
    await openLoadedDocument('avatar', path, () => avatarScenes.open(path))
    return { path }
  },
})

export const AVATAR_ACTIONS: ActionDef[] = [OPEN, SAVE, CREATE]
