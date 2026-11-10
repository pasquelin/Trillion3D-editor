import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { showFileInfo } from '@/features/shell/dialogStore'
import { revealPanel } from '@/features/shell/panels'
import { gameModeOf } from '@/model/gameMode'
import { actorById } from '@/model/hierarchy'
import type { Actor, Level } from '@/model/level'
import { spawnedPawnFile } from '@/model/pawn'
import { assetOf, projectAssetsNow, type ProjectAssets } from '@/project/references'
import { actorsAsked, noLevel, requireLevel, selectActors, useLevelStore } from '@/stores/level'
import { noProject, openGameMode, projectFs } from '@/stores/project'
import { dirname, normalizePath } from '@/vfs/types'
import { browseFolder, selectEntries } from './contentStore'
import { actorAssets, fileInfoOf } from './fileInfo'

/**
 * Who uses what: a file's information (ADS's « Informations », its references both ways and its
 * Size Map), the assets of the selected actors shown in the Content Browser (Ctrl+B), and the
 * actors that use an asset selected.
 */

/** The project's assets, models as one each — what a cited string is matched against. */
const assetsNow = () => projectAssetsNow(projectFs())

/**
 * The files an actor is made of, as the strings it stores name them; a Player Start's, the pawn
 * the scene spawns there — what the start shows, as a model actor shows its model.
 */
function usedBy(assets: ProjectAssets, level: Level, actor: Actor | undefined): string[] {
  const pawn =
    actor?.kind === 'playerStart'
      ? spawnedPawnFile(gameModeOf(openGameMode(), level.settings).player)
      : undefined
  return actorAssets(assets, pawn ? [actor, pawn] : actor)
}

/** An action's `unavailable` when it needs a selected actor. */
const noSelection = (): string | null =>
  noLevel() ?? (useLevelStore.getState().selection.length ? null : 'No actor is selected')

export const REFERENCE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'files.info',
    title: 'actions.files.info',
    description:
      "Everything the editor knows about one project file or folder (the Content Browser's « Informations » window): name, kind (file or folder), type (scene, image, model, material, script…), size in bytes, modified time; for a file, usedBy (the documents that store its path: scenes, interfaces, materials, scripts' quoted literals, the project manifest — the open scene as edited, unsaved changes included) document (whether it is an editor document, the only kind of file that cites) and uses (the project files it cites), and totalBytes (its size plus everything it uses, through what that uses: the Size Map's total). A compiled model is one asset: any path inside its folder answers for the folder. Check usedBy before moving or deleting a file. show: true also opens the window for the user. Changes no file.",
    input: z.object({
      path: z.string().min(1).describe('Project path, e.g. "Images/brick.png"'),
      show: z.boolean().optional().describe('Also opens the Informations window'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, show }) => {
      const info = await fileInfoOf(projectFs(), path)
      if (!info) throw new Error(`No file or folder at ${normalizePath(path)}. Call files.list.`)
      if (show) void showFileInfo(info.path)
      return info
    },
  }),
  defineAction({
    name: 'content.findActorAssets',
    title: 'actions.content.findActorAssets',
    description:
      'Find in Content Browser (Ctrl+B): shows in the Content Browser the project files the given actors use — their model, material file, textures, particle system, sound, scripts, any project path they store; a Player Start, the pawn file the scene spawns there — selected, in the folder of the first one. Without ids, the selected actors. Changes no file. Returns the assets found and the ones shown (those in that folder).',
    input: z.object({
      ids: z.array(z.string()).min(1).optional().describe('Actor ids; the selection when omitted'),
    }),
    risk: 'read',
    unavailable: noSelection,
    run: async ({ ids }) => {
      const chosen = actorsAsked(ids, 'find')
      const assets = await assetsNow()
      const level = requireLevel()
      const found = [...new Set(chosen.flatMap(id => usedBy(assets, level, actorById(level, id))))]
      if (found.length === 0)
        throw new Error('These actors use no project file: a shape or a light draws from nothing')
      const folder = dirname(found[0] ?? '')
      const shown = found.filter(path => dirname(path) === folder)
      browseFolder(folder)
      selectEntries(shown)
      revealPanel('content')
      return { assets: found, folder, shown }
    },
  }),
  defineAction({
    name: 'level.selectUsing',
    title: 'actions.level.selectUsing',
    description:
      'Selects the actors of the open scene that use a project file — a model (its folder or manifest), a material file, an image, a sound, a particle system, a script, a pawn (the Player Starts it is spawned at). Refused when none does. Changes no document. Returns the ids selected.',
    input: z.object({ path: z.string().min(1).describe('Project path of the asset') }),
    risk: 'read',
    unavailable: noLevel,
    run: async ({ path }) => {
      const assets = await assetsNow()
      const asset = assetOf(assets, normalizePath(path))
      if (!asset) throw new Error(`No file at ${normalizePath(path)}. Call files.list.`)
      const level = requireLevel()
      const users = level.actors
        .filter(actor => usedBy(assets, level, actor).includes(asset))
        .map(actor => actor.id)
      if (users.length === 0) throw new Error(`No actor of the open scene uses ${asset}`)
      selectActors(users)
      return { selection: users }
    },
  }),
]
