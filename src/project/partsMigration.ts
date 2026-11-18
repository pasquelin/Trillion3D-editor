import { fieldsWhere, inBatches } from '@shared/collections'
import { isRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { withoutEmptyCharacter } from '@/model/edits'
import { lagSwitched } from '@/model/levelUpgrade'
import { gameModeOf } from '@/model/gameMode'
import { LevelSettings, type Actor, type CharacterFields } from '@/model/level'
import {
  isAvatarPath,
  avatarText,
  readAvatar,
  spawnedAvatarFile,
  type AvatarFile,
} from '@/model/avatar'
import { isPartField, PART_TAKES, partTakes, withoutParts } from '@/model/avatarParts'
import type { Project } from '@/model/project'
import type { FileSystem } from '@/vfs/types'
import { readDocument } from '@/model/documentNames'
import { sayPartsLost, scenePathsIn, settlementStopped, withGame } from './gameSettlement'
import { READ_AT_ONCE } from './storedPaths'

/** A part of the avatar with the game mode's fields it takes, its own winning: an arm's lag as the
 *  game mode played it (`lagSwitched`). */
function carried(actor: Actor, fields: CharacterFields): Actor {
  if (actor.kind !== 'armCamera' && actor.kind !== 'bodyCapsule') return actor
  const taken = lagSwitched(fieldsWhere(fields, PART_TAKES[actor.kind]))
  if (Object.keys(taken).length === 0) return actor
  return { ...actor, character: { ...taken, ...actor.character } }
}

/**
 * A project whose game mode still holds the arm's or the body's settings (`isPartField`), as a
 * game mode did before an avatar's arm camera and capsule held them: they go onto the parts of every
 * avatar file a scene of the project plays — the game's, and those scenes name for themselves —,
 * where a part sets none of its own, and leave the game mode. Those no part of any avatar takes —
 * or all, with no avatar file — are dropped and the log says which, once the game mode is written
 * without them. The game's avatar file there but unreadable leaves the game mode as it is, said so:
 * the next opening tries again; one that is gone takes nothing, nor does a scene's own that
 * cannot be read — a broken avatar of a forgotten scene never holds the project back —, the log
 * naming each such avatar. Done once: a game mode holding none is left as it is.
 */
export async function settleParts(
  fs: FileSystem,
  manifest: string,
  project: Project,
): Promise<Project> {
  const player = project.game?.player
  const character = player?.character ?? {}
  const own = fieldsWhere(character, isPartField)
  if (Object.keys(own).length === 0) return project
  try {
    const game = player?.avatar
    const avatars = await inBatches(await playedAvatars(fs, project), READ_AT_ONCE, async path => {
      const avatar = await avatarAt(fs, path, path === game)
      return { path, avatar, actors: avatar?.actors.map(actor => carried(actor, own)) ?? [] }
    })
    for (const { path, avatar, actors } of avatars) {
      if (avatar && actors.some((actor, at) => actor !== avatar.actors[at]))
        await fs.write(path, avatarText({ ...avatar, actors }))
    }
    const parts = new Set(avatars.flatMap(({ actors }) => actors.map(actor => actor.kind)))
    const dropped = Object.keys(own).filter(field => !partTakes(parts, field))
    const kept = withoutEmptyCharacter({ ...player, character: withoutParts(character) })
    const settled = await withGame(fs, manifest, project, { ...project.game, player: kept })
    const unread = avatars.filter(({ avatar }) => !avatar)
    for (const { path } of unread)
      sayPartsLost('project.log.partsUnread', { avatar: path }, Object.keys(own))
    // With no avatar read at all, those lines already say every field, and why no part took it.
    if (avatars.length === 0 || avatars.some(({ avatar }) => avatar))
      sayPartsLost('project.log.partsDropped', { name: project.name }, dropped)
    return settled
  } catch (error) {
    return settlementStopped(fs, manifest, project, 'project.log.partsStuck', error)
  }
}

/**
 * The avatar files the project's scenes play (`spawnedAvatarFile`): the game's, and each one a scene
 * names for itself. A scene that cannot be read plays none: opening it says why.
 */
async function playedAvatars(fs: FileSystem, project: Project): Promise<string[]> {
  const named = await inBatches(await scenePathsIn(fs), READ_AT_ONCE, async path => {
    const file = await orElse(readDocument(fs, path), null)
    const settings = LevelSettings.safeParse(isRecord(file) ? file.settings : undefined)
    return settings.success
      ? spawnedAvatarFile(gameModeOf(project.game, settings.data).player)
      : undefined
  })
  return [...new Set([project.game?.player?.avatar, ...named].filter(isAvatarPath))]
}

/**
 * The avatar file `path`: null when it is gone, which no opening brings back, or cannot be read as an
 * avatar; the game's (`holds`) unreadable throws, the game mode kept for an opening that can read it.
 */
async function avatarAt(fs: FileSystem, path: string, holds: boolean): Promise<AvatarFile | null> {
  if (!(await fs.stat(path))) return null
  const avatar = await readAvatar(at => readDocument(fs, at), path)
  if (!avatar && holds) throw new Error(`${path} cannot be read as an avatar`)
  return avatar
}
