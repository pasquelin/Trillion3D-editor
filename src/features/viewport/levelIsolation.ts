import { isolate, isolating, NOTHING_ISOLATED, type Isolation } from '@/engines/scene/isolation'
import { subtreeIds } from '@/model/hierarchy'
import type { Level } from '@/model/level'

/**
 * AI Desktop Studio's `sceneVisibility.ts`, on the level's actors: the isolation a selection asks
 * for, its subtrees and its ancestors kept — the engine hides a subtree with its parent, so an
 * actor kept under a group that is not would still be invisible.
 */
export function isolationFor(
  level: Level,
  ids: readonly string[],
  held: Isolation = NOTHING_ISOLATED,
): Isolation {
  const parentOf = new Map(level.actors.map(actor => [actor.id, actor.parentId]))
  const under = new Set(ids.flatMap(id => subtreeIds(level, id)))
  return isolate(
    held,
    ids,
    () => under,
    id => {
      const found: string[] = []
      for (let at = parentOf.get(id); at; at = parentOf.get(at)) found.push(at)
      return found
    },
  )
}

/**
 * What the isolate key and button do, in and back out — read through `isolating`, so the key that
 * leaves an isolation leaves a hide as well, as the studio's does.
 */
export function toggledIsolation(held: Isolation, level: Level, ids: readonly string[]): Isolation {
  return isolating(held) ? NOTHING_ISOLATED : isolationFor(level, ids)
}

/** The isolation as an agent reads it: the ids left on screen, and those hidden one by one. */
export function isolationReport(held: Isolation): { isolated: string[] | null; hidden: string[] } {
  return { isolated: held.only ? [...held.only] : null, hidden: [...held.hidden] }
}
