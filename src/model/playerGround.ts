import { sameOrder } from '@shared/collections'
import { SHAPE_SIZES } from './factory'
import { actorsById } from './hierarchy'
import { isOnFoot, type Actor, type ActorOf, type Level, type Transform, type Vec3 } from './level'
import { playerStartOf } from './playerStart'
import { hungTransform } from './mounts'
import { composedTransform, placedPoints } from './transforms'

/**
 * Whether the character a game makes has something to land on. A mesh holds it only through a
 * static or kinematic body (Details > Physics): a floor left at None is drawn and walked through,
 * in play mode and in an exported game alike, then Kill Z sends the body back to its start. Said
 * before Play (the Problems panel) and when a game starts (its log), since a fall looks like a bug.
 */

/** Metres a body's bottom may sit above the feet and still be under them: the rig lifts 2 cm. */
const FOOTING = 0.05

type Box = { min: Vec3; max: Vec3 }

/**
 * Where an actor stands in the world, its parents' transforms folded in — each child hung where
 * its parent hangs it, on a rig's mount (`hungTransform`).
 */
export function worldTransformOf(level: Pick<Level, 'actors'>, actor: Actor): Transform {
  const byId = actorsById(level)
  let transform = actor.transform
  const seen = new Set([actor.id])
  let parent = actor.parentId ? byId.get(actor.parentId) : undefined
  while (parent && !seen.has(parent.id)) {
    seen.add(parent.id)
    transform = composedTransform(parent.transform, hungTransform(parent, transform))
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
  }
  return transform
}

/** Half the shape's extent on each local axis, a missing size at the shape's default. */
export function halfExtentsOf(actor: ActorOf<'mesh'>): Vec3 {
  const at = (name: string) => {
    const value = actor.size[name]
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : (SHAPE_SIZES[actor.shape][name] ?? 0)
  }
  switch (actor.shape) {
    case 'box':
      return [at('width') / 2, at('height') / 2, at('depth') / 2]
    case 'sphere':
      return [at('radius'), at('radius'), at('radius')]
    case 'cylinder': {
      const radius = Math.max(at('radiusTop'), at('radiusBottom'))
      return [radius, at('height') / 2, radius]
    }
    case 'cone':
      return [at('radius'), at('height') / 2, at('radius')]
    case 'torus':
      return [at('radius') + at('tube'), at('radius') + at('tube'), at('tube')]
    case 'plane':
      return [at('width') / 2, at('height') / 2, 0]
    case 'capsule':
      return [at('radius'), at('length') / 2 + at('radius'), at('radius')]
  }
}

/**
 * Each mesh's world box with the parents it was placed under, kept while the mesh and each of
 * them are the same objects: a gizmo step makes one new actor, so it places one box again.
 */
const boxes = new WeakMap<Actor, { parents: readonly Actor[]; box: Box }>()

/** The actors above `actor`, nearest first, a parent loop cut where `worldTransformOf` cuts it. */
function parentsOf(level: Level, actor: Actor): Actor[] {
  const byId = actorsById(level)
  const parents: Actor[] = []
  let parent = actor.parentId ? byId.get(actor.parentId) : undefined
  while (parent && parent.id !== actor.id && !parents.includes(parent)) {
    parents.push(parent)
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
  }
  return parents
}

/** The world box round a mesh, as placed last while nothing above it moved. */
function worldBoxOf(level: Level, actor: ActorOf<'mesh'>): Box {
  const parents = parentsOf(level, actor)
  const held = boxes.get(actor)
  if (held && sameOrder(held.parents, parents)) return held.box
  const box = placedBoxOf(level, actor)
  boxes.set(actor, { parents, box })
  return box
}

/** The world box round a mesh: a body's shape never reaches past its drawn one. */
function placedBoxOf(level: Level, actor: ActorOf<'mesh'>): Box {
  const placed = worldTransformOf(level, actor)
  const [hx, hy, hz] = halfExtentsOf(actor)
  const corners = placedPoints(
    placed,
    [-1, 1].flatMap(sx =>
      [-1, 1].flatMap(sy => [-1, 1].map((sz): Vec3 => [sx * hx, sy * hy, sz * hz])),
    ),
  )
  const along = (axis: number, pick: (...values: number[]) => number) =>
    pick(...corners.map(corner => corner[axis] ?? 0))
  return {
    min: [along(0, Math.min), along(1, Math.min), along(2, Math.min)],
    max: [along(0, Math.max), along(1, Math.max), along(2, Math.max)],
  }
}

/**
 * The Player Start the game's character begins on, when nothing under it can hold the body: no
 * static or kinematic mesh over its feet and above Kill Z, no terrain round it. A model counts
 * as ground anywhere, because its compiled colliders are in its files, not in the level; a
 * vehicle or aircraft game drives its avatar and makes no character.
 */
export function startOverNothing(level: Level): ActorOf<'playerStart'> | null {
  const { mode, avatar } = level.settings.player
  const driven = level.actors.find(actor => actor.name === avatar)
  if (!isOnFoot(mode) && driven?.kind === 'mesh') return null
  const start = playerStartOf(level)
  if (!start) return null
  const [x, y, z] = worldTransformOf(level, start).position
  const { killZ } = level.settings
  // The cheap answers first: a terrain round it, a model anywhere.
  const terrain = (level.world?.layers ?? []).some(
    layer =>
      layer.kind === 'relief' &&
      layer.enabled &&
      x >= layer.origin.x &&
      x <= layer.origin.x + layer.size.x &&
      z >= layer.origin.z &&
      z <= layer.origin.z + layer.size.z,
  )
  if (terrain) return null
  // What hangs under the Player Start is the character's look, carried with it.
  const carried = carriedBy(level, start.id)
  const others = level.actors.filter(actor => !carried.has(actor.id))
  if (others.some(actor => actor.kind === 'model')) return null
  const held = others.some(actor => {
    if (actor.kind !== 'mesh' || (actor.physics !== 'static' && actor.physics !== 'kinematic'))
      return false
    const { min, max } = worldBoxOf(level, actor)
    const over = x >= min[0] && x <= max[0] && z >= min[2] && z <= max[2]
    return over && min[1] <= y + FOOTING && max[1] > killZ
  })
  return held ? null : start
}

/**
 * `id` and every actor under it, the level read once and a parent loop walked once: asking
 * `isWithin` of each actor walked the level again for every parent.
 */
function carriedBy(level: Level, id: string): ReadonlySet<string> {
  const children = new Map<string, string[]>()
  for (const actor of level.actors) {
    if (!actor.parentId) continue
    const siblings = children.get(actor.parentId)
    if (siblings) siblings.push(actor.id)
    else children.set(actor.parentId, [actor.id])
  }
  const carried = new Set([id])
  // A set visits what is added while it is walked, each id once.
  for (const one of carried) for (const child of children.get(one) ?? []) carried.add(child)
  return carried
}
