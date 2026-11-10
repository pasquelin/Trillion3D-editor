import { inBatches } from '@shared/collections'
import { isRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { withoutEmptyCharacter } from '@/model/edits'
import { gameModeOf } from '@/model/gameMode'
import { LevelSettings, type Actor, type CharacterFields } from '@/model/level'
import { isPawnPath, pawnText, readPawn, spawnedPawnFile, type PawnFile } from '@/model/pawn'
import { fieldsWhere, isPartField, PART_TAKES, partTakes, withoutParts } from '@/model/pawnParts'
import type { Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { readJson, type FileSystem } from '@/vfs/types'
import { scenePathsIn, settlementStopped, withGame } from './gameSettlement'
import { READ_AT_ONCE } from './storedPaths'

/** A part of the pawn with the game mode's fields it takes, its own winning. */
function carried(actor: Actor, fields: CharacterFields): Actor {
  if (actor.kind !== 'springArm' && actor.kind !== 'bodyCapsule') return actor
  const taken = fieldsWhere(fields, PART_TAKES[actor.kind])
  if (Object.keys(taken).length === 0) return actor
  return { ...actor, character: { ...taken, ...actor.character } }
}

/**
 * A project whose game mode still holds the arm's or the body's settings (`isPartField`), as a
 * game mode did before a pawn's spring arm and capsule held them: they go onto the parts of every
 * pawn file a scene of the project plays — the game's, and those scenes name for themselves —,
 * where a part sets none of its own, and leave the game mode. Those no part of any pawn takes —
 * or all, with no pawn file — are dropped and the log says which, once the game mode is written
 * without them. The game's pawn file there but unreadable leaves the game mode as it is, said so:
 * the next opening tries again; one that is gone takes nothing, nor does a scene's own that
 * cannot be read — a broken pawn of a forgotten scene never holds the project back —, the log
 * naming each such pawn beside those that took them. Done once: a game mode holding none is left
 * as it is.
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
    const game = player?.pawn
    const pawns = await inBatches(await playedPawns(fs, project), READ_AT_ONCE, async path => {
      const pawn = await pawnAt(fs, path, path === game)
      return { path, pawn, actors: pawn?.actors.map(actor => carried(actor, own)) ?? [] }
    })
    for (const { path, pawn, actors } of pawns) {
      if (pawn && actors.some((actor, at) => actor !== pawn.actors[at]))
        await fs.write(path, pawnText({ ...pawn, actors }))
    }
    const parts = new Set(pawns.flatMap(({ actors }) => actors.map(actor => actor.kind)))
    const dropped = Object.keys(own).filter(field => !partTakes(parts, field))
    const kept = withoutEmptyCharacter({ ...player, character: withoutParts(character) })
    const settled = await withGame(fs, manifest, project, { ...project.game, player: kept })
    // With no pawn read at all, `dropped` already says every field.
    const missed = pawns.some(({ pawn }) => pawn) ? pawns.filter(({ pawn }) => !pawn) : []
    for (const { path } of missed) sayDropped(path, Object.keys(own))
    if (dropped.length > 0) sayDropped(project.name, dropped)
    return settled
  } catch (error) {
    return settlementStopped(fs, manifest, project, 'project.log.partsStuck', error)
  }
}

/** Fields of the game mode `name` — the project, or a pawn that could not take them — lost. */
function sayDropped(name: string, fields: readonly string[]): void {
  const said = i18n.t('project.log.partsDropped', { name, fields: fields.join(', ') })
  writeLog('warning', 'project', said)
}

/**
 * The pawn files the project's scenes play (`spawnedPawnFile`): the game's, and each one a scene
 * names for itself. A scene that cannot be read plays none: opening it says why.
 */
async function playedPawns(fs: FileSystem, project: Project): Promise<string[]> {
  const named = await inBatches(await scenePathsIn(fs), READ_AT_ONCE, async path => {
    const file = await orElse(readJson(fs, path), null)
    const settings = LevelSettings.safeParse(isRecord(file) ? file.settings : undefined)
    return settings.success
      ? spawnedPawnFile(gameModeOf(project.game, settings.data).player)
      : undefined
  })
  return [...new Set([project.game?.player?.pawn, ...named].filter(isPawnPath))]
}

/**
 * The pawn file `path`: null when it is gone, which no opening brings back, or cannot be read as a
 * pawn; the game's (`holds`) unreadable throws, the game mode kept for an opening that can read it.
 */
async function pawnAt(fs: FileSystem, path: string, holds: boolean): Promise<PawnFile | null> {
  if (!(await fs.stat(path))) return null
  const pawn = await readPawn(at => readJson(fs, at), path)
  if (!pawn && holds) throw new Error(`${path} cannot be read as a pawn`)
  return pawn
}
