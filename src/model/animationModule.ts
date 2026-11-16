import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { fieldsWhere } from '@shared/collections'
import { moduleOfField } from './kindModules'
import type { Actor, Level } from './level'

/**
 * A scene's animation and the engine module it is of: what its models play — a clip, a graph
 * (`animation`, `animator`) —, its cameras' lenses — the engine's cine camera (`cine`) with their
 * focus and focus plane —, read off the one table of the fields a module reads (`FIELD_MODULES`),
 * and the Level Sequence each Sequence Player plays.
 */

const ANIMATION = 'animation'

/** Each actor without the animation's fields, made once: an unchanged actor keeps its identity. */
const stilledActors = new WeakMap<Actor, Actor>()
/**
 * Each scene's actors so, made once: an edit that left them as they were — a terrain painted, a
 * foliage placed — keeps their list, which what draws the terrain and the foliage reads them by.
 */
const stilledLists = new WeakMap<readonly Actor[], Actor[]>()
/** Each scene with its actors so, made once: a world told the same scene builds nothing again. */
const stilledLevels = new WeakMap<Level, Level>()

/**
 * `actor` without what the animation alone reads: a model plays nothing and stands at rest, a
 * camera draws by its own field of view as a plain camera, a Sequence Player plays no sequence.
 */
function stilled<A extends Actor>(actor: A): A {
  const made = cachedOn(stilledActors, actor, () => {
    // `as`: the same actor less optional fields of its kind (every field the table names is).
    const kept = fieldsWhere<unknown>(actor, field => moduleOfField(field) !== ANIMATION) as Actor
    if (kept.kind === 'sequencePlayer') return { ...kept, sequence: undefined }
    return Object.keys(kept).length === Object.keys(actor).length ? actor : kept
  })
  // `as`: made from `actor` itself, whose kind it keeps.
  return made as A
}

/**
 * An actor as a world under a project of `modules` builds it: whole, or, while the project
 * switches the animation off, without its animation (`stilled`). What Details shows of a camera's
 * field reads it so.
 */
export const actorBuilt = <A extends Actor>(actor: A, modules: ProjectModules): A =>
  moduleOn(modules, ANIMATION) ? actor : stilled(actor)

/**
 * The scene as a world builds it under a project of `modules` — the editor's view and the motions
 * it plays, play, the exported game — and as Map Check reads it: whole, or, while the project
 * switches the animation off, still: no model plays a clip or a graph, no camera is the engine's
 * cine camera, no Sequence Player plays its sequence — nothing of it asked of the engine (which
 * refuses a graph, a sequence or a cine camera then), no clip nor graph read for a model. The
 * document keeps all of it, saved, and a world builds it again once the module is back. The one
 * place where whether a world plays the scene's animation is decided.
 */
export function animationBuilt<L extends Level>(level: L, modules: ProjectModules): L {
  if (moduleOn(modules, ANIMATION)) return level
  const made = cachedOn(stilledLevels, level, () => ({
    ...level,
    actors: cachedOn(stilledLists, level.actors, () => level.actors.map(stilled)),
  }))
  // `as`: made from `level` itself, its own fields kept beside its actors.
  return made as L
}

/**
 * Whether a world under a project of `modules` plays animation at all (`animationBuilt`): a game
 * plays its Level Sequences, and a page asks the engine for its cine camera, only while it does.
 */
export const animationPlayed = (modules: ProjectModules): boolean => moduleOn(modules, ANIMATION)
