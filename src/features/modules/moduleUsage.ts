import { projectPathsWhere } from '@/features/content/fileOps'
import { backdropOf } from '@/features/details/backdrop'
import {
  focusesAtDistance,
  parseLevel,
  type Actor,
  type Level,
  type PostSettings,
} from '@/model/level'
import { instanceCount } from '@/model/foliageInstances'
import { machineOf, NO_MACHINE } from '@/model/machine'
import { isAvatarPath, readAvatar } from '@/model/avatar'
import type { WorldLayer } from '@/model/world'
import { layersOf } from '@/model/worldEdits'
import { assetKindOf, isScenePath, type AssetKind } from '@/model/project'
import { READ_AT_ONCE } from '@/project/storedPaths'
import { levelDocumentState, SCENE_DOCUMENT } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { inBatches } from '@shared/collections'
import { orElse } from '@shared/promises'
import { readDocument } from '@/model/documentNames'
import { roleFolderOf } from '@/project/roleFolders'
import { isMotionPath } from '@/runtime/animation/motionPath'
import { focusMethodOf, isCine } from '@/runtime/lens'
import { isUnder } from '@shared/domain/folder'

/**
 * What a project uses each module for: what switching it off leaves saved but no longer taking
 * effect nor shown. Counted over every scene of the project, never the open one alone.
 */

/**
 * What a project holds: every scene it has, the path of every file, and every actor of its avatars
 * (`.avatar.json`, spawned at a Player Start), absent for none.
 */
export type ProjectContents = {
  levels: readonly Level[]
  files: readonly string[]
  avatarActors?: readonly Actor[]
}

/** One thing a module is used for, by its word (`modules.uses.<use>`), and how many there are. */
export type ModuleUse = { use: string; count: number }

type Usage = (project: ProjectContents) => ModuleUse[]

/** How many of the scenes hold a world layer of `kind`: a terrain, a scatter. */
const holding = (levels: readonly Level[], kind: WorldLayer['kind']): number =>
  levels.filter(level => layersOf(level).some(layer => layer.kind === kind)).length

/** How many of the scenes set one of `names`, what they say of an effect of the picture
 *  (`settings.post`). */
const setting = (levels: readonly Level[], ...names: (keyof PostSettings)[]): number =>
  levels.filter(level => names.some(name => level.settings.post?.[name] !== undefined)).length

/** How many of the actors of every scene `test` takes. */
const counted = (levels: readonly Level[], test: (actor: Actor) => boolean): number =>
  levels.reduce((sum, level) => sum + level.actors.filter(test).length, 0)

/** How many of the project's files are of `kind`. */
const filesOf = (files: readonly string[], kind: AssetKind): number =>
  files.filter(path => assetKindOf(path) === kind).length

/** How many of the scenes hold an actor `test` takes. */
const holdingActor = (levels: readonly Level[], test: (actor: Actor) => boolean): number =>
  levels.filter(level => level.actors.some(test)).length

/** A scene that holds one placed foliage instance at least. */
const holdsPlanted = (level: Level): boolean =>
  (level.foliage?.types ?? []).some(type => instanceCount(type.instances) > 0)

/**
 * A scene with nothing placed whose Foliage panel still holds the foliage's: a type in its palette,
 * a procedural volume not yet simulated, a blocking volume — gone from the panel with the module.
 */
const holdsUnplanted = (level: Level): boolean =>
  !holdsPlanted(level) &&
  [level.foliage?.types, level.foliage?.volumes, level.foliage?.blockingVolumes].some(
    held => (held?.length ?? 0) > 0,
  )

/** A model actor that plays a clip or a graph of its own. */
const playsAnimation = (actor: Actor): boolean =>
  actor.kind === 'model' && (actor.animation !== undefined || actor.animator !== undefined)

/** A camera whose lens hands the world a depth of field: its focus by hand, or on an actor. A flat
 *  camera has no lens, whatever its focus names. */
const focuses = (actor: Actor): boolean =>
  actor.kind === 'camera' &&
  actor.projection !== 'orthographic' &&
  focusesAtDistance(focusMethodOf(actor))

/** A motion file: a glTF under the animations' folder, as a model's motions are listed. */
const isMotionFile = (path: string): boolean =>
  isMotionPath(path) && isUnder(path, roleFolderOf('animations'))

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
    { use: 'ragdollAssets', count: filesOf(files, 'ragdollAsset') },
    // The player's character, spawned at a Player Start, is a body the physics walks: without it,
    // it stands where it was put, its keys unheard (the engine's resting body).
    { use: 'characters', count: counted(levels, actor => actor.kind === 'playerStart') },
  ],
  // Without it a scene shows its colour behind: no air, no sun, no clouds, nothing hung.
  sky: ({ levels, files }) => [
    { use: 'skies', count: levels.filter(level => backdropOf(level.settings) === 'sky').length },
    { use: 'hungSkies', count: levels.filter(level => Boolean(level.settings.skybox)).length },
    { use: 'skyFiles', count: filesOf(files, 'skybox') },
  ],
  // Without it nothing is heard, in the scenes nor in the game, and no sound is edited: the actors,
  // the sequences' sounds and the files stay.
  audio: ({ levels, files }) => [
    { use: 'ambientSounds', count: counted(levels, actor => actor.kind === 'ambientSound') },
    { use: 'audioVolumes', count: counted(levels, actor => actor.kind === 'audioVolume') },
    { use: 'soundFiles', count: filesOf(files, 'audio') },
  ],
  // Without it no fog sphere is drawn, in the scenes nor in the game: the actors stay.
  fog: ({ levels }) => [
    { use: 'fogSpheres', count: counted(levels, actor => actor.kind === 'fogSphere') },
  ],
  // Without it no mirror draws its image: the surfaces read the other reflections, the actors stay.
  planarReflections: ({ levels }) => [
    { use: 'mirrors', count: counted(levels, actor => actor.kind === 'planarReflection') },
  ],
  // Without it no room is captured: its surfaces read the sky's reflection, the actors stay.
  cubeCaptures: ({ levels }) => [
    { use: 'cubeCaptures', count: counted(levels, actor => actor.kind === 'cubeCapture') },
  ],
  // Without it no water is drawn: what lies under it shows bare, the actors stay.
  water: ({ levels }) => [
    { use: 'waters', count: counted(levels, actor => actor.kind === 'water') },
    { use: 'waterExclusions', count: counted(levels, actor => actor.kind === 'waterExclusion') },
  ],
  // Without them no effect plays, in the scenes nor in the game: the actors and files stay.
  particles: ({ levels, files }) => [
    { use: 'effects', count: counted(levels, actor => actor.kind === 'particleEffect') },
    { use: 'particleSystems', count: filesOf(files, 'particleSystem') },
  ],
  // Without it the picture has no bloom, no depth of field, no motion blur: the scenes' settings
  // and the cameras' focus stay.
  effects: ({ levels }) => [
    { use: 'bloomScenes', count: setting(levels, 'bloom', 'bloomKernel') },
    { use: 'blurScenes', count: setting(levels, 'motionBlur') },
    { use: 'focusScenes', count: setting(levels, 'depthOfField') },
    { use: 'focusCameras', count: counted(levels, focuses) },
  ],
  // Without it a scene has no ground of its own: no terrain built, nothing scattered over it, no
  // grass grown on its paint — all of it kept.
  terrain: ({ levels }) => [
    { use: 'landscapes', count: holding(levels, 'relief') },
    { use: 'scatters', count: holding(levels, 'scatter') },
    { use: 'grass', count: levels.filter(level => Boolean(level.foliage?.grass?.length)).length },
  ],
  // Without it no placed foliage is drawn nor edited, in the scenes nor in the game: every
  // instance, type, volume and type file stays. The grass is the terrain's.
  foliage: ({ levels, files }) => [
    { use: 'plantedScenes', count: levels.filter(holdsPlanted).length },
    { use: 'unplantedScenes', count: levels.filter(holdsUnplanted).length },
    { use: 'foliageTypes', count: filesOf(files, 'foliageType') },
  ],
  // Without it nothing plays: no model moves, no sequence runs, no camera keeps its lens — the
  // actors and the files stay.
  animation: ({ levels, files, avatarActors = [] }) => [
    {
      use: 'sequencePlayers',
      count: holdingActor(levels, actor => actor.kind === 'sequencePlayer'),
    },
    { use: 'sequences', count: filesOf(files, 'levelSequence') },
    // The avatars' too: the player's character, its only animated model, would freeze unasked.
    {
      use: 'animatedModels',
      count: counted(levels, playsAnimation) + avatarActors.filter(playsAnimation).length,
    },
    { use: 'animationGraphs', count: filesOf(files, 'animationGraph') },
    { use: 'motions', count: files.filter(isMotionFile).length },
    {
      use: 'filmCameras',
      count: counted(levels, actor => actor.kind === 'camera' && isCine(actor)),
    },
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
  const json = await orElse(readDocument(projectFs(), path), null)
  const parsed = json === null ? null : parseLevel(json)
  return parsed?.ok ? parsed.level : null
}

/** A saved avatar's actors; none for one that cannot be read, which counts nothing. */
async function savedAvatarActors(path: string): Promise<readonly Actor[]> {
  const avatar = await readAvatar(at => readDocument(projectFs(), at), path)
  return avatar?.actors ?? []
}

/**
 * The open project's contents: its scene open as it stands, unsaved edits included, every other
 * scene as saved, and its avatars as saved.
 */
export async function projectContents(): Promise<ProjectContents> {
  const open = levelDocumentState(SCENE_DOCUMENT)
  const files = await projectPathsWhere(projectFs(), () => true)
  const saved = files.filter(path => isScenePath(path) && path !== open?.path)
  const [read, avatars] = await Promise.all([
    inBatches(saved, READ_AT_ONCE, savedLevel),
    inBatches(files.filter(isAvatarPath), READ_AT_ONCE, savedAvatarActors),
  ])
  const levels = [open?.level ?? null, ...read].filter(level => level !== null)
  return { levels, files, avatarActors: avatars.flat() }
}
