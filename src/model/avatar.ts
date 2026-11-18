import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { z } from 'zod'
import { IDENTITY } from './factory'
import { isPlainRecord } from '@shared/guards'
import { withCurrentNames } from '@shared/legacyNames'
import { orElse } from '@shared/promises'
import { Actor, isOnFoot, type ActorOf, type Level, type PlayerMode } from './level'
import { armsOf, partsOf } from './levelUpgrade'
import { playerStartOf } from './playerStart'

/**
 * An avatar: what the player plays, defined once in a project file and spawned at the Player Start
 * a scene begins at — the game's default avatar, or a scene's own. Its root is the body that moves
 * (a character's feet, a vehicle's hull); under it, what it carries: its model, its arm camera and
 * camera, its scripts. A Player Start is a mark only: where, facing where, under which label.
 */

export const AVATAR_EXTENSION = '.avatar.json'
/** What an avatar file was called before: still read, never written. */
export const LEGACY_AVATAR_EXTENSION = '.pawn.json'
export const AVATAR_FORMAT = 'trillion3d-avatar'
/** Where a project keeps its avatars. */
export const AVATARS_FOLDER = DEFAULT_ROLE_PATHS.avatars

/** 3: its arm camera's lag and tilt are the engine's fields (`upgradedArm`); 2: its arm camera
 *  and its capsule are actors of their own (`partsOf`); 1 before. */
export const AVATAR_VERSION = 3

/** A raw avatar of an earlier version as this one reads it, before the schema checks it: every
 *  name renamed since under its new one first (`withCurrentNames`), whoever read the file — the
 *  editor, an exported game. */
function upgradedAvatar(raw: unknown): unknown {
  const avatar = withCurrentNames(raw)
  if (!isPlainRecord(avatar) || !Array.isArray(avatar.actors)) return avatar
  const parted =
    avatar.version === 1 ? { ...avatar, version: 2, actors: partsOf(avatar.actors, {}) } : avatar
  return parted.version === 2 ? armsOf(parted, 3) : parted
}

export const AvatarFile = z.preprocess(
  upgradedAvatar,
  z.object({
    format: z.literal(AVATAR_FORMAT),
    version: z.literal(AVATAR_VERSION),
    name: z.string(),
    /** Its root first, the actors it carries after; ids its own. */
    actors: z.array(Actor).min(1),
  }),
)
export type AvatarFile = z.infer<typeof AvatarFile>

/** The avatar file `path` as `read` reads it; null when it cannot be read, or is no avatar. */
export async function readAvatar(
  read: (path: string) => Promise<unknown>,
  path: string,
): Promise<AvatarFile | null> {
  const parsed = AvatarFile.safeParse(await orElse(read(path), null))
  return parsed.success ? parsed.data : null
}

/** Whether `name`, in any case, ends as an avatar file does, today's or before. */
export const isAvatarName = (name: string): boolean => {
  const lower = name.toLowerCase()
  return lower.endsWith(AVATAR_EXTENSION) || lower.endsWith(LEGACY_AVATAR_EXTENSION)
}

/** Whether a project path names an avatar file rather than an actor of a scene. */
export const isAvatarPath = (value: string | undefined): value is string =>
  value !== undefined && isAvatarName(value)

/**
 * The avatar file a scene spawns at its Player Starts, read off what it plays (its game mode, its
 * own fields over its project's): none while it drives a machine, whose avatar is one of its actors.
 */
export const spawnedAvatarFile = (player: {
  mode?: PlayerMode
  avatar?: string
}): string | undefined =>
  isOnFoot(player.mode) && isAvatarPath(player.avatar) ? player.avatar : undefined

/**
 * Where a scene spawns its avatar, as Play does and the scene's view shows it: the avatar file its
 * player plays (`spawnedAvatarFile`) at the Player Start it begins at; null when it spawns none.
 * The game and the view differ only in how they read that file.
 */
export function avatarSpawnOf(
  level: Level,
  player: Parameters<typeof spawnedAvatarFile>[0],
): { path: string; startId: string } | null {
  const path = spawnedAvatarFile(player)
  const start = path ? playerStartOf(level) : undefined
  return path && start ? { path, startId: start.id } : null
}

/** The avatar's root: its one actor whose parent is none of its own. */
export function avatarRootOf(actors: readonly Actor[]): Actor | undefined {
  const ids = new Set(actors.map(actor => actor.id))
  return actors.find(actor => actor.parentId === null || !ids.has(actor.parentId))
}

/** An avatar file holding `actors`, the root theirs: re-rooted at the world's origin. */
export function avatarFileOf(name: string, actors: readonly Actor[]): AvatarFile {
  const root = avatarRootOf(actors)
  return {
    format: AVATAR_FORMAT,
    version: AVATAR_VERSION,
    name,
    actors: actors.map(actor => (actor === root ? { ...actor, parentId: null } : actor)),
  }
}

/** What a Player Start that held its avatar becomes: the mark it stands as, and the avatar it held. */
export type SplitStart = { mark: ActorOf<'playerStart'>; avatar: AvatarFile }

/**
 * A Player Start that held its avatar — its body, arm and camera under it, its scripts on it, as
 * scenes were laid before avatars — split into a mark and the avatar: the avatar's root a group at the
 * start's feet, named as the start was and carrying its scripts; the mark the start where it
 * stood, under its label, holding nothing.
 */
export function splitStart(
  start: ActorOf<'playerStart'>,
  under: readonly Actor[],
  name: string,
): SplitStart {
  const root: ActorOf<'group'> = {
    id: `${start.id}-avatar`,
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
    avatar: avatarFileOf(name, [root, ...carried]),
  }
}

/** What a mark is called once its avatar is its own: the name scripts find the avatar by stays the avatar's. */
const PLAYER_START_NAME = 'PlayerStart'

/** Where a project keeps an avatar named `name`: in `folder`, the avatars' folder of a new project. */
export const avatarPath = (name: string, folder = AVATARS_FOLDER): string =>
  `${folder}/${name}${AVATAR_EXTENSION}`

/** An avatar file as the project stores it. */
export const avatarText = (avatar: AvatarFile): string => `${JSON.stringify(avatar, null, 2)}\n`

/** The id an avatar's actor `id` takes spawned at the Player Start `startId`: two starts never
 *  share one. The ids the editor makes (`newId`) hold no slash. */
export const spawnedId = (startId: string, id: string): string => `${startId}/${id}`

/** The Player Start a spawned actor stands under (`spawnedId`); null for a scene's own actor. */
export function startOfSpawned(id: string): string | null {
  const at = id.indexOf('/')
  return at > 0 ? id.slice(0, at) : null
}

/** The root of the avatar spawned at the Player Start `startId` (`withAvatarAt`), if one is. */
export const spawnedAvatarOf = (level: Level, startId: string): Actor | undefined =>
  level.actors.find(actor => actor.parentId === startId && startOfSpawned(actor.id) === startId)

/**
 * `level` with `avatar` spawned at the Player Start `startId`: its actors under the start, the root
 * — the one whose parent is none of the avatar's — riding it, each id its own there (`spawnedId`).
 */
export function withAvatarAt<L extends Level>(level: L, avatar: AvatarFile, startId: string): L {
  const own = new Set(avatar.actors.map(actor => actor.id))
  const spawned = avatar.actors.map(actor => ({
    ...actor,
    id: spawnedId(startId, actor.id),
    parentId:
      actor.parentId === null || !own.has(actor.parentId)
        ? startId
        : spawnedId(startId, actor.parentId),
  }))
  return { ...level, actors: [...level.actors, ...spawned] }
}
