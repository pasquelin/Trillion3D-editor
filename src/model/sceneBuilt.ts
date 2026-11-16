import { modulesKey, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { animationBuilt } from './animationModule'
import { effectsBuilt } from './effectsModule'
import { foliageBuilt } from './foliageModule'
import { landscapeBuilt } from './landscapeModule'
import type { Level } from './level'

/** A module's decision of what a world builds of a scene, made in that module's own file. */
type SceneDecision = <L extends Level>(level: L, modules: ProjectModules) => L

/**
 * Every module's decision of what a world builds of a scene, in the order they are made: the
 * landscape's first, whose scene leaves its grass out of the foliage the foliage's decision reads.
 * A module that decides a part of a scene joins here, in one line.
 */
const SCENE_DECISIONS: readonly SceneDecision[] = [
  landscapeBuilt,
  foliageBuilt,
  animationBuilt,
  effectsBuilt,
]

/** Each scene as each word on the modules builds it, made once. */
const builtScenes = new WeakMap<Level, Map<string, Level>>()

/**
 * The scene as a world builds it under a project of `modules` — the editor's view, play, the
 * exported game — and as Map Check reads it: each module's decision made on it in turn
 * (`SCENE_DECISIONS`), whole while the project leaves every module on. The same scene under the
 * same word is the same object, so a world told it again builds nothing again. The document is
 * never touched: what a module switched off leaves out comes back with it.
 */
export function sceneBuilt<L extends Level>(level: L, modules: ProjectModules): L {
  const built = cachedOn(builtScenes, level, () => new Map<string, Level>())
  const key = modulesKey(modules)
  const held = built.get(key)
  // `as`: made from `level` itself, each decision keeping its kind (`SceneDecision`).
  if (held) return held as L
  const made = SCENE_DECISIONS.reduce((scene, decide) => decide(scene, modules), level)
  built.set(key, made)
  return made
}
