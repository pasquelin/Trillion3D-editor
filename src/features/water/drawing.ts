import { mergedSettings } from '@/engine/engineSettings'
import { updateSettings } from '@/model/edits'
import type { Actor, JsonValue, Level } from '@/model/level'
import { newWaterDrawing } from '@/model/water'
import { useProjectStore } from '@/stores/project'

/** `level` with `values` over its own engine settings. */
export function withEngineValues(level: Level, values: Record<string, JsonValue>): Level {
  const engine = level.settings.engine ?? {}
  return updateSettings(level, { engine: { ...engine, values: { ...engine.values, ...values } } })
}

/**
 * `level`, about to take the actors `coming`: its first water lights its floor and ruffles its
 * surface from the start. What the scene or the project says already is kept.
 */
export function litForWater(level: Level, coming: readonly Actor[]): Level {
  const isWater = (actor: Actor) => actor.kind === 'water'
  if (!coming.some(isWater) || level.actors.some(isWater)) return level
  const { project } = useProjectStore.getState()
  const values = newWaterDrawing(mergedSettings(project, level).values ?? {})
  return Object.keys(values).length ? withEngineValues(level, values) : level
}
