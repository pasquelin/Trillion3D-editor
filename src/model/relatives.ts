import { actorById, subtreeIds } from './hierarchy'
import type { Level } from './level'

/**
 * Select children and Select all descendants: what hangs under `ids`, one level down or all the
 * way, the actors themselves left out — in the level's order.
 */
export function childrenOfAll(level: Level, ids: readonly string[], recursive: boolean): string[] {
  const parents = new Set(ids)
  const found = new Set<string>()
  for (const id of ids) {
    if (recursive) for (const under of subtreeIds(level, id).slice(1)) found.add(under)
  }
  if (!recursive)
    for (const actor of level.actors)
      if (actor.parentId && parents.has(actor.parentId)) found.add(actor.id)
  return level.actors.filter(actor => found.has(actor.id)).map(actor => actor.id)
}

/**
 * Select all of the same kind, on the editor's kinds: every actor of a kind the selection holds.
 * A mesh is matched by its shape too and a light by its type, as a class would tell them apart
 * (a Point Light is not a Spot Light).
 */
export function sameKindAs(level: Level, ids: readonly string[]): string[] {
  const kinds = new Set(ids.map(id => kindKey(level, id)).filter(key => key !== ''))
  return level.actors.filter(actor => kinds.has(kindKey(level, actor.id))).map(actor => actor.id)
}

function kindKey(level: Level, id: string): string {
  const actor = actorById(level, id)
  if (!actor) return ''
  if (actor.kind === 'mesh') return `mesh:${actor.shape}`
  if (actor.kind === 'light') return `light:${actor.light}`
  return actor.kind
}
