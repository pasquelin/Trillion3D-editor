import { readNumber } from '@shared/guards'
import { isVector3 } from '@shared/domain/propertySpec'
import { actorsById } from './hierarchy'
import { SEATED_ARM_FIELDS, type Actor, type Level, type Transform, type Vec3 } from './level'

/**
 * The parts of a pawn that hold settings of their own, as a pawn's components do in the reference
 * editor: its spring arm (`springArm`) holds the engine's arm fields, its capsule (`bodyCapsule`)
 * the body's size. A game mode holds neither.
 */

/**
 * Which of the engine's character fields each part gives the game, and takes from a game mode
 * that held them, by the engine's own names: the spring arm the camera arm's (`arm…`) but its
 * length, offset and pitch — where its camera stands says those (`SEATED_ARM_FIELDS`) —, the
 * capsule the body's size (`capsule…`). A field the engine adds under either name is the part's.
 */
export const PART_TAKES: Record<'springArm' | 'bodyCapsule', (field: string) => boolean> = {
  springArm: field => field.startsWith('arm') && !SEATED_ARM_FIELDS.includes(field),
  bodyCapsule: field => field.startsWith('capsule'),
}

/** Whether a character field is a pawn part's rather than a game mode's: one a part takes, or
 *  the arm's seat, which a game mode never held either. */
export const isPartField = (field: string): boolean =>
  SEATED_ARM_FIELDS.includes(field) || PART_TAKES.springArm(field) || PART_TAKES.bodyCapsule(field)

/** Whether one of the parts `kinds` names takes `field` (`PART_TAKES`). */
export const partTakes = (kinds: ReadonlySet<unknown>, field: string): boolean =>
  (kinds.has('springArm') && PART_TAKES.springArm(field)) ||
  (kinds.has('bodyCapsule') && PART_TAKES.bodyCapsule(field))

/** `fields` but those `keep` turns away. */
export const fieldsWhere = <V>(
  fields: Readonly<Record<string, V>>,
  keep: (field: string) => boolean,
): Record<string, V> => Object.fromEntries(Object.entries(fields).filter(([field]) => keep(field)))

/** A game mode's character fields but those a pawn's part holds (`isPartField`): the game mode's. */
export const withoutParts = <V>(fields: Readonly<Record<string, V>>): Record<string, V> =>
  fieldsWhere(fields, field => !isPartField(field))

/**
 * The engine's own capsule, where a pawn's sets none: the defaults of `engine.schema`
 * objects=character, which a test holds this to — the view draws the cage before any schema is
 * read.
 */
const ENGINE_CAPSULE = { height: 1.76, radius: 0.34 }

/** A capsule's height and radius, metres. */
export type CapsuleSize = { height: number; radius: number }

/** A pawn capsule's height and radius: its own, else the engine's — the engine's for no capsule. */
export function capsuleSizeOf(actor: Actor | undefined): CapsuleSize {
  const fields = actor?.kind === 'bodyCapsule' ? (actor.character ?? {}) : {}
  return {
    height: readNumber(fields, 'capsuleHeight', ENGINE_CAPSULE.height),
    radius: readNumber(fields, 'capsuleRadius', ENGINE_CAPSULE.radius),
  }
}

/** A pawn's capsule (its `bodyCapsule`): its size, the engine's for none. */
export const pawnCapsuleOf = (pawn: { actors: readonly Actor[] }): CapsuleSize =>
  capsuleSizeOf(pawn.actors.find(actor => actor.kind === 'bodyCapsule'))

/**
 * Where a spring arm hangs what it holds, in its own frame: its length back from its origin (+Z),
 * moved by its offset; null for any other actor, whose children hang at its origin.
 */
export function socketOf(actor: Actor | undefined): Vec3 | null {
  if (actor?.kind !== 'springArm') return null
  const fields = actor.character ?? {}
  const length = Math.max(0, readNumber(fields, 'armLength', 0))
  const offset = fields.armOffset
  const [x, y, z] = isVector3(offset) ? offset : [0, 0, 0]
  return [x, y, z + length]
}

const moved = (transform: Transform, [x, y, z]: Vec3, sign: 1 | -1): Transform => {
  const [px, py, pz] = transform.position
  return { ...transform, position: [px + sign * x, py + sign * y, pz + sign * z] }
}

/**
 * A child's transform in its parent's frame as it hangs there: at the socket of a spring arm, at
 * the origin of anything else. What every place that folds a child into its parent reads.
 */
export function hungTransform(parent: Actor | undefined, transform: Transform): Transform {
  const socket = socketOf(parent)
  return socket ? moved(transform, socket, 1) : transform
}

/** The reverse of `hungTransform`: a place in the parent's frame, as the child's own transform. */
export function unhungTransform(parent: Actor | undefined, transform: Transform): Transform {
  const socket = socketOf(parent)
  return socket ? moved(transform, socket, -1) : transform
}

/**
 * Places the view hands back from a drag — each in its parent object's frame — as the actors'
 * own transforms: the socket of a spring arm they hang from taken off.
 */
export function unhungMoves(
  level: Level,
  moves: ReadonlyMap<string, Transform>,
): ReadonlyMap<string, Transform> {
  const byId = actorsById(level)
  const parentOf = (id: string) => {
    const parentId = byId.get(id)?.parentId
    return parentId ? byId.get(parentId) : undefined
  }
  return new Map([...moves].map(([id, place]) => [id, unhungTransform(parentOf(id), place)]))
}
