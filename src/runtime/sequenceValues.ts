import type { Object3D } from 'trillion3d'
import type { Actor } from '@/model/level'
import { rigSettingOf } from '@/model/mounts'
import type { FieldTarget, FieldType, TrackKind } from '@/model/sequence'
import { channelsOfPacked, packedColour, toSrgb } from '@shared/domain/color'
import { withoutNulls } from '@shared/collections'
import { snap } from '@shared/numeric'
import { DEG } from '@shared/vec3'
import { fieldOwners, isColour } from './fieldOwners'
import { cineValueOf, lensFields, lensOf } from './lens'
import { lightParameters } from './lightParams'
import { materialRecipe } from './materialParams'
import { rigValueOf } from './mounts'
import { effectAt } from './particles/effects'

/** Four decimals: what a key holds is read back from an object, not carried to the last bit. */
const PRECISION = 0.0001

/** Each channel read, or undefined where nothing gives it. */
type ReadValues = (number | undefined)[]

/**
 * What the object shows now, one number per channel — what « Add key » keys, as a sequencer keys the
 * actor as it stands in the viewport. Without an object (no viewport), the scene file's values; a
 * field neither gives (one the engine works out, a camera's in the viewport) is undefined.
 */
export function currentValues(kind: TrackKind, actor: Actor, object: Object3D | null): ReadValues {
  switch (kind.property) {
    case 'transform': {
      if (!object) {
        const { position, rotation, scale } = actor.transform
        return [...position, ...rotation, ...scale]
      }
      const { position: p, rotation: r, scale: s } = object
      return [p.x, p.y, p.z, r.x / DEG, r.y / DEG, r.z / DEG, s.x, s.y, s.z].map(value =>
        snap(value, PRECISION),
      )
    }
    case 'visible':
      return [(object ? object.visible : actor.visible) ? 1 : 0]
    case 'active': {
      const effect = object ? effectAt(object) : null
      if (effect) return [effect.active ? 1 : 0]
      return [actor.kind === 'particleEffect' && actor.autoActivate === false ? 0 : 1]
    }
    // A spawnable's stand-in out of the view hangs from nothing (`standIns.ts`).
    case 'spawned':
      return [object && !object.parent ? 0 : 1]
    // A rig's, as its mount stands now — a sequence's, in a preview.
    case 'mountPosition':
    case 'armLength':
    case 'armPitch':
    case 'armYaw': {
      const held = object ? rigValueOf(object, kind.property) : null
      if (held !== null) return [snap(held, PRECISION)]
      return [rigSettingOf(actor, kind.property)]
    }
    case 'field': {
      const [owner] = object ? fieldOwners(kind.target, actor, object, null) : []
      const held = owner ? Reflect.get(owner, kind.field) : undefined
      // A camera's lens it names none of: what its cine camera holds, a focal length worked out
      // from its field of view keying the very picture it draws.
      const value =
        held ??
        documentValue(actor, kind.target, kind.field) ??
        (actor.kind === 'camera' && kind.target === 'camera'
          ? cineValueOf(actor, kind.field)
          : undefined)
      return channelsOf(value, kind.type, kind.options)
    }
  }
}

/**
 * What the editor writes in an actor's engine field of `target`, by the engine's name: the
 * values it models (a light's colour and strength, a material's own, a lens) under the engine
 * fields set by name (`actor.engine`). Undefined for one it leaves to the engine.
 */
export function documentValue(actor: Actor, target: FieldTarget, field: string): unknown {
  return documentFields(actor, target)[field]
}

/** Every field of `target` the editor writes in an actor (`documentValue`), by the engine's name. */
export function documentFields(
  actor: Actor,
  target: FieldTarget,
): Readonly<Record<string, unknown>> {
  const set = (fields: Record<string, unknown> | undefined) => withoutNulls(fields ?? {})
  if (target === 'light' && actor.kind === 'light')
    return { ...lightParameters(actor), ...set(actor.engine?.light) }
  // Its look: the fields its post-process sets, the others the world's.
  if (target === 'post') return actor.kind === 'camera' ? set(actor.postProcess) : {}
  if (target === 'camera' && actor.kind === 'camera') {
    const { fov, aspect, ...optics } = lensFields(lensOf(actor))
    // A focal length rules the field and the shape (`dressCine`): its own the one setting.
    const ruled = typeof actor.cine?.focalLength === 'number'
    return {
      ...optics,
      ...(ruled ? {} : { fov, ...(aspect === undefined ? {} : { aspect }) }),
      ...set(actor.cine),
    }
  }
  if (actor.kind !== 'mesh') return {}
  if (target === 'object') return { castShadow: actor.castShadow, ...set(actor.engine?.object) }
  const own = materialRecipe(actor.material, actor.shape === 'plane', actor.engine?.material)
  return { ...own.parameters, ...set(actor.engine?.material) }
}

/**
 * A field's value as its track's channels: a number, a bool as 0 or 1, an option as its rank in
 * `options`, a colour in sRGB from an engine colour (linear), a `#rrggbb` or a linear triple, a
 * scale per channel as it is.
 */
export function channelsOf(
  value: unknown,
  type: FieldType,
  options: readonly string[] = [],
): ReadValues {
  if (type === 'bool') return [typeof value === 'boolean' ? (value ? 1 : 0) : undefined]
  if (type === 'enum') {
    const rank = typeof value === 'string' ? options.indexOf(value) : -1
    return [rank >= 0 ? rank : undefined]
  }
  if (type === 'number' || type === 'integer')
    return [typeof value === 'number' ? snap(value, PRECISION) : undefined]
  const shown = type === 'color' ? srgbOf(value) : linearOf(value)
  return shown ? shown.map(channel => snap(channel, PRECISION)) : [undefined, undefined, undefined]
}

/** A colour's sRGB channels: a picked `#rrggbb`'s as they are, a linear one's converted. */
function srgbOf(value: unknown): readonly number[] | null {
  const packed = typeof value === 'string' ? packedColour(value) : null
  if (packed !== null) return channelsOfPacked(packed)
  return linearOf(value)?.map(toSrgb) ?? null
}

const isTriple = (value: unknown): value is readonly number[] =>
  Array.isArray(value) && value.length === 3 && value.every(part => typeof part === 'number')

/** A colour's linear channels: an engine colour's own, or a triple's (the schema's defaults). */
function linearOf(value: unknown): readonly number[] | null {
  if (isColour(value)) return [value.r, value.g, value.b]
  return isTriple(value) ? value : null
}
