import { isRecord, messageOf } from '@shared/guards'
import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { SEATED_ARM_FIELDS, type Actor, type CharacterFields } from '@/model/level'
import { isPawnPath, PawnFile, pawnText } from '@/model/pawn'
import { CAPSULE_FIELDS, isArmField, isPartField } from '@/model/pawnParts'
import { Project } from '@/model/project'
import { writeLog } from '@/stores/editor'
import { readJson, writeJson, type FileSystem } from '@/vfs/types'

/** Which of a game mode's character fields each part takes. */
const TAKES: Record<'springArm' | 'bodyCapsule', (field: string) => boolean> = {
  springArm: field => isArmField(field) && !SEATED_ARM_FIELDS.includes(field),
  bodyCapsule: field => CAPSULE_FIELDS.includes(field),
}

/** `fields` but those `takes` keeps. */
const kept = (fields: CharacterFields, takes: (field: string) => boolean): CharacterFields =>
  Object.fromEntries(Object.entries(fields).filter(([field]) => takes(field)))

/** A part of the pawn with the game mode's fields it takes, its own winning. */
function carried(actor: Actor, fields: CharacterFields): Actor {
  if (actor.kind !== 'springArm' && actor.kind !== 'bodyCapsule') return actor
  const taken = kept(fields, TAKES[actor.kind])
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
  const own = kept(character, isPartField)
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
    const rest = kept(character, field => !isPartField(field))
    const game = {
      ...project.game,
      player: { ...player, character: Object.keys(rest).length > 0 ? rest : undefined },
    }
    const filed = await readJson(fs, manifest)
    await writeJson(fs, manifest, { ...(isRecord(filed) ? filed : project), game })
    return { ...project, game }
  } catch (error) {
    writeLog(
      'warning',
      'project',
      i18n.t('project.log.partsStuck', { name: project.name, error: messageOf(error) }),
    )
    const filed = Project.safeParse(await orElse(readJson(fs, manifest), null))
    return filed.success ? filed.data : project
  }
}
