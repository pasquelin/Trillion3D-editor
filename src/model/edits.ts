import { withFields, withoutNulls } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import {
  Actor,
  type EngineOverrides,
  LIGHTS,
  type Level,
  LevelSettings,
  type PlayerPatch,
  type LightType,
  type MaterialDesc,
  type Transform,
} from './level'
import { engineFieldsRefused, mergedInto, type EngineTarget } from './engineFields'
import { lightTypePatch, newId, uniqueName } from './factory'
import {
  actorById,
  actorsById,
  childrenOf,
  isWithin,
  parentsFirst,
  subtreeIds,
  topmost,
} from './hierarchy'
import { withSkyParts } from './skyParts'
import { composedTransform } from './transforms'

/**
 * Pure edits of a level: each takes a level and returns the next one, sharing what did not
 * change. The store wraps them in undoable commands (`stores/level.ts`); the actions validate
 * their inputs first (`features/level/actions.ts`).
 */

export function addActors(level: Level, actors: readonly Actor[]): Level {
  const taken = level.actors.map(actor => actor.name)
  const named = actors.map(actor => {
    const name = uniqueName(actor.name, taken)
    taken.push(name)
    return name === actor.name ? actor : { ...actor, name }
  })
  return { ...level, actors: parentsFirst([...level.actors, ...named]) }
}

export function removeActors(level: Level, ids: readonly string[]): Level {
  const gone = new Set(ids.flatMap(id => subtreeIds(level, id)))
  return { ...level, actors: level.actors.filter(actor => !gone.has(actor.id)) }
}

/** `patchedActor` applied to the actor `id` of the level. */
export function patchActor(level: Level, id: string, patch: Record<string, unknown>): Level {
  const actor = actorById(level, id)
  if (!actor) throw new Error(`No actor with id ${id}`)
  if (actor.kind === 'mesh' && actor.materialShare && 'material' in patch)
    return patchActors(level, [[id, patch]])
  return replaceActor(level, patchedActor(actor, patch))
}

/**
 * `patchActor` for each `[id, patch]` in turn, the level walked once rather than once per actor,
 * since a multi-selection's scrub step patches them all. An id named twice takes both patches, the
 * first refused stops.
 */
export function patchActors(
  level: Level,
  patches: Iterable<readonly [string, Record<string, unknown>]>,
): Level {
  const byId = actorsById(level)
  const patched = new Map<string, Actor>()
  // A model's material is one, whichever of its objects is edited: by `materialShare`, the
  // material as checked on the one edited.
  const shared = new Map<string, MaterialDesc>()
  for (const [id, patch] of patches) {
    const actor = patched.get(id) ?? byId.get(id)
    if (!actor) throw new Error(`No actor with id ${id}`)
    const next = patchedActor(actor, patch)
    patched.set(id, next)
    if (next.kind === 'mesh' && next.materialShare && 'material' in patch)
      shared.set(next.materialShare, next.material)
  }
  const wearing = (actor: Actor): Actor | undefined => {
    const material = actor.kind === 'mesh' && actor.materialShare && shared.get(actor.materialShare)
    return material && actor.kind === 'mesh' ? { ...actor, material } : undefined
  }
  return {
    ...level,
    actors: level.actors.map(
      actor => patched.get(actor.id) ?? (shared.size ? wearing(actor) : undefined) ?? actor,
    ),
  }
}

/**
 * `patch` laid over `fields` as `level.updateActor` lays it over an actor: a nested object merges
 * into the one held, and a nested field patched to null is cleared — a material's map taken off,
 * an optic unset. On a record not held yet there is nothing to clear: the null goes, not the edit.
 * Over `{}`, a record written whole (a button's click) reads its nested nulls the same way.
 */
export function patchedFields(
  fields: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...fields }
  for (const [key, value] of Object.entries(patch)) {
    const current = merged[key]
    merged[key] =
      isPlainRecord(current) && isPlainRecord(value)
        ? withoutNulls({ ...current, ...value })
        : current === undefined && isPlainRecord(value)
          ? withoutNulls(value)
          : value
  }
  return merged
}

/**
 * `patch` merged over the actor — nested objects (transform, material, size) one level deep,
 * `engine` two — and checked against the actor schema: an edit cannot leave an invalid actor, and
 * a new actor's `{ material: { color } }` keeps the other defaults.
 */
export function patchedActor(actor: Actor, given: Record<string, unknown>): Actor {
  const refused = engineFieldsRefused(actor, given.engine)
  if (refused) throw new Error(refused)
  // A light turned into another type takes the unit that type reads, unless the patch names one.
  const retyped =
    actor.kind === 'light' && isLightType(given.light) && given.light !== actor.light
      ? lightTypePatch(actor, given.light)
      : {}
  const patch = { ...retyped, ...given }
  const merged = patchedFields(actor, patch)
  // `engine` holds one object per engine class: merged a level deeper, so a field set on the
  // material keeps the others.
  if (isPlainRecord(actor.engine) && isPlainRecord(patch.engine))
    merged.engine = mergeTwoDeep(actor.engine, patch.engine)
  merged.id = actor.id
  merged.kind = actor.kind
  const parsed = Actor.safeParse(merged)
  if (!parsed.success)
    throw new Error(
      `Invalid change to ${actor.name}: ${parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    )
  return sharingUnchanged(actor, parsed.data)
}

/**
 * `next` holding `actor`'s own objects where they read the same: the schema's parse builds every
 * nested object anew, which a view kept on identity (`sameButPose`) would take for a change.
 */
function sharingUnchanged(actor: Actor, next: Actor): Actor {
  // `as`: an actor is a record of its fields, read here by key.
  const before = actor as Record<string, unknown>
  const shared: Record<string, unknown> = {}
  for (const key in next) {
    const value: unknown = next[key as keyof Actor] // `as`: `key` is one of `next`'s own fields
    shared[key] = plainEqual(before[key], value) ? before[key] : value
  }
  return shared as Actor // `next`'s own keys and values, the schema's output
}

/**
 * Two values of plain JSON equal all the way down, without allocating: what a scrub step over a
 * few hundred actors compares, 2 ms of its 5 with `sameValues`' entries and Maps.
 */
function plainEqual(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true
  if (!isPlainRecord(one) && !Array.isArray(one)) return false
  if (Array.isArray(one)) {
    if (!Array.isArray(other) || one.length !== other.length) return false
    for (let at = 0; at < one.length; at += 1) if (!plainEqual(one[at], other[at])) return false
    return true
  }
  if (!isPlainRecord(other)) return false
  let keys = 0
  for (const key in one) {
    if (!Object.hasOwn(one, key)) continue
    keys += 1
    if (!Object.hasOwn(other, key) || !plainEqual(one[key], other[key])) return false
  }
  for (const key in other) if (Object.hasOwn(other, key)) keys -= 1
  return keys === 0
}

const isLightType = (value: unknown): value is LightType => LIGHTS.some(light => light === value)

export function replaceActor(level: Level, next: Actor): Level {
  return { ...level, actors: level.actors.map(actor => (actor.id === next.id ? next : actor)) }
}

export function setTransforms(level: Level, moves: ReadonlyMap<string, Transform>): Level {
  return {
    ...level,
    actors: level.actors.map(actor => {
      const transform = moves.get(actor.id)
      return transform ? { ...actor, transform } : actor
    }),
  }
}

/** Moves `ids` under `parentId` (null: the level's root), after its other children, the new
 *  parent staying where it is. Refuses a move into its own subtree. Transforms stay local: a
 *  moved actor keeps its relative numbers. */
export function reparent(level: Level, ids: readonly string[], parentId: string | null): Level {
  return reorderActors(level, ids, parentId, Number.POSITIVE_INFINITY)
}

/** `actor` with the other actors its own fields name under the ids `renamed` gives them: a joint's
 *  two bodies, a Sequence Player's trigger and stand-ins, what a mirror leaves out, the waters
 *  an exclusion is about, the bones a skinned mesh bends by. */
function withReferences(actor: Actor, renamed: (id: string) => string): Actor {
  if (actor.kind === 'sequencePlayer')
    return {
      ...actor,
      ...(actor.trigger && { trigger: renamed(actor.trigger) }),
      ...(actor.bindings && {
        bindings: Object.fromEntries(
          Object.entries(actor.bindings).map(([binding, id]) => [binding, renamed(id)]),
        ),
      }),
    }
  if (actor.kind === 'planarReflection' && actor.hiddenActors)
    return { ...actor, hiddenActors: actor.hiddenActors.map(renamed) }
  if (actor.kind === 'waterExclusion' && actor.waters)
    return { ...actor, waters: actor.waters.map(renamed) }
  if (actor.kind === 'mesh' && actor.skin)
    return { ...actor, skin: { ...actor.skin, joints: actor.skin.joints.map(renamed) } }
  if (actor.kind !== 'constraint') return actor
  return {
    ...actor,
    actorA: renamed(actor.actorA),
    ...(actor.actorB && { actorB: renamed(actor.actorB) }),
  }
}

/** The level whose actors name others by the ids `fresh` gives them: an actor that leaves for a
 *  sequence, or comes back from it, is the same one to a mirror that hides it. */
export function renameReferences(level: Level, fresh: ReadonlyMap<string, string>): Level {
  const renamed = (id: string): string => fresh.get(id) ?? id
  return { ...level, actors: level.actors.map(actor => withReferences(actor, renamed)) }
}

/**
 * `actors` as new ones: fresh ids for every actor and component, the parents, a joint's two
 * bodies, a Sequence Player's trigger and stand-ins and what a mirror leaves out following the
 * copies — so two copies are two separate sets, each joint holding its own pair. An actor named but
 * left out of `actors` is kept. Answers each original's copy id too.
 */
export function freshCopies(actors: readonly Actor[]): {
  actors: Actor[]
  fresh: ReadonlyMap<string, string>
} {
  const fresh = new Map(actors.map(actor => [actor.id, newId()]))
  const renamed = (id: string): string => fresh.get(id) ?? id
  const copies = actors.map((actor): Actor => {
    const copy: Actor = {
      ...structuredClone(actor),
      id: renamed(actor.id),
      parentId: actor.parentId === null ? null : renamed(actor.parentId),
      components: actor.components.map(component => ({
        ...structuredClone(component),
        id: newId('c'),
      })),
    }
    return withReferences(copy, renamed)
  })
  return { actors: copies, fresh }
}

/** Copies of `ids` and their subtrees, with fresh ids and names, at the very same place unless
 *  `offset` nudges them (as AI Desktop Studio duplicates). Returns the level and the copies' root
 *  ids (what the selection moves to). */
export function duplicateActors(
  level: Level,
  ids: readonly string[],
  offset: readonly [number, number, number] = [0, 0, 0],
): { level: Level; ids: string[] } {
  const sources: Actor[] = []
  const roots = new Set<string>()
  const taken = new Set<string>()
  for (const rootId of ids)
    for (const id of subtreeIds(level, rootId)) {
      const source = actorById(level, id)
      if (!source || taken.has(id)) continue
      taken.add(id)
      sources.push(source)
      if (id === rootId) roots.add(id)
    }
  const { actors, fresh } = freshCopies(sources)
  const copies = actors.map((copy, at): Actor => {
    const source = sources[at]
    if (!source || !roots.has(source.id)) return copy
    const [x, y, z] = source.transform.position
    // A root stays beside its original, under the same parent, nudged by `offset`.
    const position: Transform['position'] = [x + offset[0], y + offset[1], z + offset[2]]
    return { ...copy, parentId: source.parentId, transform: { ...source.transform, position } }
  })
  return {
    level: addActors(level, copies),
    ids: [...roots].flatMap(id => fresh.get(id) ?? []),
  }
}

function refuseUnder(level: Level, ids: readonly string[], parentId: string | null): void {
  if (parentId && !actorById(level, parentId)) throw new Error(`No actor with id ${parentId}`)
  for (const id of ids)
    if (parentId && isWithin(level, parentId, id))
      throw new Error('An actor cannot be moved under itself or its own children')
}

/**
 * Moves a batch under `parentId` (null: the root) and to a place among its children, as AI
 * Desktop Studio's `reorderNodes`: `index` counts those children once the WHOLE batch has left
 * them, which is what the Outliner's drop line reports — so the batch is lifted together and put
 * back together, contiguous and in the order given. Each subtree travels whole, so a parent never
 * trails its children in the array.
 */
export function reorderActors(
  level: Level,
  ids: readonly string[],
  parentId: string | null,
  index: number,
): Level {
  const roots = topmost(
    level,
    ids.filter(id => actorById(level, id)),
  )
  refuseUnder(level, roots, parentId)
  const taken = new Set<string>()
  const carried: Actor[] = []
  for (const rootId of roots) {
    const own = new Set(subtreeIds(level, rootId))
    for (const actor of level.actors) {
      if (!own.has(actor.id) || taken.has(actor.id)) continue
      taken.add(actor.id)
      carried.push(actor.id === rootId ? { ...actor, parentId } : actor)
    }
  }
  const rest = level.actors.filter(actor => !taken.has(actor.id))
  const before = rest.filter(actor => actor.parentId === parentId)[index]
  const at = before ? rest.indexOf(before) : rest.length
  return { ...level, actors: parentsFirst([...rest.slice(0, at), ...carried, ...rest.slice(at)]) }
}

/**
 * Hangs `ids` from `group`, which joins the level beside them — under their parent when they
 * share one, at the root when they do not, as AI Desktop Studio's `groupNodes` — and at the place
 * of the first of them, so the list does not jump. Only the topmost of the selection move: a
 * child whose parent is grouped too comes along already. The members keep their local numbers,
 * as `reparent` does, and the group starts where its parent is.
 */
export function groupActors(level: Level, ids: readonly string[], group: Actor): Level {
  const roots = topmost(
    level,
    ids.filter(id => actorById(level, id)),
  )
  if (roots.length === 0) throw new Error('Nothing to group: give ids or select actors')
  const parents = new Set(roots.map(id => actorById(level, id)?.parentId ?? null))
  const parentId = parents.size === 1 ? ([...parents][0] ?? null) : null
  // In the level's order, whatever order they were picked in: grouping does not shuffle them.
  const place = (id: string) => level.actors.findIndex(actor => actor.id === id)
  const members = [...roots].sort((one, other) => place(one) - place(other))
  const at = place(members[0] ?? '')
  // Through `addActors` for its unique name, then set at the place of the first member.
  const named = addActors(level, [{ ...group, parentId }]).actors.at(-1) ?? group
  const actors = [...level.actors.slice(0, at), named, ...level.actors.slice(at)]
  return reparent({ ...level, actors }, members, group.id)
}

/**
 * Takes the children of each group in `ids` out of it, into the group's parent and at the
 * group's place there, then removes the group. A group the hand moved or turned holds its
 * children where they stand, so each carries the group's transform out with it. Actors of
 * another kind are left alone. Returns the level and the freed children.
 */
export function ungroupActors(
  level: Level,
  ids: readonly string[],
): { level: Level; ids: string[] } {
  let next = level
  const freed: string[] = []
  for (const id of ids) {
    const group = actorById(next, id)
    if (group?.kind !== 'group') continue
    const children = childrenOf(next, id)
    const place = childrenOf(next, group.parentId).findIndex(actor => actor.id === id)
    const carried = new Map(
      children.map(child => [child.id, composedTransform(group.transform, child.transform)]),
    )
    next = reorderActors(
      setTransforms(next, carried),
      children.map(child => child.id),
      group.parentId,
      place,
    )
    next = { ...next, actors: next.actors.filter(actor => actor.id !== id) }
    freed.push(...children.map(child => child.id))
  }
  return { level: next, ids: freed }
}

/** A player whose character fields have all been taken away holds none: it plays its project's. */
export function withoutEmptyCharacter<T extends { character?: Record<string, unknown> }>(
  player: T,
): T {
  if (!player.character || Object.keys(player.character).length > 0) return player
  const { character: _none, ...rest } = player
  return rest as T // the same player, the empty map taken off
}

/** A change of a scene's settings; its player is merged into the scene's (`updateSettings`). */
type SettingsPatch = Partial<Omit<LevelSettings, 'player'>> & { player?: PlayerPatch }

/**
 * A settings patch as it lands: what it hangs or takes down moves the sky's parts with it
 * (`withSkyParts`), and its player is merged into the scene's — the fields it does not name stay,
 * those it gives null go —, whoever writes it, in the same step.
 */
export function updateSettings(level: Level, patch: SettingsPatch): Level {
  const { player, ...rest } = patch
  return {
    ...level,
    settings: {
      ...level.settings,
      ...withSkyParts(level.settings, rest),
      ...(player && {
        player: withoutEmptyCharacter(
          LevelSettings.shape.player.parse(mergedInto(level.settings.player, player)),
        ),
      }),
    },
  }
}

/** `patch` merged two deep, a key it sets to null taken away; a null already held — a field's
 *  « none » (`withEngineNones`) — stays. */
function mergeTwoDeep(current: Record<string, unknown>, patch: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    const inner = out[key]
    out[key] = isPlainRecord(inner) && isPlainRecord(value) ? withFields(inner, value) : value
  }
  return out
}

/**
 * `level` with the engine fields `fields` of `target` held as `null` on each actor of `ids`: a
 * value of their own, the engine's « none » (`FieldSchema.none`: an open differential), which a
 * patch's null, a reset, would take away.
 */
export function withEngineNones(
  level: Level,
  ids: ReadonlySet<string>,
  target: EngineTarget,
  fields: readonly string[],
): Level {
  if (fields.length === 0) return level
  const nones = Object.fromEntries(fields.map(field => [field, null]))
  return {
    ...level,
    actors: level.actors.map(actor => {
      if (!ids.has(actor.id)) return actor
      const engine: EngineOverrides = { ...actor.engine }
      engine[target] = { ...engine[target], ...nones }
      return { ...actor, engine }
    }),
  }
}
