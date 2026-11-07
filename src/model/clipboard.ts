import { freshCopies } from './edits'
import { actorById, subtreeIds, topmost } from './hierarchy'
import type { Actor, Level, Transform } from './level'
import { composedTransform } from './transforms'

/**
 * What a copy holds — AI Desktop Studio's scene clipboard, on the level's actors: whole subtrees,
 * their roots carried into the world so they land where they stood whatever level they reach:
 * a pasted actor lands at its own location.
 */
export type ActorClip = {
  /** Every copied actor, parents first; a root's transform is its world one. */
  actors: readonly Actor[]
  /** The ids of the topmost copied actors, in the order they were given. */
  roots: readonly string[]
}

/** Where an actor stands in the world: its transform folded through every parent above it. */
export function worldTransformOf(level: Level, id: string): Transform | null {
  const chain: Actor[] = []
  const seen = new Set<string>()
  for (let at = actorById(level, id); at && !seen.has(at.id);) {
    seen.add(at.id)
    chain.unshift(at)
    at = at.parentId ? actorById(level, at.parentId) : undefined
  }
  const [first, ...rest] = chain
  if (!first) return null
  return rest.reduce((world, actor) => composedTransform(world, actor.transform), first.transform)
}

/** The actors `ids` name and everything under them, a child of a copied parent taken once. */
export function clipOf(level: Level, ids: readonly string[]): ActorClip {
  const roots = topmost(
    level,
    ids.filter(id => actorById(level, id)),
  )
  const actors: Actor[] = []
  for (const rootId of roots) {
    for (const id of subtreeIds(level, rootId)) {
      const actor = actorById(level, id)
      if (!actor) continue
      const copy = structuredClone(actor)
      const world = id === rootId ? worldTransformOf(level, id) : null
      actors.push(world ? { ...copy, parentId: null, transform: world } : copy)
    }
  }
  return { actors, roots }
}

/**
 * The clip as actors new to a level: fresh ids for every actor and component, the parents and a
 * joint's two bodies following the copies — so pasting twice makes two separate sets, each joint
 * holding its own pair.
 */
export function pastedActors(clip: ActorClip): { actors: Actor[]; roots: string[] } {
  const { actors, fresh } = freshCopies(clip.actors)
  return { actors, roots: clip.roots.flatMap(id => fresh.get(id) ?? []) }
}
