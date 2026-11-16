import { moduleOn, type ModuleTag, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import type { LevelFoliage } from './foliage'
import type { Level } from './level'

/**
 * A scene's placed foliage and the engine module it is of, the foliage: its types and every
 * instance placed of them, the procedural volumes that grow them and the blocking volumes that
 * keep them out (`LevelFoliage`). The grass grown on the terrains' paint is the terrain's
 * (`landscapeBuilt`).
 */

const FOLIAGE = 'foliage'

/**
 * The Foliage mode's modules: the foliage's types and tools, the terrain's grass. The mode, its
 * panel and the foliage's listing are offered while either is on (`moduleOn`).
 */
export const FOLIAGE_MODE: ModuleTag = [FOLIAGE, 'terrain']

/** Each scene's foliage without what is placed of it, made once: an unchanged one is the same. */
const unplanted = new WeakMap<LevelFoliage, LevelFoliage>()

/**
 * A scene's foliage as a project of `modules` leaves it: whole, or, while the project switches the
 * foliage off, its grass alone — no type, no instance, no volume. What the Foliage mode shows and
 * lists, and what a world builds (`foliageBuilt`).
 */
export function foliageShown(foliage: LevelFoliage, modules: ProjectModules): LevelFoliage {
  const { types, volumes, blockingVolumes = [] } = foliage
  if (moduleOn(modules, FOLIAGE) || types.length + volumes.length + blockingVolumes.length === 0)
    return foliage
  return cachedOn(unplanted, foliage, () => ({
    ...foliage,
    types: [],
    volumes: [],
    blockingVolumes: [],
  }))
}

/**
 * The scene as a world builds it under a project of `modules` — the editor's view, play, the
 * exported game — and as Map Check reads it: whole, or, while the project switches the foliage
 * off, without its placed foliage (`foliageShown`): no instance drawn nor asked of the engine, no
 * volume outlined, no model of a type read. The document keeps every type and every instance,
 * saved, and a world builds them again once the module is back. The one place where whether a
 * world builds the placed foliage is decided.
 */
export function foliageBuilt<L extends Level>(level: L, modules: ProjectModules): L {
  const foliage = level.foliage && foliageShown(level.foliage, modules)
  return foliage === level.foliage ? level : { ...level, foliage }
}
