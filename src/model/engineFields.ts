import { isPlainRecord } from '@shared/guards'
import { extname } from '@/vfs/types'
import type { Actor, ActorOf, JsonValue, LightType } from './level'

/**
 * An actor's engine fields edited by the keys a change names, the others its own: how
 * `engine.setActorFields { patch }` lays one change into several actors, so a person in the
 * Details panel and an agent get the same edit. The engine takes collision and the lighting
 * channels whole, so an actor that holds none of them starts from its default; it fills a damping
 * half left out itself, a soft body's its own way.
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

/**
 * The engine's light fields that a project file feeds — a flat list, only lights have any: the
 * actor's own field names the file and the build reads it into the engine (`iesProfile`). The
 * engine's field takes an id of a profile read, which nothing in the editor can give, and two
 * writers of one field leave the last to run the winner: so the actor's field is the only one.
 * Read by the parse (dropped from an older file), the engine-field check (refused) and Details
 * (never drawn as an engine row).
 */
export const LIGHT_FILE_FIELDS: readonly string[] = ['iesProfile']

/** The kind of light that takes a source picture. */
export const takesSourceTexture = (light: LightType): boolean => light === 'rectArea'

/** The kinds of light that wear an IES profile: those with a position to measure it from. */
export const takesIesProfile = (light: LightType): boolean => light === 'point' || light === 'spot'

/** A measured light shape a point or a spot light takes: an IES file. */
export const isIesPath = (path: string): boolean => extname(path).toLowerCase() === '.ies'

/** The IES file a light wears: its own, for the kinds that take one. */
export const iesFileOf = (actor: ActorOf<'light'>): string | undefined =>
  takesIesProfile(actor.light) ? actor.iesProfile : undefined

/** The picture a rectangle light is multiplied by: its own, for the kind that takes one. */
export const sourceFileOf = (actor: ActorOf<'light'>): string | undefined =>
  takesSourceTexture(actor.light) ? actor.sourceTexture : undefined

/** The engine's shape no mesh body takes: a height field is the terrain's alone, the engine making
 *  one only on a static body, from a height map no Details row gives. */
const TERRAIN_SHAPE = 'heightField'

/** The shape made of placed primitives (`parts`): an agent gives them, no Details row does. */
export const PARTS_SHAPE = 'compound'

/** The collision shapes a mesh body takes, of those the engine lists (`engine.schema`): what its
 *  words' guard holds, what the Details' Shape row lists and what an agent is told. */
export const meshBodyShapes = (shapes: readonly string[]): string[] =>
  shapes.filter(shape => shape !== TERRAIN_SHAPE)

const positive = (value: unknown) => typeof value === 'number' && value > 0

/** What a body's shape of each type must hold for the engine to make it when the game starts,
 *  said with an example in the refusal. */
const BODY_SHAPES: Record<
  string,
  { valid: (shape: Record<string, unknown>) => boolean; needs: string; example: string }
> = {
  box: {
    valid: ({ halfExtents: h }) => Array.isArray(h) && h.length === 3 && h.every(positive),
    needs: 'three positive halfExtents',
    example: '{ "type": "box", "halfExtents": [0.5, 0.5, 0.5] }',
  },
  sphere: {
    valid: ({ radius }) => positive(radius),
    needs: 'a positive radius',
    example: '{ "type": "sphere", "radius": 0.5 }',
  },
  capsule: {
    valid: ({ radius, halfHeight }) =>
      positive(radius) && typeof halfHeight === 'number' && halfHeight >= 0,
    needs: 'a positive radius and a halfHeight of 0 or more',
    example: '{ "type": "capsule", "radius": 0.3, "halfHeight": 0.6 }',
  },
  cylinder: {
    valid: ({ radius, halfHeight }) => positive(radius) && positive(halfHeight),
    needs: 'a positive radius and halfHeight',
    example: '{ "type": "cylinder", "radius": 0.5, "halfHeight": 0.5 }',
  },
  [PARTS_SHAPE]: {
    valid: ({ parts }) => Array.isArray(parts) && parts.length > 0,
    needs: 'at least one primitive in parts',
    example: '{ "type": "compound", "parts": [{ "type": "box", "halfExtents": [0.5, 0.5, 0.5] }] }',
  },
}

/** Why a body cannot take `shape`, as a change gives it; null when it can. */
function shapeRefused(name: string, shape: Record<string, unknown>): string | null {
  const { type } = shape
  if (typeof type !== 'string') return null
  if (type === TERRAIN_SHAPE)
    return (
      `${name}: shape ${TERRAIN_SHAPE} is the terrain's alone, a mesh body takes another ` +
      `(engine.schema collision=true), or none to fit its geometry`
    )
  // Its own keys only: a type such as `toString` names no rule, and is the schema's to refuse.
  const rule = Object.hasOwn(BODY_SHAPES, type) ? BODY_SHAPES[type] : undefined
  return rule && !rule.valid(shape)
    ? `${name}: a ${type} shape needs ${rule.needs}: ${rule.example}`
    : null
}

/** Why `actor` cannot take `engine`, a change of its engine fields (`fieldsOutOfKind`, the
 *  terrain's shape, a shape's sizes, a light's file); null when it can. A body an older file left
 *  holding a shape it cannot take keeps it: only a change that gives one is refused. */
export function engineFieldsRefused(
  actor: Pick<Actor, 'name' | 'kind'>,
  engine: unknown,
): string | null {
  const [first] = fieldsOutOfKind(actor.kind, engine)
  if (first) {
    const taken = targetsOfKind(actor.kind).join(', ') || 'no'
    return (
      `${actor.name} is a ${actor.kind}, which takes ${taken} engine fields, ` +
      `not ${first.target}`
    )
  }
  const body = isPlainRecord(engine) ? engine.physics : undefined
  const shape = isPlainRecord(body) ? body.shape : undefined
  if (isPlainRecord(shape)) {
    const refused = shapeRefused(actor.name, shape)
    if (refused) return refused
  }
  const light = isPlainRecord(engine) ? engine.light : undefined
  const file = isPlainRecord(light)
    ? LIGHT_FILE_FIELDS.find(name => light[name] !== undefined && light[name] !== null)
    : undefined
  return file === undefined
    ? null
    : `${actor.name}: ${file} is the actor's own field, a project file: set it with ` +
        `level.updateActor { ${file} }, it is not an engine field`
}

/** Channel 0 alone: the engine's default, so that every light lights every object. */
export const DEFAULT_LIGHTING_CHANNELS: Record<string, boolean> = {
  channel0: true,
  channel1: false,
  channel2: false,
}

/** The engine's three channels, by its names (`LIGHTING_CHANNEL_NAMES`). */
export const LIGHTING_CHANNELS = Object.keys(DEFAULT_LIGHTING_CHANNELS)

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
