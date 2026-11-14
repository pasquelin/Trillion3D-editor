import type { Object3D } from 'trillion3d'
import { create } from 'zustand'
import type { EngineSchema } from '@/engine/engineSchema'
import { nextFrame } from '@/helpers/nextFrame'
import type { Actor } from '@/model/level'
import { sameButPose } from '@/model/sameButPose'
import { onMaterialBuilt } from '@/runtime/materialFiles'
import { useProjectStore } from '@/stores/project'
import { keyableFields, wornKindOf, type KeyableField } from './keyableFields'

/**
 * How many builds of each material file have landed, by path: a mesh wearing one may wear another
 * kind of material since — a file read late, an edit of its kind —, and so key other settings.
 * Counted a frame after the build is told, every wearer of it dressed by then.
 */
const landed = create<Readonly<Record<string, number>>>(() => ({}))

let hearing = false

/** Heard from the first reader on, for the page's life: one listener each, never let go. */
function hear(): void {
  if (hearing) return
  hearing = true
  onMaterialBuilt(path =>
    nextFrame(() => landed.setState(held => ({ [path]: (held[path] ?? 0) + 1 }))),
  )
  // Another project: none of the last one's actors is listed again.
  useProjectStore.subscribe((state, before) => {
    if (state.fs !== before.fs) listed.clear()
  })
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
  /** The kind of material its object wore (`wornKindOf`); undefined where it showed none. */
  worn: string | undefined
  /** The actor it was listed for, as it last stood: one moved since lists the same. */
  actor: Actor
  fields: ReadonlyMap<string, KeyableField>
}

/** The last list of each actor, by id — a gizmo step makes a new actor object, which keeps it —,
 *  the project's alone. */
const listed = new Map<string, Listed>()

/**
 * The settings of `actor` a track keys (`keyableFields`), by `target.field`, as `object` — its
 * object in the view, null where none is shown — wears its material: listed once for what they
 * depend on, whichever reader asks first — the actor but its place (a drag lists nothing), the kind
 * of material its object wears now, the engine's table, the builds landed of the material file it
 * wears —, and again once one of them changes.
 */
export function keyablesOf(
  schema: EngineSchema,
  actor: Actor,
  object: Object3D | null,
): ReadonlyMap<string, KeyableField> {
  const builds = landedOf(actor)
  const worn = wornKindOf(object)
  const held = listed.get(actor.id)
  if (
    held &&
    held.schema === schema &&
    held.landed === builds &&
    held.worn === worn &&
    sameButPose(held.actor, actor)
  ) {
    // The actor as it stands now: the next reader of this step finds the very same.
    held.actor = actor
    return held.fields
  }
  const fields = new Map(
    keyableFields(schema, actor, object).map(field => [`${field.target}.${field.field}`, field]),
  )
  listed.set(actor.id, { schema, landed: builds, worn, actor, fields })
  return fields
}
