import type { Object3D } from 'trillion3d'
import { create } from 'zustand'
import type { EngineSchema } from '@/engine/engineSchema'
import { nextFrame } from '@/helpers/nextFrame'
import type { Actor } from '@/model/level'
import { onMaterialBuilt } from '@/runtime/materialFiles'
import { keyableFields, type KeyableField } from './keyableFields'

/**
 * How many builds of each material file have landed, by path: a mesh wearing one may wear another
 * kind of material since — a file read late, an edit of its kind —, and so key other settings.
 * Counted a frame after the build is told, every wearer of it dressed by then.
 */
const landed = create<Readonly<Record<string, number>>>(() => ({}))

let hearing = false

/** Heard from the first reader on, for the page's life: one listener, never let go. */
function hear(): void {
  if (hearing) return
  hearing = true
  onMaterialBuilt(path =>
    nextFrame(() => landed.setState(held => ({ [path]: (held[path] ?? 0) + 1 }))),
  )
}

/** The material file `actor` wears in place of its own: a mesh's alone. */
const fileOf = (actor: Actor | null): string | null =>
  actor?.kind === 'mesh' ? (actor.materialFile ?? null) : null

/** The builds landed of the material file `actor` wears; 0 for one wearing none. */
function landedOf(actor: Actor): number {
  hear()
  const path = fileOf(actor)
  return path ? (landed.getState()[path] ?? 0) : 0
}

/** The builds landed of the material file `actor` wears, its reader drawn again as one lands. */
export function useMaterialLanded(actor: Actor | null): number {
  hear()
  const path = fileOf(actor)
  return landed(state => (path ? (state[path] ?? 0) : 0))
}

type Listed = {
  schema: EngineSchema
  landed: number
  fields: ReadonlyMap<string, KeyableField>
}

const listed = new WeakMap<Actor, Listed>()

/**
 * The settings of `actor` a track keys (`keyableFields`), by `target.field`, as `object` — its
 * object in the view, asked only when they are listed — wears its material: listed once per actor
 * object, whichever reader asks first, and again once a build of the material file it wears lands,
 * which may put another kind of material on it.
 */
export function keyablesOf(
  schema: EngineSchema,
  actor: Actor,
  object: () => Object3D | null,
): ReadonlyMap<string, KeyableField> {
  const builds = landedOf(actor)
  const held = listed.get(actor)
  if (held && held.schema === schema && held.landed === builds) return held.fields
  const fields = new Map(
    keyableFields(schema, actor, object()).map(field => [`${field.target}.${field.field}`, field]),
  )
  listed.set(actor, { schema, landed: builds, fields })
  return fields
}
