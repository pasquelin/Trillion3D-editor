import { updateSettings } from '@/model/edits'
import type { Actor, JsonValue, Level } from '@/model/level'
import type { Project } from '@/model/project'
import { newWaterDrawing } from '@/model/water'
import { mergedSettings } from './engineSettings'

/** `level` with `values` over its own engine settings. */
export function withEngineValues(level: Level, values: Record<string, JsonValue>): Level {
  const engine = level.settings.engine ?? {}
  return updateSettings(level, { engine: { ...engine, values: { ...engine.values, ...values } } })
}

const isWater = (actor: Actor) => actor.kind === 'water'

/**
 * `after`, an edit of `before`: where it brings the scene its first water — placed, pasted,
 * imported —, that water lights its floor and ruffles its surface from the start. What the scene or
 * the project says already is kept.
 */
export function litForWater(
  before: Level,
  after: Level,
  project: Pick<Project, 'engine'> | null,
): Level {
  if (after.actors === before.actors) return after
  if (!after.actors.some(isWater) || before.actors.some(isWater)) return after
  const values = newWaterDrawing(mergedSettings(project, after).values ?? {})
  return Object.keys(values).length ? withEngineValues(after, values) : after
}
