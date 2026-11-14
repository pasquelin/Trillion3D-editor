import type { Object3D } from 'trillion3d'
import {
  valueRefusal,
  type EngineSchema,
  type FieldSchema,
  type ObjectDefaults,
} from '@/engine/engineSchema'
import { ownMaterialsOf } from '@/engine/displayMode'
import { engineDefault } from '@/features/details/engineDefaults'
import type { Actor } from '@/model/level'
import {
  appliesTo,
  fieldTargetsOf,
  trackFacts,
  type FieldTarget,
  type FieldType,
  type FieldTrack,
  type TrackKind,
} from '@/model/sequence'
import { fieldOwners, holdsType } from '@/runtime/fieldOwners'
import { materialRecipe } from '@/runtime/materialParams'
import { floorOf } from '@/runtime/sequenceSpec'
import { channelsOf, documentValue } from '@/runtime/sequenceValues'

/**
 * The engine settings of an actor a Level Sequence can key — the pro editors' « + Track » list of
 * every animatable property —, read from the engine's own table of its fields
 * (`objectDefaults.fields` of `public/engine/schema.json`), and a camera's look from the table of
 * what its post-process sets (`cameraPostProcess`): those whose value the engine's sequence tracks
 * write (a number, a bool, an option of a list, a colour), on an object the actor has. What
 * « + Track » and an agent list, and what a field track is checked against as it is made.
 */

/** One keyable field: what names it, its type and its channels, and what the schema says of it. */
export type KeyableField = {
  target: FieldTarget
  field: string
  type: FieldType
  channels: readonly string[]
  /** What a fresh object of the actor's kind holds, one number per channel, as keys hold it;
   *  absent where the engine works it out. */
  default?: readonly (number | null)[]
  /** An option's list (`enum`), in the engine's order: what each rank a key holds names. */
  options?: readonly string[]
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  /** The notch a control moves it by, where the engine gives one. */
  step?: number
  /** The unit the engine counts it in (`metres`, `radians`…); none for a factor or a count. */
  unit?: string
  /** The engine leaves it unset, working it out itself, until the actor gives it a value: its
   *  track plays nothing until then (`docs/fr/ecarts-moteur.md`). */
  unset?: true
}

/**
 * Fields left out though they hold a number or a bool: an actor's visibility is its Visibility
 * track's, and the engine's mark of the editor's own helpers is no setting of a game.
 */
const LEFT_OUT: ReadonlySet<string> = new Set(['visible', 'editorHelper'])

/** A target whose fields an engine type's are, in its table (`objectDefaults.fields`): all but a
 *  camera's look, whose are the world's settings it may set (`cameraPostProcess`). */
type ObjectTarget = Exclude<FieldTarget, 'post'>

/** The engine type whose fields a target's are, in its table (`objectDefaults.fields`). */
const OWNER: Record<ObjectTarget, string> = {
  object: 'Mesh',
  material: 'Material',
  light: 'Light',
  camera: 'Camera',
}

/** The type a perspective camera's lens adds to its camera's fields: the cine camera its cuts
 *  look through once a track keys one of them (`sequenceCameras.ts`). */
const CINE = 'CineCamera'

/** The engine types whose fields `target`'s are for `actor`: a perspective camera's lens too. */
const ownersOf = (target: ObjectTarget, actor: Actor): readonly string[] =>
  target === 'camera' && actor.kind === 'camera' && actor.projection !== 'orthographic'
    ? [OWNER.camera, CINE]
    : [OWNER[target]]

/** A list's options, where every one is a name: what an enum track keys by rank. */
function optionsOf(schema: FieldSchema): string[] | null {
  const list = schema.enum
  if (!list || list.length === 0) return null
  return list.every((option): option is string => typeof option === 'string') ? list : null
}

/** A field's type as a track keys it; none for a value no sequence track writes, or one the
 *  engine takes no write of. */
function typeOf(schema: FieldSchema): FieldType | null {
  if (schema.readOnly) return null
  if (optionsOf(schema)) return 'enum'
  if (schema.type === 'number') return 'number'
  if (schema.type === 'integer') return 'integer'
  if (schema.type === 'boolean') return 'bool'
  if (schema.type !== 'array' || schema.minItems !== 3 || schema.maxItems !== 3) return null
  if (schema.format === 'color') return 'color'
  return schema.format === 'linear-rgb' ? 'linearColor' : null
}

/** The kind of the material `object` wears in the viewport, a material file's among them — never
 *  the stand-in a display mode draws it in —; undefined where it shows none. */
export const wornKindOf = (object: Object3D | null): string | undefined =>
  object ? ownMaterialsOf(object)[0]?.kind : undefined

/** What `target`'s fields are for `actor`: the engine's kind of its object, and which of its
 *  type's fields that object reads (all of them where the table says nothing). */
function objectOf(
  table: ObjectDefaults,
  actor: Actor,
  target: ObjectTarget,
  object: Object3D | null,
): { kind: string | null; reads: (name: string) => boolean } {
  const fields = table.fields ?? {}
  if (target === 'light' && actor.kind === 'light') return { kind: actor.light, reads: () => true }
  if (target === 'camera' && actor.kind === 'camera') {
    // The camera its cuts look through is never drawn: a node's fields (every mesh's) mean nothing.
    const node = fields[OWNER.object] ?? {}
    return {
      kind: actor.projection ?? 'perspective',
      reads: name => !Object.hasOwn(node, name),
    }
  }
  if (target === 'object') return { kind: 'triangles', reads: () => true }
  // The material it wears in the viewport, else its own.
  const worn = wornKindOf(object)
  const own =
    actor.kind === 'mesh' ? materialRecipe(actor.material, actor.shape === 'plane').member : null
  const kind = worn ?? own
  const material = table.reads?.Material
  const parameters = kind ? material?.kinds[kind]?.parameters : undefined
  const notDrawn = material?.notDrawn ?? {}
  const drawn = (name: string) => !Object.hasOwn(notDrawn, name)
  return { kind, reads: name => drawn(name) && (parameters?.includes(name) ?? true) }
}

/** One field of a target, its schema, and what a fresh object of the actor's kind holds there. */
type Listed = { field: string; spec: FieldSchema; fresh: unknown }

/**
 * The fields of `target` the engine's tables list for `actor`, those its object reads: a camera's
 * look, every world setting its post-process may set, by that setting's schema; any other target,
 * its engine type's — a perspective camera's lens' too.
 */
function listedFields(
  schema: EngineSchema,
  table: ObjectDefaults,
  actor: Actor,
  target: FieldTarget,
  object: Object3D | null,
): Listed[] {
  if (target === 'post')
    return Object.entries(schema.cameraPostProcess).map(([field, { property }]) => ({
      field,
      spec: property,
      fresh: property.default,
    }))
  const { kind, reads } = objectOf(table, actor, target, object)
  return ownersOf(target, actor).flatMap(owner =>
    Object.entries(table.fields?.[owner] ?? {})
      .filter(([field]) => reads(field))
      .map(([field, spec]) => ({
        field,
        spec,
        // The lens' own table gives each field its default where no fresh object's row does.
        fresh: engineDefault(table, owner, kind, field) ?? spec.default,
      })),
  )
}

/** `spec` held to the floor a track holds its field to where the engine sets none (`floorOf`). */
function onFloor(spec: FieldSchema, target: FieldTarget, field: string): FieldSchema {
  const floor = floorOf(target, field)
  return floor === undefined ? spec : { ...spec, minimum: Math.max(spec.minimum ?? floor, floor) }
}

/**
 * `target`'s `field` as a key of it takes it: the engine's own schema of the field, its bounds and
 * notch, on the floor a track holds it to; undefined for a field the engine's table does not list.
 */
function keyedSchema(
  schema: EngineSchema,
  target: FieldTarget,
  field: string,
): FieldSchema | undefined {
  if (target === 'post') return schema.cameraPostProcess[field]?.property
  const fields = schema.objectDefaults?.fields
  const spec =
    fields?.[OWNER[target]]?.[field] ?? (target === 'camera' ? fields?.[CINE]?.[field] : undefined)
  return spec && onFloor(spec, target, field)
}

/**
 * What one channel of a key of `track`'s field holds, as the engine's own schema of the field says
 * (`keyedSchema`): a colour's, one of its numbers; undefined where the engine's table holds no
 * number there, or before it is read. What Details draws its row by, and what a key's value is
 * checked against.
 */
export function channelSchema(
  schema: EngineSchema | null,
  { target, field, type }: Pick<FieldTrack, 'target' | 'field' | 'type'>,
): FieldSchema | undefined {
  const spec = schema ? keyedSchema(schema, target, field) : undefined
  const one = type === 'color' || type === 'linearColor' ? spec?.items : spec
  return one?.type === 'number' || one?.type === 'integer' ? one : undefined
}

/** A track of `kind` as an error names it: its field's `target.field`, else its property's. */
export const trackLabel = (kind: TrackKind): string =>
  kind.property === 'field' ? `${kind.target}.${kind.field}` : `A ${kind.property} track`

/**
 * Why `value` is no key of a track of `kind`, null where it is one: what `levelSequence.addKey`
 * and `levelSequence.editKeys` both refuse. An option's rank its list lacks, a held state other
 * than 0 or 1 (off or on), a number the engine's own rule of the field refuses — whole for an
 * integer, within its bounds (`valueRefusal`), given the engine's `schema`.
 */
export function keyRefusal(
  schema: EngineSchema | null,
  kind: TrackKind,
  value: number,
): string | null {
  const name = trackLabel(kind)
  if (kind.property === 'field' && kind.options) {
    const { options } = kind
    if (Number.isInteger(value) && value >= 0 && value < options.length) return null
    return `${name} keys one of its options by its rank, 0 to ${options.length - 1} (${options.join(', ')}), not ${value}`
  }
  if (trackFacts(kind).holds)
    return value === 0 || value === 1 ? null : `${name} keys 0 or 1, off or on, not ${value}`
  const channel = kind.property === 'field' ? channelSchema(schema, kind) : undefined
  const refusal = channel ? valueRefusal(channel, value) : null
  return refusal ? `${name} ${refusal.text}, not ${value}` : null
}

/**
 * Every engine setting of `actor` a field track can key, target by target. `object`, the actor's
 * engine object in the viewport where there is one, says what it wears and holds now.
 */
export function keyableFields(
  schema: EngineSchema,
  actor: Actor,
  object: Object3D | null = null,
): KeyableField[] {
  const table = schema.objectDefaults
  if (!table) return []
  return fieldTargetsOf(actor.kind).flatMap(target =>
    listedFields(schema, table, actor, target, object).flatMap(
      ({ field, spec, fresh }): KeyableField[] => {
        const type = typeOf(spec)
        if (!type || LEFT_OUT.has(field)) return []
        const options = optionsOf(spec) ?? undefined
        const made = channelsOf(fresh, type, options)
        const unset = spec.nullable === true && documentValue(actor, target, field) === undefined
        return [
          {
            target,
            field,
            type,
            channels: trackFacts({ property: 'field', target, field, type }).channels,
            ...(made.some(one => one !== undefined)
              ? { default: made.map(one => one ?? null) }
              : {}),
            ...(options ? { options } : {}),
            ...bounds(onFloor(spec, target, field)),
            ...(unset ? { unset } : {}),
          },
        ]
      },
    ),
  )
}

/** The bounds, notch and unit a field's schema gives, those it gives only. */
function bounds(
  field: FieldSchema,
): Pick<
  KeyableField,
  'minimum' | 'maximum' | 'exclusiveMinimum' | 'exclusiveMaximum' | 'step' | 'unit'
> {
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, step, unit } = field
  const items = field.items?.minimum
  return {
    ...(minimum !== undefined ? { minimum } : items !== undefined ? { minimum: items } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
    ...(exclusiveMinimum !== undefined ? { exclusiveMinimum } : {}),
    ...(exclusiveMaximum !== undefined ? { exclusiveMaximum } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(unit !== undefined ? { unit } : {}),
  }
}

/** The track a keyable field keys: its field's name and type, and an option's list. */
export const fieldKind = ({ target, field, type, options }: KeyableField): TrackKind => ({
  property: 'field',
  target,
  field,
  type,
  ...(options ? { options: [...options] } : {}),
})

/** The keyable field of `actor` that `target` and `field` name, or why there is none. */
export function keyableField(
  schema: EngineSchema,
  actor: Actor,
  object: Object3D | null,
  target: FieldTarget,
  field: string,
): KeyableField | string {
  if (!fieldTargetsOf(actor.kind).includes(target))
    return `A ${actor.kind} actor has no ${target}: its targets are ${fieldTargetsOf(actor.kind).join(', ') || 'none'}`
  const found = keyableFields(schema, actor, object).find(
    one => one.target === target && one.field === field,
  )
  return (
    found ??
    `${actor.name} has no keyable ${target} field ${field}: levelSequence.fields lists those it has`
  )
}

/**
 * The options the keys of an enum `track` hold — by name, in its own list — that `field`'s list,
 * the engine's now, no longer has.
 */
function droppedOptions(track: FieldTrack, field: KeyableField): string[] {
  const listed = new Set(field.options)
  const held = track.channels.flatMap(channel =>
    channel.keys.map(key => track.options?.[Math.round(key.value)]),
  )
  return [...new Set(held)].filter(
    (option): option is string => option !== undefined && !listed.has(option),
  )
}

/**
 * Why a field track plays nothing on `actor`, null when it plays: an actor of another kind, a
 * field its object no longer has or holds as another type — the engine changed, the mesh wears
 * another material —, what the sequence player then leaves out (`sequenceSpec.ts`); an option its
 * keys hold that the engine no longer lists, which those keys set nothing with.
 */
export function skippedBecause(
  schema: EngineSchema,
  actor: Actor,
  object: Object3D | null,
  track: FieldTrack,
): string | null {
  const { target, field, type } = track
  if (!appliesTo(track, actor.kind)) return `a ${actor.kind} actor has no ${target}`
  const found = keyableField(schema, actor, object, target, field)
  if (typeof found === 'string') return `${target} has no keyable field ${field} now`
  if (found.type !== type) return `${target}.${field} holds a ${found.type} now, not a ${type}`
  const dropped = droppedOptions(track, found)
  if (dropped.length > 0)
    return `the engine no longer lists ${dropped.join(', ')} among the options of ${target}.${field} (${found.options?.join(', ')}): a key holding ${dropped.length > 1 ? 'one of them' : 'it'} sets nothing`
  // What the viewport's object wears says the last word — its own material, never the stand-in a
  // display mode draws it in —: a material file's kind may lack it, a field left unset holds
  // nothing yet.
  const owners = object ? fieldOwners(target, actor, object, null, ownMaterialsOf) : []
  const holds =
    owners.length > 0 ? owners.some(owner => holdsType(owner, field, type)) : !found.unset
  if (holds) return null
  return found.unset
    ? `the engine leaves ${target}.${field} unset until the actor gives it a value (engine.setActorFields)`
    : `the ${target} it has now holds no ${type} ${field}`
}
