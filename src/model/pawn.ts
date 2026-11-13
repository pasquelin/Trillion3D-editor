import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { z } from 'zod'
import { IDENTITY } from './factory'
import { isPlainRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { Actor, isOnFoot, type ActorOf, type Level, type PlayerMode } from './level'
import { armsOf, partsOf } from './levelUpgrade'
import { playerStartOf } from './playerStart'

/**
 * A pawn: what the player plays, defined once in a project file and spawned at the Player Start
 * a scene begins at — the game's default pawn, or a scene's own. Its root is the body that moves
 * (a character's feet, a vehicle's hull); under it, what it carries: its model, its spring arm and
 * camera, its scripts. A Player Start is a mark only: where, facing where, under which label.
 */

export const PAWN_EXTENSION = '.pawn.json'
export const PAWN_FORMAT = 'trillion3d-pawn'
/** Where a project keeps its pawns. */
export const PAWNS_FOLDER = DEFAULT_ROLE_PATHS.pawns

/** 3: its spring arm's lag and tilt are the engine's fields (`upgradedArm`); 2: its spring arm
 *  and its capsule are actors of their own (`partsOf`); 1 before. */
export const PAWN_VERSION = 3

/** A raw pawn of an earlier version as this one reads it, before the schema checks it. */
function upgradedPawn(raw: unknown): unknown {
  if (!isPlainRecord(raw) || !Array.isArray(raw.actors)) return raw
  const parted = raw.version === 1 ? { ...raw, version: 2, actors: partsOf(raw.actors, {}) } : raw
  return parted.version === 2 ? armsOf(parted, 3) : parted
}

export const PawnFile = z.preprocess(
  upgradedPawn,
  z.object({
    format: z.literal(PAWN_FORMAT),
    version: z.literal(PAWN_VERSION),
    name: z.string(),
    /** Its root first, the actors it carries after; ids its own. */
    actors: z.array(Actor).min(1),
  }),
)
export type PawnFile = z.infer<typeof PawnFile>

/** The pawn file `path` as `read` reads it; null when it cannot be read, or is no pawn. */
export async function readPawn(
  read: (path: string) => Promise<unknown>,
  path: string,
): Promise<PawnFile | null> {
  const parsed = PawnFile.safeParse(await orElse(read(path), null))
  return parsed.success ? parsed.data : null
}

/** Whether a project path names a pawn file rather than an actor of a scene. */
export const isPawnPath = (value: string | undefined): value is string =>
  value !== undefined && value.toLowerCase().endsWith(PAWN_EXTENSION)

/**
 * The pawn file a scene spawns at its Player Starts, read off what it plays (its game mode, its
 * own fields over its project's): none while it drives a machine, whose pawn is one of its actors.
 */
export const spawnedPawnFile = (player: {
  mode?: PlayerMode
  pawn?: string
}): string | undefined =>
  isOnFoot(player.mode) && isPawnPath(player.pawn) ? player.pawn : undefined

/**
 * Where a scene spawns its pawn, as Play does and the scene's view shows it: the pawn file its
 * player plays (`spawnedPawnFile`) at the Player Start it begins at; null when it spawns none.
 * The game and the view differ only in how they read that file.
 */
export function pawnSpawnOf(
  level: Level,
  player: Parameters<typeof spawnedPawnFile>[0],
): { path: string; startId: string } | null {
  const path = spawnedPawnFile(player)
  const start = path ? playerStartOf(level) : undefined
  return path && start ? { path, startId: start.id } : null
}

/** The pawn's root: its one actor whose parent is none of its own. */
export function pawnRootOf(actors: readonly Actor[]): Actor | undefined {
  const ids = new Set(actors.map(actor => actor.id))
  return actors.find(actor => actor.parentId === null || !ids.has(actor.parentId))
}

/** A pawn file holding `actors`, the root theirs: re-rooted at the world's origin. */
export function pawnFileOf(name: string, actors: readonly Actor[]): PawnFile {
  const root = pawnRootOf(actors)
  return {
    format: PAWN_FORMAT,
    version: PAWN_VERSION,
    name,
    actors: actors.map(actor => (actor === root ? { ...actor, parentId: null } : actor)),
  }
}

/** What a Player Start that held its pawn becomes: the mark it stands as, and the pawn it held. */
export type SplitStart = { mark: ActorOf<'playerStart'>; pawn: PawnFile }

/**
 * A Player Start that held its pawn — its body, arm and camera under it, its scripts on it, as
 * scenes were laid before pawns — split into a mark and the pawn: the pawn's root a group at the
 * start's feet, named as the start was and carrying its scripts; the mark the start where it
 * stood, under its label, holding nothing.
 */
export function splitStart(
  start: ActorOf<'playerStart'>,
  under: readonly Actor[],
  name: string,
): SplitStart {
  const root: ActorOf<'group'> = {
    id: `${start.id}-pawn`,
    name: start.name,
    kind: 'group',
    parentId: null,
    transform: IDENTITY,
    visible: true,
    tags: [],
    components: start.components,
  }
  const carried = under.map(actor =>
    actor.parentId === start.id ? { ...actor, parentId: root.id } : actor,
  )
  return {
    mark: { ...start, name: PLAYER_START_NAME, components: [] },
    pawn: pawnFileOf(name, [root, ...carried]),
  }
}

/** What a mark is called once its pawn is its own: the name scripts find the pawn by stays the pawn's. */
const PLAYER_START_NAME = 'PlayerStart'

/** Where a project keeps a pawn named `name`: in `folder`, the pawns' folder of a new project. */
export const pawnPath = (name: string, folder = PAWNS_FOLDER): string =>
  `${folder}/${name}${PAWN_EXTENSION}`

/** A pawn file as the project stores it. */
export const pawnText = (pawn: PawnFile): string => `${JSON.stringify(pawn, null, 2)}\n`

/** The id a pawn's actor `id` takes spawned at the Player Start `startId`: two starts never
 *  share one. The ids the editor makes (`newId`) hold no slash. */
export const spawnedId = (startId: string, id: string): string => `${startId}/${id}`

/** The Player Start a spawned actor stands under (`spawnedId`); null for a scene's own actor. */
export function startOfSpawned(id: string): string | null {
  const at = id.indexOf('/')
  return at > 0 ? id.slice(0, at) : null
}

/** The root of the pawn spawned at the Player Start `startId` (`withPawnAt`), if one is. */
export const spawnedPawnOf = (level: Level, startId: string): Actor | undefined =>
  level.actors.find(actor => actor.parentId === startId && startOfSpawned(actor.id) === startId)

/**
 * `level` with `pawn` spawned at the Player Start `startId`: its actors under the start, the root
 * — the one whose parent is none of the pawn's — riding it, each id its own there (`spawnedId`).
 */
export function withPawnAt<L extends Level>(level: L, pawn: PawnFile, startId: string): L {
  const own = new Set(pawn.actors.map(actor => actor.id))
  const spawned = pawn.actors.map(actor => ({
    ...actor,
    id: spawnedId(startId, actor.id),
    parentId:
      actor.parentId === null || !own.has(actor.parentId)
        ? startId
        : spawnedId(startId, actor.parentId),
  }))
  return { ...level, actors: [...level.actors, ...spawned] }
}
