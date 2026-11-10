import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { markOf } from '@/core/history'
import { openDocument } from '@/features/shell/documents'
import { at, createActor, IDENTITY } from '@/model/factory'
import { actorsById, subtreeIds } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import {
  isPawnPath,
  PAWN_EXTENSION,
  PAWN_FORMAT,
  PAWN_VERSION,
  pawnFileOf,
  pawnText,
  PAWNS_FOLDER,
  splitStart,
} from '@/model/pawn'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import {
  editedPieceFile,
  levelDocumentState,
  markLevelDocumentSaved,
  pawnDocumentKey,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { openPawnScene, writingPawn } from './pawnScene'

/**
 * Pawns as agents drive them: files of the project (`.pawn.json`), each what the player plays,
 * opened in a tab of its own and edited there with the scene's own actions, as a model open as a
 * scene is.
 */

const PAWN_HINT = `A pawn is a ${PAWN_EXTENSION} (JSON): { format: "${PAWN_FORMAT}", version: ${PAWN_VERSION}, name, actors }, the actors as a scene's (level.find answers them while its tab is in front), its root first: the body that moves — a group at a character's feet, a dynamic mesh for a vehicle — then what it carries: a character's bodyCapsule (its size: character { capsuleHeight, capsuleRadius }) with its model under it, a springArm (character { armLength, armOffset, armCollision, armProbeRadius, armLagSpeed, armLagMaxDistance }, inheritPitch) with its Camera at its socket, scripts as components. A scene spawns it at the Player Start it begins at.`

/** Where an empty pawn's arm hangs: at a standing body's eyes, 1.6 m up. */
const ARM_AT = at([0, 1.6, 0])

/** An empty pawn named `name`: its root, carrying a capsule, and a spring arm with its camera. */
function emptyPawnActors(name: string): Actor[] {
  const root = createActor('group', { name })
  const capsule = { ...createActor('bodyCapsule', { name: 'Capsule' }), parentId: root.id }
  const arm = {
    ...createActor('springArm', { name: 'SpringArm' }),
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
 * origin: a pawn stands where the Player Start it spawns at stands. A Player Start gives what it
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
  if (from.kind === 'playerStart') return splitStart(from, under, from.name).pawn.actors
  return [{ ...from, transform: { ...from.transform, position: [0, 0, 0] } }, ...under]
}

const OPEN: ActionDef = defineAction({
  name: 'pawn.open',
  title: 'actions.pawn.open',
  description: `Opens a pawn in a tab of its own, edited with the scene's own actions while its tab is in front (level.find, level.select, level.updateActor, level.addActor, level.addComponent, level.undo…), each pawn with its own undo history; pawn.save writes it back. ${PAWN_HINT} Returns path.`,
  input: z.object({
    path: z
      .string()
      .min(1)
      .describe(`The pawn's ${PAWN_EXTENSION}, e.g. "${PAWNS_FOLDER}/Hero${PAWN_EXTENSION}"`),
  }),
  risk: 'read',
  unavailable: noProject,
  run: async ({ path }) => {
    if (!isPawnPath(path)) throw new Error(`${path} is no pawn: a pawn is a ${PAWN_EXTENSION}`)
    openDocument('pawn', path)
    await openPawnScene(path)
    return { path }
  },
})

const SAVE: ActionDef = defineAction({
  name: 'pawn.save',
  title: 'actions.pawn.save',
  description: `Writes a pawn open in its tab (pawn.open) back into its file, as ⌘S on its tab does: its actors as they stand, its root first. path is the pawn's file, the pawn whose tab is in front when left out. Refused for a pawn left with no actor. Returns path.`,
  input: z.object({
    path: z.string().optional().describe('The pawn’s file; the pawn in front when left out'),
  }),
  risk: 'files',
  unavailable: noProject,
  run: async ({ path }) => {
    const file = path ?? editedPieceFile(useLevelStore.getState(), 'pawn')
    if (!file) throw new Error('No pawn is open in front: name its path, or pawn.open it')
    const key = pawnDocumentKey(file)
    const state = levelDocumentState(key)
    if (!state?.level) throw new Error(`${file} is not open: pawn.open opens it`)
    const { level } = state
    if (level.actors.length === 0)
      throw new Error(`${file} holds no actor: a pawn holds at least its root`)
    const mark = markOf(state.history)
    const pawn = pawnFileOf(level.name, level.actors)
    await writingPawn(file, () => projectFs().write(file, pawnText(pawn)))
    markLevelDocumentSaved(key, level, mark)
    return { path: file }
  },
})

const CREATE: ActionDef = defineAction({
  name: 'pawn.create',
  title: 'actions.pawn.create',
  description: `Creates a pawn in <name>${PAWN_EXTENSION} of the pawns role's folder (${PAWNS_FOLDER} by default, found by its role marker, laid down if missing) or of folder, then opens it in its tab. from: an actor of the open scene, written with everything under it, its root brought to the origin (the scene is left as it is); without it, an empty pawn: a root group named after the pawn carrying a Capsule (bodyCapsule, 0.9 m up, the engine's size) and a SpringArm (springArm 1.6 m up, 4 m long) with a Camera at its socket (main false). Refused when the name is taken. ${PAWN_HINT} Returns path.`,
  input: z.object({
    name: z.string().min(1).describe('File name without extension, e.g. "Hero"'),
    from: z
      .string()
      .optional()
      .describe('Id of an actor of the open scene: it and every actor under it become the pawn'),
    folder: z.string().optional().describe('Project folder; the pawns folder when left out'),
  }),
  risk: 'files',
  unavailable: noProject,
  run: async ({ name, from, folder }) => {
    const actors = from === undefined ? emptyPawnActors(name) : sceneActorsFrom(from)
    const path = await newDocumentPath({
      name,
      stem: name,
      folder: await writeFolderFor('pawns', folder),
      extension: PAWN_EXTENSION,
    })
    await making(path, () => projectFs().write(path, pawnText(pawnFileOf(name, actors))))
    openDocument('pawn', path)
    await openPawnScene(path)
    return { path }
  },
})

export const PAWN_ACTIONS: ActionDef[] = [OPEN, SAVE, CREATE]
