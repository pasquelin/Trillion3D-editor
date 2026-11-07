import { z } from 'zod'
import type { EngineSchema } from '@/engine/engineSchema'
import type { EngineSettings } from '@/model/level'
import { defined } from '@shared/guards'

/**
 * `engine.setQuality`'s input and how it lands in the settings, apart from the stores so that it
 * is checked and merged the same way whoever asks.
 */

/** The least fraction of the display per axis the engine draws a fixed resolution at
 *  (`MIN_RENDER_SCALE`): below it, a scale would be drawn at it anyway. */
export const MIN_RESOLUTION_SCALE = 0.5

export const ResolutionChange = z.object({
  mode: z
    .string()
    .optional()
    .describe(
      'native | sharp | mixed | fast | turbo: 100, 67, 59, 50 or 33 % of the display per axis (turbo is drawn at 50 %: the engine draws no fixed scale under it)',
    ),
  scale: z
    .number()
    .min(MIN_RESOLUTION_SCALE)
    .max(1)
    .nullable()
    .optional()
    .describe(
      "A fraction of the display per axis, 0.5 to 1, in place of the mode's; null gives the mode its own back",
    ),
  dynamic: z
    .boolean()
    .optional()
    .describe(
      "The frame budget steers the resolution by what each frame costs, moving or still: down to half the scale when frames run over, back up when they have room. At scale 1 its ceiling is the display's default fraction",
    ),
})
export type ResolutionChange = z.infer<typeof ResolutionChange>

export type QualityChange = {
  preset?: string
  groups?: Record<string, string>
  /** Merged into the current one; `null` removes it (the engine's own, the display's default). */
  resolution?: ResolutionChange | null
}

type Quality = NonNullable<EngineSettings['quality']>

/** The quality `change` makes of `current`. A resolution with no mode yet asks the native one, as
 *  the engine reads a field changed on its own resolution. */
export function nextQuality(current: Quality | undefined, change: QualityChange): Quality {
  const { preset, groups, resolution } = change
  const { resolution: before, ...rest } = current ?? {}
  const next: Quality = {
    ...rest,
    ...(preset ? { preset } : {}),
    groups: { ...current?.groups, ...groups },
  }
  if (resolution === null) return next
  if (resolution === undefined) return before ? { ...next, resolution: before } : next
  const scale = resolution.scale === undefined ? before?.scale : (resolution.scale ?? undefined)
  const dynamic = resolution.dynamic ?? before?.dynamic
  return {
    ...next,
    resolution: {
      mode: resolution.mode ?? before?.mode ?? 'native',
      ...defined({ scale, dynamic }),
    },
  }
}

/** Why `change` is not one the engine takes, in English and by the schema's own names; `next` is
 *  what it makes, whose resolution's mode may come from before it. */
export function qualityProblems(
  schema: EngineSchema['quality'],
  change: QualityChange,
  next: Quality,
): string[] {
  const problems: string[] = []
  if (change.preset && !schema.presets.includes(change.preset))
    problems.push(`preset must be one of ${schema.presets.join(', ')}`)
  for (const [group, level] of Object.entries(change.groups ?? {})) {
    if (!schema.groups.includes(group))
      problems.push(`No quality group ${group} (groups: ${schema.groups.join(', ')})`)
    else if (!schema.levels.includes(level))
      problems.push(`${group} must be one of ${schema.levels.join(', ')}`)
  }
  const mode = next.resolution?.mode
  if (change.resolution && mode && !schema.resolutionModes.includes(mode))
    problems.push(`resolution.mode must be one of ${schema.resolutionModes.join(', ')}`)
  return problems
}

/** A preset chosen as a preset button chooses one: every group back on it. */
export const presetChange = (groups: readonly string[], preset: string): QualityChange => ({
  preset,
  groups: Object.fromEntries(groups.map(group => [group, 'preset'])),
})
