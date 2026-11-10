import { actorsById } from './hierarchy'
import type { Actor, JsonValue, Level, Transform, Vec3 } from './level'

/**
 * The parts of a pawn that hold settings of their own, as a pawn's components do in the reference
 * editor: its spring arm (`springArm`) holds the engine's arm fields, its capsule (`bodyCapsule`)
 * the body's size. A game mode holds neither.
 */

/** Whether a character field is one of the engine's camera arm (`arm…`): a spring arm's. */
export const isArmField = (field: string): boolean => field.startsWith('arm')

/** The engine's character fields of the body's size: its capsule's. */
export const CAPSULE_FIELDS: readonly string[] = ['capsuleHeight', 'capsuleRadius']

/**
 * The engine's own capsule, where a pawn's sets none: the defaults of `engine.schema`
 * objects=character, which a test holds this to — the view draws the cage before any schema is
 * read.
 */
const ENGINE_CAPSULE = { height: 1.76, radius: 0.34 }

/** A pawn capsule's height and radius, metres: its own, else the engine's. */
export function capsuleSizeOf(actor: Actor): { height: number; radius: number } {
  const fields = actor.kind === 'bodyCapsule' ? actor.character : undefined
  return {
    height: numberIn(fields, 'capsuleHeight') ?? ENGINE_CAPSULE.height,
    radius: numberIn(fields, 'capsuleRadius') ?? ENGINE_CAPSULE.radius,
  }
}

/** Whether a character field is held by a pawn's part rather than by a game mode. */
export const isPartField = (field: string): boolean =>
  isArmField(field) || CAPSULE_FIELDS.includes(field)

type Fields = Readonly<Record<string, JsonValue>> | undefined

export const numberIn = (fields: Fields, name: string): number | undefined => {
  const value = fields?.[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

const vec3In = (fields: Fields, name: string): Vec3 | undefined => {
  const value = fields?.[name]
  if (!Array.isArray(value) || value.length !== 3) return undefined
  const [x, y, z] = value
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number'
    ? [x, y, z]
    : undefined
}

/**
 * Where a spring arm hangs what it holds, in its own frame: its length back from its origin (+Z),
 * moved by its offset; null for any other actor, whose children hang at its origin.
 */
export function socketOf(actor: Actor | undefined): Vec3 | null {
  if (actor?.kind !== 'springArm') return null
  const length = Math.max(0, numberIn(actor.character, 'armLength') ?? 0)
  const [x, y, z] = vec3In(actor.character, 'armOffset') ?? [0, 0, 0]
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
