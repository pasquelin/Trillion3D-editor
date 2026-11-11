import { isPlainRecord } from '@shared/guards'
import type { Actor, JsonValue } from './level'

/**
 * An actor's engine fields edited by the keys a change names, the others its own: how
 * `engine.setActorFields { patch }` lays one change into several actors, so a person in the
 * Details panel and an agent get the same edit. The engine takes collision, damping and the
 * lighting channels whole, so an actor that holds none of a structure starts from its default.
 */

export type EngineTarget = keyof NonNullable<Actor['engine']>

/** The engine classes an actor of `kind` may hold fields of: a mesh's object, material, body and
 *  wheels (kept for when its physics makes it one), a light. */
export function targetsOfKind(kind: Actor['kind']): EngineTarget[] {
  if (kind === 'mesh') return ['object', 'material', 'physics', 'vehicle']
  return kind === 'light' ? ['light'] : []
}

/**
 * The fields `engine` gives a value in a class an actor of `kind` holds none of, each with its
 * class: none where a class is taken away whole (null), as from what an older file left there.
 */
export function fieldsOutOfKind(
  kind: Actor['kind'],
  engine: unknown,
): { target: string; field: string }[] {
  if (!isPlainRecord(engine)) return []
  const taken = targetsOfKind(kind)
  return Object.entries(engine).flatMap(([target, fields]) =>
    isPlainRecord(fields) && !taken.some(one => one === target)
      ? Object.keys(fields)
          .filter(field => fields[field] !== null)
          .map(field => ({ target, field }))
      : [],
  )
}

/** Why `actor` cannot take `engine`, a change of its engine fields (`fieldsOutOfKind`); null
 *  when it can. */
export function engineFieldsRefused(
  actor: Pick<Actor, 'name' | 'kind'>,
  engine: unknown,
): string | null {
  const [first] = fieldsOutOfKind(actor.kind, engine)
  if (!first) return null
  const taken = targetsOfKind(actor.kind).join(', ') || 'no'
  return `${actor.name} is a ${actor.kind}, which takes ${taken} engine fields, not ${first.target}`
}

/** Channel 0 alone: the engine's default, so that every light lights every object. */
export const DEFAULT_LIGHTING_CHANNELS: Record<string, boolean> = {
  channel0: true,
  channel1: false,
  channel2: false,
}

/** The engine's three channels, by its names (`LIGHTING_CHANNEL_NAMES`). */
export const LIGHTING_CHANNELS = Object.keys(DEFAULT_LIGHTING_CHANNELS)

/** An object's or a light's lighting channels, as the engine takes them. */
type LightingChannels = { channel0: boolean; channel1: boolean; channel2: boolean }

/** The lighting channels as the engine takes them, `{ channel0, channel1, channel2 }` each true or
 *  false; null for anything else. */
export function lightingChannelsOf(value: unknown): LightingChannels | null {
  if (!isPlainRecord(value) || Object.keys(value).length !== 3) return null
  const { channel0, channel1, channel2 } = value
  return typeof channel0 === 'boolean' &&
    typeof channel1 === 'boolean' &&
    typeof channel2 === 'boolean'
    ? { channel0, channel1, channel2 }
    : null
}

/** A body's damping when it sets none: the engine's rates, per second. */
export const DAMPING_DEFAULTS = { linear: 0.01, angular: 0 }

/**
 * `patch` laid into one value: each key it names takes what it gives, going down into an object
 * where both are objects — a collision response, a damping half, a lighting channel — so the keys
 * it does not name stay. `null` (or `undefined`) takes a key away; anything but an object is
 * written as it is.
 */
export function mergedInto(own: unknown, patch: unknown): unknown {
  if (!isPlainRecord(patch)) return patch
  const result: Record<string, unknown> = isPlainRecord(own) ? { ...own } : {}
  for (const [key, value] of Object.entries(patch))
    if (value === null || value === undefined) delete result[key]
    else result[key] = mergedInto(result[key], value)
  return result
}

/** A primitive sized from the actor's own shape, in its frame before scale. */
function primitiveFor(type: string, size: Record<string, number>): Record<string, JsonValue> {
  const radius = size.radius ?? size.radiusTop ?? Math.max(size.width ?? 1, size.depth ?? 1) / 2
  const height = size.height ?? size.length ?? radius * 2
  if (type === 'box')
    return {
      type,
      halfExtents: [(size.width ?? radius * 2) / 2, height / 2, (size.depth ?? radius * 2) / 2],
    }
  if (type === 'sphere') return { type, radius }
  if (type === 'capsule') return { type, radius, halfHeight: Math.max(0, height / 2 - radius) }
  if (type === 'cylinder') return { type, radius, halfHeight: height / 2 }
  return { type }
}

/** What one field of an actor's engine values reads as before a change is laid into it. */
function baseOf(actor: Actor, target: EngineTarget, field: string, change: unknown): unknown {
  const stored = actor.engine?.[target]?.[field]
  const own = isPlainRecord(stored) ? stored : {}
  if (field === 'lightingChannels') return { ...DEFAULT_LIGHTING_CHANNELS, ...own }
  if (field === 'damping' && target === 'physics') return { ...DAMPING_DEFAULTS, ...own }
  // A shape of another type is a new primitive, sized from this body's own geometry.
  const type = isPlainRecord(change) ? change.type : undefined
  if (field === 'shape' && typeof type === 'string' && own.type !== type)
    return primitiveFor(type, actor.kind === 'mesh' ? actor.size : {})
  return stored
}

/** The fields `patch` names, each laid into what the actor holds of it. */
export function patchedEngineFields(
  actor: Actor,
  target: EngineTarget,
  patch: Record<string, JsonValue>,
): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(patch).map(([field, change]) => [
      field,
      // `as`: JSON laid into JSON is JSON; `mergedInto` itself takes any value.
      mergedInto(baseOf(actor, target, field, change), change) as JsonValue,
    ]),
  )
}
