import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { moduleOfLens } from './kindModules'
import type { Actor, Level } from './level'

/**
 * What a scene shows through the engine's image effects module (bloom, depth of field, motion
 * blur, outline) that the editor draws itself: a camera's focus plane, where its depth of field
 * is sharp (`focusPlane.ts`). The rest — a scene's bloom and depth of field (`settings.post`), a
 * camera's lens handed to the depth of field — is written to the engine as ever: the module keeps
 * what is declared while it is off and draws none of it.
 */

/** Each camera without its focus plane, made once: an unchanged actor keeps its identity. */
const unplanedActors = new WeakMap<Actor, Actor>()
/** Each scene's actors so, made once; null where no camera asks for a plane. */
const unplanedLists = new WeakMap<readonly Actor[], Actor[] | null>()
/** Each scene with its actors so, made once: a world told the same scene builds nothing again. */
const unplanedLevels = new WeakMap<Level, Level>()

/** Whether `actor` is a camera asking for its focus plane. */
const asksPlane = (actor: Actor): boolean => actor.kind === 'camera' && actor.focusPlane === true

/** `actor` without the plane it asks for (`asksPlane`), any other as it is. */
function unplaned(actor: Actor): Actor {
  if (actor.kind !== 'camera' || actor.focusPlane !== true) return actor
  const camera = actor
  return cachedOn(unplanedActors, camera, () => {
    const { focusPlane: _drawn, ...rest } = camera
    return rest
  })
}

/** `actors`, each without its focus plane (`unplaned`); null when none asks for one. */
const unplanedList = (actors: readonly Actor[]): Actor[] | null =>
  cachedOn(unplanedLists, actors, () => (actors.some(asksPlane) ? actors.map(unplaned) : null))

/**
 * The scene as a world builds it under a project of `modules` — the editor's view, play, the
 * exported game — and as Map Check reads it: whole, or, while the project switches the effects
 * off, with no camera asking for its focus plane, the depth of field it shows drawn nowhere. The
 * document keeps every camera's word, saved, and a world draws its plane again once the module is
 * back. The one place where whether a world draws a focus plane is decided.
 */
export function effectsBuilt<L extends Level>(level: L, modules: ProjectModules): L {
  if (moduleOn(modules, moduleOfLens('focusPlane'))) return level
  const actors = unplanedList(level.actors)
  if (!actors) return level
  // `as`: made from `level` itself, its own fields kept beside its actors.
  return cachedOn(unplanedLevels, level, () => ({ ...level, actors })) as L
}
