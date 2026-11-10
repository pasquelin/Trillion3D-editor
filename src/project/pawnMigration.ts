import { isRecord, messageOf } from '@shared/guards'
import { inBatches } from '@shared/collections'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import {
  isOnFoot,
  LEVEL_VERSION,
  parseLevel,
  type Actor,
  type ActorOf,
  type Level,
} from '@/model/level'
import { subtreeIds } from '@/model/hierarchy'
import {
  PAWNS_FOLDER,
  pawnPath,
  pawnText,
  splitStart,
  type PawnFile,
  type SplitStart,
} from '@/model/pawn'
import { playerStartOf } from '@/model/playerStart'
import { assetKindOf, Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { readJson, walkFiles, writeJson, type FileSystem } from '@/vfs/types'
import { READ_AT_ONCE } from './storedPaths'

/** A scene on foot whose Player Starts hold their pawn, as it was read. */
type Held = { path: string; level: Level; split: Map<string, SplitStart> }

/**
 * A project laid before pawns, a template's included: each Player Start of a scene on foot that
 * holds its pawn (its body, arm and camera under it, its scripts on it) becomes a mark, and what
 * it held a pawn file (`Pawns/`) — one per pawn that differs; the start scene's is the game's
 * (`game.player.pawn`), a scene playing another names its own. Done in order, each step leaving
 * the project playing as before if the next fails: the pawn files, the manifest, the scenes. The
 * Pawns folder says it is done; a project whose starts hold nothing gets it empty.
 */
export async function settlePawns(
  fs: FileSystem,
  manifest: string,
  project: Project,
): Promise<Project> {
  if (await fs.stat(PAWNS_FOLDER)) return project
  try {
    // The start scene's first: its pawn, the game's, takes the plain name.
    const scenes = (await heldScenes(fs)).sort(
      (one, other) =>
        Number(other.path === project.startLevel) - Number(one.path === project.startLevel),
    )
    const files = new Map<string, { path: string; pawn: PawnFile }>()
    const pathOf = (pawn: PawnFile): string => {
      const key = shapeOf(pawn)
      const known = files.get(key)
      if (known) return known.path
      const taken = new Set([...files.values()].map(file => file.path))
      let name = pawn.name
      for (let n = 2; taken.has(pawnPath(name)); n++) name = `${pawn.name} ${n}`
      const path = pawnPath(name)
      files.set(key, { path, pawn: { ...pawn, name } })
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
    for (const scene of scenes) for (const split of scene.split.values()) pathOf(split.pawn)
    await fs.mkdir(PAWNS_FOLDER)
    if (files.size === 0) return project
    for (const { path, pawn } of files.values()) await fs.write(path, pawnText(pawn))
    const pawn = played.get(project.startLevel ?? '') ?? [...files.values()][0]?.path
    const game = { ...project.game, player: { ...project.game?.player, pawn } }
    const filed = await readJson(fs, manifest)
    await writeJson(fs, manifest, { ...(isRecord(filed) ? filed : project), game })
    await inBatches(scenes, READ_AT_ONCE, scene =>
      writeJson(fs, scene.path, marked(scene, played.get(scene.path), pawn)),
    )
    return { ...project, game }
  } catch (error) {
    writeLog(
      'warning',
      'project',
      i18n.t('project.log.pawnsStuck', { name: project.name, error: messageOf(error) }),
    )
    const filed = Project.safeParse(await orElse(readJson(fs, manifest), null))
    return filed.success ? filed.data : project
  }
}

/** The scenes on foot whose Player Starts hold something, each start split into mark and pawn. */
async function heldScenes(fs: FileSystem): Promise<Held[]> {
  const files = await walkFiles(fs, '', folder => !folder.name.startsWith('.'))
  const paths = files.map(file => file.path).filter(path => assetKindOf(path) === 'level')
  const read = await inBatches(paths, READ_AT_ONCE, async (path): Promise<Held | null> => {
    const parsed = parseLevel(await orElse(readJson(fs, path), null))
    // A scene driving a machine names its pawn among its actors; one it cannot read stays as it is.
    if (!parsed.ok || !isOnFoot(parsed.level.settings.player.mode)) return null
    const { level } = parsed
    const split = new Map(
      level.actors
        .filter((actor): actor is ActorOf<'playerStart'> => actor.kind === 'playerStart')
        .flatMap((start): [string, SplitStart][] => {
          const under = subtreeIds(level, start.id).slice(1)
          if (under.length === 0 && start.components.length === 0) return []
          const held = level.actors.filter(actor => under.includes(actor.id))
          return [[start.id, splitStart(start, held, start.name)]]
        }),
    )
    return split.size > 0 ? { path, level, split } : null
  })
  return read.filter(scene => scene !== null)
}

/** A pawn as its actors are laid, whatever their ids: two starts laid alike hold one pawn. */
function shapeOf(pawn: PawnFile): string {
  const ids = new Map(pawn.actors.map((actor, index) => [actor.id, `a${index}`]))
  const laid = pawn.actors.map((actor: Actor) => ({
    ...actor,
    id: ids.get(actor.id),
    parentId: actor.parentId === null ? null : (ids.get(actor.parentId) ?? actor.parentId),
  }))
  return JSON.stringify(laid)
}

/** The scene with its starts made marks, playing `own` where it is not the game's `pawn`. */
function marked(scene: Held, own: string | undefined, pawn: string | undefined): Level {
  const { level, split } = scene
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
