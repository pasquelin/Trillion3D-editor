import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import type { LevelFoliage } from './foliage'
import type { Level } from './level'

/**
 * A scene's landscape and the engine module it is of, the terrain: its terrains and the layers
 * scattered over them (`Level.world`), their splines and Layer Infos (`Level.landscape`), and the
 * grass grown on their paint (`LevelFoliage.grass`).
 */

/** Each scene's foliage without its grass, made once: its painted types keep their identity. */
const grassless = new WeakMap<LevelFoliage, LevelFoliage>()

function withoutGrass(foliage: LevelFoliage | undefined): LevelFoliage | undefined {
  if (!foliage?.grass) return foliage
  let held = grassless.get(foliage)
  if (!held) {
    held = { ...foliage, grass: undefined }
    grassless.set(foliage, held)
  }
  return held
}

/**
 * The scene as a world builds it under a project of `modules` — the editor's view, play, the
 * exported game — and as Map Check reads it: whole, or, while the project switches the terrain
 * off, without its landscape, as a scene that never had one: nothing of it is asked of the engine,
 * drawn, walked on nor read underfoot. The document keeps all of it, saved, and a world builds it
 * again once the module is back. The one place where whether a world builds its landscape is
 * decided.
 */
export function landscapeBuilt<L extends Level>(level: L, modules: ProjectModules): L {
  if (moduleOn(modules, 'terrain')) return level
  return { ...level, world: undefined, landscape: undefined, foliage: withoutGrass(level.foliage) }
}
