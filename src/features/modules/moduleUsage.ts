import { projectPathsWhere } from '@/features/content/fileOps'
import { backdropOf } from '@/features/details/backdrop'
import { parseLevel, type Actor, type Level } from '@/model/level'
import { machineOf, NO_MACHINE } from '@/model/machine'
import type { WorldLayer } from '@/model/world'
import { layersOf } from '@/model/worldEdits'
import { assetKindOf, isScenePath } from '@/model/project'
import { READ_AT_ONCE } from '@/project/storedPaths'
import { levelDocumentState, SCENE_DOCUMENT } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { inBatches } from '@shared/collections'
import { orElse } from '@shared/promises'
import { readJson } from '@/vfs/types'

/**
 * What a project uses each module for: what switching it off leaves saved but no longer taking
 * effect nor shown. Counted over every scene of the project, never the open one alone.
 */

/** What a project holds: every scene it has, and the path of every file. */
export type ProjectContents = { levels: readonly Level[]; files: readonly string[] }

/** One thing a module is used for, by its word (`modules.uses.<use>`), and how many there are. */
export type ModuleUse = { use: string; count: number }

type Usage = (project: ProjectContents) => ModuleUse[]

/** How many of the scenes hold a world layer of `kind`: a terrain, a scatter. */
const holding = (levels: readonly Level[], kind: WorldLayer['kind']): number =>
  levels.filter(level => layersOf(level).some(layer => layer.kind === kind)).length

/** How many of the actors of every scene `test` takes. */
const counted = (levels: readonly Level[], test: (actor: Actor) => boolean): number =>
  levels.reduce((sum, level) => sum + level.actors.filter(test).length, 0)

/**
 * What each module is used for, by the module's name: a module with no entry has no use the editor
 * knows of, and is switched off without a question.
 */
export const MODULE_USAGE: Readonly<Record<string, Usage>> = {
  physics: ({ levels, files }) => [
    {
      use: 'bodies',
      count: counted(levels, actor => actor.kind === 'mesh' && actor.physics !== 'none'),
    },
    { use: 'constraints', count: counted(levels, actor => actor.kind === 'constraint') },
    { use: 'machines', count: counted(levels, actor => machineOf(actor) !== NO_MACHINE) },
    {
      use: 'ragdolls',
      count: counted(levels, actor => actor.kind === 'model' && actor.ragdoll !== undefined),
    },
    {
      use: 'physicsAssets',
      count: files.filter(path => assetKindOf(path) === 'physicsAsset').length,
    },
    // The player's character, spawned at a Player Start, is a body the physics walks: without it,
    // it stands where it was put, its keys unheard (the engine's resting body).
    { use: 'characters', count: counted(levels, actor => actor.kind === 'playerStart') },
  ],
  // Without it a scene shows its colour behind: no air, no sun, no clouds, nothing hung.
  sky: ({ levels, files }) => [
    { use: 'skies', count: levels.filter(level => backdropOf(level.settings) === 'sky').length },
    { use: 'hungSkies', count: levels.filter(level => Boolean(level.settings.skybox)).length },
    { use: 'skyFiles', count: files.filter(path => assetKindOf(path) === 'skybox').length },
  ],
  // Without them no effect plays, in the scenes nor in the game: the actors and files stay.
  particles: ({ levels, files }) => [
    { use: 'effects', count: counted(levels, actor => actor.kind === 'particleEffect') },
    {
      use: 'particleSystems',
      count: files.filter(path => assetKindOf(path) === 'particleSystem').length,
    },
  ],
  // Without it a scene has no ground of its own: no terrain built, nothing scattered over it, no
  // grass grown on its paint — all of it kept.
  terrain: ({ levels }) => [
    { use: 'landscapes', count: holding(levels, 'relief') },
    { use: 'scatters', count: holding(levels, 'scatter') },
    { use: 'grass', count: levels.filter(level => Boolean(level.foliage?.grass?.length)).length },
  ],
}

/** What `name` is used for in `project`, every count, none for a module of no known use. */
export const usesOf = (name: string, project: ProjectContents): ModuleUse[] =>
  MODULE_USAGE[name]?.(project) ?? []

/** What each of `names` is used for in `project`, the modules it is not used for left out. */
export function usedFor(
  names: readonly string[],
  project: ProjectContents,
): { name: string; uses: ModuleUse[] }[] {
  return names.flatMap(name => {
    const uses = usesOf(name, project).filter(({ count }) => count > 0)
    return uses.length > 0 ? [{ name, uses }] : []
  })
}

/** A saved scene as its file holds it; null for one that cannot be read, which counts nothing. */
async function savedLevel(path: string): Promise<Level | null> {
  const json = await orElse(readJson(projectFs(), path), null)
  const parsed = json === null ? null : parseLevel(json)
  return parsed?.ok ? parsed.level : null
}

/**
 * The open project's contents: its scene open as it stands, unsaved edits included, and every
 * other scene as saved.
 */
export async function projectContents(): Promise<ProjectContents> {
  const open = levelDocumentState(SCENE_DOCUMENT)
  const files = await projectPathsWhere(projectFs(), () => true)
  const saved = files.filter(path => isScenePath(path) && path !== open?.path)
  const read = await inBatches(saved, READ_AT_ONCE, savedLevel)
  const levels = [open?.level ?? null, ...read].filter(level => level !== null)
  return { levels, files }
}
