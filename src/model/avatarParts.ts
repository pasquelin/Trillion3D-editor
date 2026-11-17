import { fieldsWhere } from '@shared/collections'
import { readNumber } from '@shared/guards'
import { isVector3 } from '@shared/domain/propertySpec'
import { SEATED_ARM_FIELDS, type Actor, type Vec3 } from './level'

/**
 * The parts of an avatar that hold settings of their own, as an avatar's components do in the reference
 * editor: its arm camera (`armCamera`) holds the engine's arm fields, its capsule (`bodyCapsule`)
 * the body's size. A game mode holds neither.
 */

/**
 * Which of the engine's character fields each part gives the game, and takes from a game mode
 * that held them, by the engine's own names: the arm camera the camera arm's (`arm…`) but its
 * length, offset, pitch, pivot and parent — where it and its camera stand say those
 * (`SEATED_ARM_FIELDS`) —, the capsule the body's size (`capsule…`). A field the engine adds under
 * either name is the part's.
 */
export const PART_TAKES: Record<'armCamera' | 'bodyCapsule', (field: string) => boolean> = {
  armCamera: field => field.startsWith('arm') && !SEATED_ARM_FIELDS.includes(field),
  bodyCapsule: field => field.startsWith('capsule'),
}

/** Whether a character field is an avatar part's rather than a game mode's: one a part takes, or
 *  the arm's seat, which a game mode never held either. */
export const isPartField = (field: string): boolean =>
  SEATED_ARM_FIELDS.includes(field) || PART_TAKES.armCamera(field) || PART_TAKES.bodyCapsule(field)

/** Whether one of the parts `kinds` names takes `field` (`PART_TAKES`). */
export const partTakes = (kinds: ReadonlySet<unknown>, field: string): boolean =>
  (kinds.has('armCamera') && PART_TAKES.armCamera(field)) ||
  (kinds.has('bodyCapsule') && PART_TAKES.bodyCapsule(field))

/** A game mode's character fields but those an avatar's part holds (`isPartField`): the game mode's. */
export const withoutParts = <V>(fields: Readonly<Record<string, V>>): Record<string, V> =>
  fieldsWhere(fields, field => !isPartField(field))

/**
 * The engine's own capsule, where an avatar's sets none: the defaults of `engine.schema`
 * objects=character, which a test holds this to — the view draws the cage before any schema is
 * read.
 */
const ENGINE_CAPSULE = { height: 1.76, radius: 0.34 }

/** A capsule's height and radius, metres. */
export type CapsuleSize = { height: number; radius: number }

/** An avatar capsule's height and radius: its own, else the engine's — the engine's for no capsule. */
export function capsuleSizeOf(actor: Actor | undefined): CapsuleSize {
  const fields = actor?.kind === 'bodyCapsule' ? (actor.character ?? {}) : {}
  return {
    height: readNumber(fields, 'capsuleHeight', ENGINE_CAPSULE.height),
    radius: readNumber(fields, 'capsuleRadius', ENGINE_CAPSULE.radius),
  }
}

/** An avatar's capsule (its `bodyCapsule`): its size, the engine's for none. */
export const avatarCapsuleOf = (avatar: { actors: readonly Actor[] }): CapsuleSize =>
  capsuleSizeOf(avatar.actors.find(actor => actor.kind === 'bodyCapsule'))

/**
 * Where an arm camera hangs what it holds, in its own frame (its mount, `mountOf`): its length back
 * from its origin (+Z), moved by its offset; null for any other actor.
 */
export function socketOf(actor: Actor | undefined): Vec3 | null {
  if (actor?.kind !== 'armCamera') return null
  const fields = actor.character ?? {}
  const length = Math.max(0, readNumber(fields, 'armLength', 0))
  const offset = fields.armOffset
  const [x, y, z] = isVector3(offset) ? offset : [0, 0, 0]
  return [x, y, z + length]
}
