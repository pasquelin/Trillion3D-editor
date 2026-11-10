import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { withoutEmptyCharacter } from '@/model/edits'
import type { Actor, CharacterFields } from '@/model/level'
import { isPawnPath, PawnFile, pawnText } from '@/model/pawn'
import { fieldsWhere, isPartField, PART_TAKES } from '@/model/pawnParts'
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
 * project's pawn file, where a part sets none of its own, and leave the game mode. A pawn with
 * no such part, or no pawn file, takes nothing: they are dropped and the log says which. Done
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
    const read = isPawnPath(path)
      ? PawnFile.safeParse(await orElse(readJson(fs, path), null))
      : null
    const actors = read?.success ? read.data.actors.map(actor => carried(actor, own)) : []
    const took = actors.some(actor => actor.kind === 'springArm' || actor.kind === 'bodyCapsule')
    if (read?.success && path && took) await fs.write(path, pawnText({ ...read.data, actors }))
    else
      writeLog(
        'warning',
        'project',
        i18n.t('project.log.partsDropped', {
          name: project.name,
          fields: Object.keys(own).join(', '),
        }),
      )
    const rest = fieldsWhere(character, field => !isPartField(field))
    const kept = withoutEmptyCharacter({ ...player, character: rest })
    return await withGame(fs, manifest, project, { ...project.game, player: kept })
  } catch (error) {
    return settlementStopped(fs, manifest, project, 'project.log.partsStuck', error)
  }
}
