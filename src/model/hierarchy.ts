import { cachedOn } from '@/engines/core/cachedOn'
import type { Actor, Level } from './level'

export const actorById = (level: Level, id: string): Actor | undefined =>
  level.actors.find(actor => actor.id === id)

const indexes = new WeakMap<readonly Actor[], ReadonlyMap<string, Actor>>()

/**
 * The level's actors by id, built once per actor list and shared by every reader of it, so a
 * panel that looks up a whole selection at each gizmo step pays a map read per actor, not a `find`.
 */
export function actorsById(level: Pick<Level, 'actors'>): ReadonlyMap<string, Actor> {
  return cachedOn(indexes, level.actors, () => {
    const index = new Map<string, Actor>()
    // The first of a repeated id, as `actorById` finds it.
    for (const actor of level.actors) if (!index.has(actor.id)) index.set(actor.id, actor)
    return index
  })
}

export const childrenOf = (level: Level, parentId: string | null): Actor[] =>
  level.actors.filter(actor => actor.parentId === parentId)

const parents = new WeakMap<readonly Actor[], ReadonlySet<string>>()

/**
 * Whether `actor` hangs from a parent or holds children in `level`: through the level's parents,
 * gathered once per actor list, so a row asking at each gizmo step scans nothing.
 */
export function inHierarchy(level: Level, actor: Actor): boolean {
  const holding = cachedOn(
    parents,
    level.actors,
    () => new Set(level.actors.flatMap(one => (one.parentId ? [one.parentId] : []))),
  )
  return Boolean(actor.parentId) || holding.has(actor.id)
}

/** A stretch of a skeleton: a bone towards one of its child bones, or alone (`null`) at a leaf. */
type BoneLink = { bone: Actor; child: Actor | null }

const boneLinks = new WeakMap<readonly Actor[], readonly BoneLink[]>()

/**
 * The stretches of the level's skeleton, bone by bone — one per child bone, the hips towards the
 * spine and both legs, one alone for a bone with none —: what the view draws of it and what a
 * click on it is measured against. Built once per actor list.
 */
export function boneLinksOf(level: Level): readonly BoneLink[] {
  return cachedOn(boneLinks, level.actors, () => {
    const bones = level.actors.filter(actor => actor.kind === 'bone')
    const under = new Map<string, Actor[]>()
    for (const bone of bones) {
      if (!bone.parentId) continue
      const list = under.get(bone.parentId)
      if (list) list.push(bone)
      else under.set(bone.parentId, [bone])
    }
    return bones.flatMap((bone): BoneLink[] => {
      const children = under.get(bone.id)
      return children ? children.map(child => ({ bone, child })) : [{ bone, child: null }]
    })
  })
}

/** `id` and everything under it, parents first. */
export function subtreeIds(level: Level, id: string): string[] {
  const ids = [id]
  for (let i = 0; i < ids.length; i++)
    for (const actor of level.actors) if (actor.parentId === ids[i]) ids.push(actor.id)
  return ids
}

/** Whether `ancestorId` is `id` itself or one of its parents. */
export function isWithin(level: Level, id: string, ancestorId: string): boolean {
  let current: string | null = id
  const seen = new Set<string>()
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true
    seen.add(current)
    current = actorById(level, current)?.parentId ?? null
  }
  return false
}

/** The actors reordered so every parent comes before its children (what the engine needs). */
export function parentsFirst(actors: readonly Actor[]): Actor[] {
  const byId = new Map(actors.map(actor => [actor.id, actor]))
  const placed = new Set<string>()
  const ordered: Actor[] = []
  const place = (actor: Actor, depth: number) => {
    if (placed.has(actor.id) || depth > actors.length) return
    const parent = actor.parentId ? byId.get(actor.parentId) : undefined
    if (parent) place(parent, depth + 1)
    placed.add(actor.id)
    ordered.push(actor)
  }
  for (const actor of actors) place(actor, 0)
  return ordered
}

/** The selection with every actor whose ancestor is also selected dropped: moving a parent
 *  already moves its children. */
export function topmost(level: Level, ids: readonly string[]): string[] {
  const chosen = new Set(ids)
  return ids.filter(id => {
    let parent = actorById(level, id)?.parentId ?? null
    while (parent) {
      if (chosen.has(parent)) return false
      parent = actorById(level, parent)?.parentId ?? null
    }
    return true
  })
}
