import { inBatches } from '@shared/collections'
import { isRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import {
  isOnFoot,
  laidAsPawns,
  LEVEL_VERSION,
  parseLevel,
  type Actor,
  type ActorOf,
  type Level,
} from '@/model/level'
import { upgradedScene } from '@/model/levelUpgrade'
import { subtreeIds } from '@/model/hierarchy'
import {
  isPawnPath,
  PawnFile,
  pawnPath,
  PAWNS_FOLDER,
  pawnText,
  readPawn,
  splitStart,
  type SplitStart,
} from '@/model/pawn'
import { playerStartOf } from '@/model/playerStart'
import { isScenePath, type Project } from '@/model/project'
import { readJson, writeJson, type FileSystem } from '@/vfs/types'
import { projectPathsIn, sayPartsLost, settlementStopped, withGame } from './gameSettlement'
import { resolveRoleFolders } from './folderRoles'
import { laidRoleFolder } from './roleFolders'
import { READ_AT_ONCE } from './storedPaths'

/**
 * A scene written before pawns, as it plays; on foot, its Player Starts that hold their pawn; and
 * its own arm and body settings no part took (`dropped`), said once it is written.
 */
type Old = { path: string; level: Level; split: Map<string, SplitStart>; dropped: string[] }

/**
 * A project laid before pawns, a template's included: each scene whose file is of an earlier
 * version is read as it plays — its own mode, else the project's — and written at this one; on
 * foot, each of its Player Starts that holds its pawn (its body, arm and camera under it, its
 * scripts on it) becomes a mark, and what it held a pawn file in the pawns' folder — one per
 * pawn that differs, a pawn file already there laid alike being that one —; the start scene's
 * start gives the game's (`game.player.pawn`), a scene playing another names its own. Done in
 * order, each step leaving the project playing as before if the next fails: the pawn files, the
 * manifest, the scenes. A scene is settled once written: the next opening settles those left,
 * and a scene of this version is never split — what its starts hold is its own —, but those of
 * `lifted`, which the game mode's settlement has just written at it from an earlier one
 * (`settleGameMode`).
 */
export async function settlePawns(
  fs: FileSystem,
  manifest: string,
  project: Project,
  lifted: readonly string[] = [],
): Promise<Project> {
  try {
    const paths = await projectPathsIn(fs, path => isScenePath(path) || isPawnPath(path))
    const scenes = await oldScenes(fs, paths.filter(isScenePath), project, new Set(lifted))
    if (scenes.length === 0) return project
    // The start scene's first: its pawn, the game's, takes the plain name.
    scenes.sort(
      (one, other) =>
        Number(other.path === project.startLevel) - Number(one.path === project.startLevel),
    )
    // The pawn files there already — a settlement stopped half way wrote some —: a pawn laid as
    // one of them is that one, and no new pawn takes the name of any.
    const splits = scenes.flatMap(scene => [...scene.split.values()])
    const known = splits.length ? await pawnsIn(fs, paths.filter(isPawnPath)) : []
    const taken = new Set(known.map(([path]) => path))
    const shapes = new Map(known.flatMap(([path, pawn]) => (pawn ? [[shapeOf(pawn), path]] : [])))
    // A new one goes into the pawns' folder, found — or laid with its marker, and recorded — as
    // `pawn.create` finds it (`folderFor`); the roles are resolved, not read (`readRoles`), as
    // laying the folder writes the cache once itself; none is laid when every pawn held is there already.
    const fresh = splits.some(split => !shapes.has(shapeOf(split.pawn)))
    const folder = fresh
      ? await laidRoleFolder(fs, (await resolveRoleFolders(fs)).roles, 'pawns')
      : PAWNS_FOLDER
    const written = new Map<string, PawnFile>()
    const pathOf = (pawn: PawnFile): string => {
      const key = shapeOf(pawn)
      const laid = shapes.get(key)
      if (laid) return laid
      let name = pawn.name
      for (let n = 2; taken.has(pawnPath(name, folder)); n++) name = `${pawn.name} ${n}`
      const path = pawnPath(name, folder)
      shapes.set(key, path)
      taken.add(path)
      written.set(path, { ...pawn, name })
      return path
    }
    // The pawn each scene plays: the one held by the start it begins at.
    const played = new Map(
      scenes.map(scene => {
        const start = playerStartOf(scene.level)
        const split = start ? scene.split.get(start.id) : undefined
        return [scene.path, split ? pathOf(split.pawn) : undefined]
      }),
    )
    for (const split of splits) pathOf(split.pawn)
    for (const [path, pawn] of written) await fs.write(path, pawnText(pawn))
    // The game's pawn is the one the start scene's start held; settled before, or holding none,
    // the game keeps its own.
    const given = played.get(project.startLevel)
    const pawned =
      given !== undefined && given !== project.game?.player?.pawn
        ? await withGame(fs, manifest, project, {
            ...project.game,
            player: { ...project.game?.player, pawn: given },
          })
        : project
    const pawn = pawned.game?.player?.pawn
    await inBatches(scenes, READ_AT_ONCE, async scene => {
      await writeJson(fs, scene.path, marked(scene, played.get(scene.path), pawn))
      sayPartsLost('project.log.scenePartsDropped', { scene: scene.path }, scene.dropped)
    })
    return pawned
  } catch (error) {
    return settlementStopped(fs, manifest, project, 'project.log.pawnsStuck', error)
  }
}

/**
 * The scenes whose file was laid before pawns (`laidAsPawns`), or was until the game mode's
 * settlement (`lifted`), read as they play: their own mode, else the project's (`upgradedScene`)
 * — the arm's and the body's settings of their own that no part took kept, to be said —; on
 * foot, each Player Start that holds something split into mark and pawn. One that cannot be read
 * stays as it is: opening it says why.
 */
async function oldScenes(
  fs: FileSystem,
  paths: string[],
  project: Project,
  lifted: ReadonlySet<string>,
): Promise<Old[]> {
  const projectMode = project.game?.player?.mode
  const read = await inBatches(paths, READ_AT_ONCE, async (path): Promise<Old | null> => {
    const file = await orElse(readJson(fs, path), null)
    if (!isRecord(file) || (laidAsPawns(file.version) && !lifted.has(path))) return null
    const { level: upgraded, dropped } = upgradedScene(file, projectMode)
    const parsed = parseLevel(upgraded)
    if (!parsed.ok) return null
    const { level } = parsed
    // A scene driving a machine names its pawn among its actors; a project plays on foot.
    const starts = isOnFoot(level.settings.player.mode)
      ? level.actors.filter(
          (actor): actor is ActorOf<'playerStart'> => actor.kind === 'playerStart',
        )
      : []
    const split = new Map(
      starts.flatMap((start): [string, SplitStart][] => {
        const under = subtreeIds(level, start.id).slice(1)
        if (under.length === 0 && start.components.length === 0) return []
        const held = level.actors.filter(actor => under.includes(actor.id))
        return [[start.id, splitStart(start, held, start.name)]]
      }),
    )
    return { path, level, split, dropped }
  })
  return read.filter(scene => scene !== null)
}

/** The pawn files of the project, read: one that cannot be read is no pawn, its name still taken. */
const pawnsIn = (fs: FileSystem, paths: string[]): Promise<[string, PawnFile | null][]> =>
  inBatches(paths, READ_AT_ONCE, async (path): Promise<[string, PawnFile | null]> => [
    path,
    await readPawn(at => readJson(fs, at), path),
  ])

/**
 * A pawn as its actors are laid, whatever their ids: two starts laid alike hold one pawn. Read as
 * its file reads, so that one split now and one read back from its file lay alike.
 */
function shapeOf(split: PawnFile): string {
  const pawn = PawnFile.parse(split)
  const ids = new Map(pawn.actors.map((actor, index) => [actor.id, `a${index}`]))
  const laid = pawn.actors.map((actor: Actor) => ({
    ...actor,
    id: ids.get(actor.id),
    parentId: actor.parentId === null ? null : (ids.get(actor.parentId) ?? actor.parentId),
  }))
  return JSON.stringify(laid)
}

/**
 * The scene at this version, its starts made marks, playing `own` where it is not the game's
 * `pawn`; one whose starts held nothing as it was read.
 */
function marked(scene: Old, own: string | undefined, pawn: string | undefined): Level {
  const { level, split } = scene
  if (split.size === 0) return { ...level, version: LEVEL_VERSION }
  const gone = new Set([...split.keys()].flatMap(start => subtreeIds(level, start).slice(1)))
  const actors = level.actors
    .filter(actor => !gone.has(actor.id))
    .map(actor => split.get(actor.id)?.mark ?? actor)
  const { pawn: _old, ...player } = level.settings.player
  const settings = {
    ...level.settings,
    player: own !== undefined && own !== pawn ? { ...player, pawn: own } : player,
  }
  return { ...level, version: LEVEL_VERSION, actors, settings }
}
