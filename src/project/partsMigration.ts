import { i18n } from '@/i18n/i18n'
import { withoutEmptyCharacter } from '@/model/edits'
import type { Actor, CharacterFields } from '@/model/level'
import { isPawnPath, pawnText, readPawn } from '@/model/pawn'
import { fieldsWhere, isPartField, PART_TAKES, partTakes, withoutParts } from '@/model/pawnParts'
import type { Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { readJson, type FileSystem } from '@/vfs/types'
import { settlementStopped, withGame } from './gameSettlement'

/** A part of the pawn with the game mode's fields it takes, its own winning. */
function carried(actor: Actor, fields: CharacterFields): Actor {
  if (actor.kind !== 'springArm' && actor.kind !== 'bodyCapsule') return actor
  const taken = fieldsWhere(fields, PART_TAKES[actor.kind])
  if (Object.keys(taken).length === 0) return actor
  return { ...actor, character: { ...taken, ...actor.character } }
}

/**
 * A project whose game mode still holds the arm's or the body's settings (`isPartField`), as a
 * game mode did before a pawn's spring arm and capsule held them: they go onto the parts of the
 * project's pawn file, where a part sets none of its own, and leave the game mode. Those no part
 * of the pawn takes — or all, with no pawn file — are dropped and the log says which. A pawn file
 * that cannot be read leaves the game mode as it is, said so: the next opening tries again. Done
 * once: a game mode holding none is left as it is.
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
    const path = player?.pawn
    const pawn = isPawnPath(path) ? await readPawn(at => readJson(fs, at), path) : null
    // One that cannot be read leaves them where they are, for an opening that can read it.
    if (isPawnPath(path) && !pawn) throw new Error(`${path} cannot be read as a pawn`)
    const actors = pawn ? pawn.actors.map(actor => carried(actor, own)) : []
    const parts = new Set(actors.map(actor => actor.kind))
    const dropped = Object.keys(own).filter(field => !partTakes(parts, field))
    if (pawn && path && dropped.length < Object.keys(own).length)
      await fs.write(path, pawnText({ ...pawn, actors }))
    if (dropped.length > 0)
      writeLog(
        'warning',
        'project',
        i18n.t('project.log.partsDropped', { name: project.name, fields: dropped.join(', ') }),
      )
    const kept = withoutEmptyCharacter({ ...player, character: withoutParts(character) })
    return await withGame(fs, manifest, project, { ...project.game, player: kept })
  } catch (error) {
    return settlementStopped(fs, manifest, project, 'project.log.partsStuck', error)
  }
}
