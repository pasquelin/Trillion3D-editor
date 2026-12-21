import type { PhysicsPrimitive, PhysicsShape } from 'trillion3d'
import { isPlainRecord } from '@shared/guards'
import { extname } from '@/vfs/types'
import type { Actor, ActorOf, JsonValue, LightType } from './level'

/**
 * An actor's engine fields edited by the keys a change names, the others its own: how
 * `engine.setActorFields { patch }` lays one change into several actors, so a person in the
 * Details panel and an agent get the same edit. The engine takes collision and the light
 * groups whole, so an actor that holds none of them starts from its default; it fills a damping
 * half left out itself, a soft body's its own way.
 */

export type EngineTarget = keyof NonNullable<Actor['engine']>

/** The engine classes an actor of `kind` may hold fields of: a mesh's object, material, body and
 *  wheels (kept for when its physics makes it one), a light, a compiled model's object
 *  (`MODEL_OBJECT_FIELDS`). */
export function targetsOfKind(kind: Actor['kind']): EngineTarget[] {
  if (kind === 'mesh') return ['object', 'material', 'physics', 'vehicle']
  if (kind === 'model') return ['object']
  return kind === 'light' ? ['light'] : []
}

/**
 * The object fields a compiled model takes, written on the model's root: what it does to the grass
 * under it, read on the root (`undersideObjects.ts`, `lookModel` and `modeOf`), whether it
 * moves, which its meshes take where they hold no word of their own (`placedRows.ts`,
 * `inherited`): a Movable one keeps the grass under it in Auto, its meshes' shadows in the dynamic
 * cache (`castingMark.ts`, `MOVABLE_ROOT`) and leaves no marks (`offsetRow.ts`); and its load
 * priority, which its meshes load by (`loadPriorityOf`, `offsetSwitches.ts`): a big model first.
 * The root passes its other switches down as well, but the editor offers these alone on a model
 * for now.
 */
export const MODEL_OBJECT_FIELDS: readonly string[] = ['grassUnder', 'mobility', 'loadPriority']

/**
 * The object fields that, none written, take their parent's value (`offsetSwitches.ts`,
 * `loadPriorityOf`): the engine's default is the root's alone, and its getter reads that number
 * back with none written. The engine's tables say it in words only.
 */
export const FROM_PARENT_FIELDS: ReadonlySet<string> = new Set(['loadPriority'])

/**
 * The engine's value of a model field when none is written (`offsetSwitches.ts` `DEFAULTS`):
 * `auto` for the grass; no mobility at all, the root then the object it is — `movable` where a skin
 * or a morph bends it, `static` otherwise (`castFlags.ts`) —, which a written `static` is not for a
 * bent one.
 */
const MODEL_FIELD_DEFAULTS: Readonly<Record<string, unknown>> = { grassUnder: 'auto' }

/** Whether `actor`'s object — a model's root or a mesh — says one of the fields a model takes
 *  (`MODEL_OBJECT_FIELDS`) other than the engine does by itself: a word only its own root holds. */
export const saysOwnSwitches = (actor: Pick<Actor, 'engine'>): boolean =>
  MODEL_OBJECT_FIELDS.some(name => {
    const value = actor.engine?.object?.[name]
    return value !== undefined && value !== null && value !== MODEL_FIELD_DEFAULTS[name]
  })

/** Whether an actor of `kind` takes the field `field` of the class `target` it holds fields of. */
export const takesField = (kind: Actor['kind'], target: string, field: string) =>
  kind !== 'model' || target !== 'object' || MODEL_OBJECT_FIELDS.includes(field)

/**
 * The fields `engine` gives a value in a class an actor of `kind` holds none of, or that its class
 * does not take for it (`MODEL_OBJECT_FIELDS`), each with its class: none where a class is taken
 * away whole (null), as from what an older file left there.
 */
export function fieldsOutOfKind(
  kind: Actor['kind'],
  engine: unknown,
): { target: string; field: string }[] {
  if (!isPlainRecord(engine)) return []
  const taken = targetsOfKind(kind)
  return Object.entries(engine).flatMap(([target, fields]) => {
    if (!isPlainRecord(fields)) return []
    const held = taken.some(one => one === target)
    return Object.keys(fields)
      .filter(field => fields[field] !== null && (!held || !takesField(kind, target, field)))
      .map(field => ({ target, field }))
  })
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

const positive = (value: unknown) => typeof value === 'number' && value > 0

type ShapeRule = {
  valid: (shape: Record<string, unknown>) => boolean
  needs: string
  example: string
}

/** What each primitive the engine makes (`PhysicsPrimitive`) must hold, a body's shape or a
 *  compound's part, said with an example in the refusal. */
const PRIMITIVES = {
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
} satisfies Record<PhysicsPrimitive['type'], ShapeRule>

/** Every shape a mesh body takes, the engine's (`PhysicsShape`, which the typecheck holds this
 *  list to) but the terrain's, with what it must hold — nothing for one the engine fits to the
 *  geometry itself: the one rule both routes an agent writes a body by follow. */
const BODY_SHAPES = {
  ...PRIMITIVES,
  triangles: null,
  hull: null,
  [PARTS_SHAPE]: {
    valid: ({ parts }) => Array.isArray(parts) && parts.length > 0,
    needs: 'at least one primitive in parts',
    example: '{ "type": "compound", "parts": [{ "type": "box", "halfExtents": [0.5, 0.5, 0.5] }] }',
  },
} satisfies Record<Exclude<PhysicsShape['type'], typeof TERRAIN_SHAPE>, ShapeRule | null>

/** What `rules` say of `type`: null for a shape that needs nothing, undefined for a type they do
 *  not name — their own keys only, so `toString` names none. */
const ruleOf = (rules: Record<string, ShapeRule | null>, type: unknown) =>
  typeof type === 'string' && Object.hasOwn(rules, type) ? rules[type] : undefined

/** The shapes a body takes whole, sized or fitted to its geometry, as an agent is told them:
 *  every one but the compound, which is its parts. */
export const WHOLE_BODY_SHAPES = Object.keys(BODY_SHAPES).filter(type => type !== PARTS_SHAPE)

/** The collision shapes a mesh body takes, of those the engine lists (`engine.schema`): what its
 *  words' guard holds, what the Details' Shape row lists and what an agent is told. */
export const meshBodyShapes = (shapes: readonly string[]): string[] =>
  shapes.filter(shape => ruleOf(BODY_SHAPES, shape) !== undefined)

/** Why a body holding `held` cannot take `shape`, as a change gives it; null when it can. The type
 *  it holds stays though no body could take it now: an older file left it. */
function shapeRefused(name: string, shape: unknown, held: unknown): string | null {
  // Taken away, the body's shape is the one its geometry gives.
  if (shape === undefined || shape === null) return null
  // A structure the engine reads whole: anything else would be stored, and refused at play.
  if (!isPlainRecord(shape))
    return `${name}: shape is an object (engine.schema collision=true lists its types)`
  const { type } = shape
  const rule = ruleOf(BODY_SHAPES, type)
  if (rule === undefined) {
    if (isPlainRecord(held) && held.type === type) return null
    return type === TERRAIN_SHAPE
      ? `${name}: shape ${TERRAIN_SHAPE} is the terrain's alone, a mesh body takes another ` +
          `(engine.schema collision=true), or none to fit its geometry`
      : `${name}: shape.type must be one of ${Object.keys(BODY_SHAPES).join(', ')}, or the ` +
          `shape none to fit its geometry`
  }
  if (rule && !rule.valid(shape))
    return `${name}: a ${String(type)} shape needs ${rule.needs}: ${rule.example}`
  // The engine makes each part a primitive, and fails at play on any other.
  const parts: readonly unknown[] =
    type === PARTS_SHAPE && Array.isArray(shape.parts) ? shape.parts : []
  for (const [index, given] of parts.entries()) {
    const part: Record<string, unknown> = isPlainRecord(given) ? given : {}
    const sizes = ruleOf(PRIMITIVES, part.type)
    if (!sizes)
      return (
        `${name}: compound part ${index} must be a primitive, one of ` +
        `${Object.keys(PRIMITIVES).join(', ')}: ${PRIMITIVES.box.example}`
      )
    if (!sizes.valid(part))
      return `${name}: compound part ${index}, a ${String(part.type)}, needs ${sizes.needs}: ${sizes.example}`
    const misplaced = PLACEMENT.find(([key, count]) => !numbersOrAbsent(part[key], count))
    if (misplaced)
      return `${name}: compound part ${index}'s ${misplaced[0]} is ${misplaced[1]} numbers, or absent`
  }
  return null
}

/** Where a part sits in the body and how it turns: numbers the engine reads, three and four. */
const PLACEMENT: readonly (readonly ['position' | 'quaternion', number])[] = [
  ['position', 3],
  ['quaternion', 4],
]

const numbersOrAbsent = (value: unknown, count: number) =>
  value === undefined ||
  (Array.isArray(value) && value.length === count && value.every(Number.isFinite))

/** Why `actor` cannot take `engine`, a change of its engine fields (`fieldsOutOfKind`, a shape's
 *  type, sizes or parts, a light's file); null when it can. A body an older file left holding a
 *  shape of a type it cannot take keeps it, edited: only a change to such a type is refused. */
export function engineFieldsRefused(
  actor: Pick<Actor, 'name' | 'kind' | 'engine'>,
  engine: unknown,
): string | null {
  const [first] = fieldsOutOfKind(actor.kind, engine)
  if (first) {
    const targets = targetsOfKind(actor.kind)
    const taken = targets.join(', ') || 'no'
    // A class it holds, of which it takes some fields only: a compiled model's object.
    if (targets.some(one => one === first.target))
      return (
        `${actor.name} is a ${actor.kind}, whose engine ${first.target} fields are ` +
        `${MODEL_OBJECT_FIELDS.join(', ')} alone, not ${first.field}`
      )
    return (
      `${actor.name} is a ${actor.kind}, which takes ${taken} engine fields, ` +
      `not ${first.target}`
    )
  }
  const body = isPlainRecord(engine) ? engine.physics : undefined
  const shape = isPlainRecord(body) ? body.shape : undefined
  const refused = shapeRefused(actor.name, shape, actor.engine?.physics?.shape)
  if (refused) return refused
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
export const DEFAULT_LIGHT_GROUPS: Record<string, boolean> = {
  channel0: true,
  channel1: false,
  channel2: false,
}

/** The engine's three channels, by its names (`LIGHT_GROUP_NAMES`). */
export const LIGHT_GROUPS = Object.keys(DEFAULT_LIGHT_GROUPS)

/**
 * `patch` laid into one value: each key it names takes what it gives, going down into an object
 * where both are objects — a collision response, a damping half, a light group — so the keys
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
  if (field === 'lightGroups') return { ...DEFAULT_LIGHT_GROUPS, ...own }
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
