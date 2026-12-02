import { z } from 'zod'
import type { EngineSchema } from '@/engine/engineSchema'
import { engineResolution } from '@/engine/engineSettings'
import { sameValues } from '@/helpers/objects'
import type { EngineSettings } from '@/model/level'
import { defined } from '@shared/guards'

/**
 * `engine.setQuality`'s input and how it lands in the settings, apart from the stores so that it
 * is checked and merged the same way whoever asks.
 */

/** The least fraction of the display per axis a page asks, fixed or dynamic (`MIN_RENDER_SCALE`):
 *  the coarsest mode's, a third, so every mode is drawn at its own share. */
export const MIN_RESOLUTION_SCALE = 1 / 3

/** The same in whole percents, as the panel and an agent write it: 33, drawn at the third. */
export const MIN_RESOLUTION_PERCENT = Math.floor(MIN_RESOLUTION_SCALE * 100)

export const ResolutionChange = z.object({
  mode: z
    .string()
    .optional()
    .describe(
      'native | sharp | mixed | fast | turbo: 100, 67, 59, 50 or 33 % of the display per axis, each drawn at its own share',
    ),
  scale: z
    .number()
    // Drawn at the third (`nextQuality`).
    .min(MIN_RESOLUTION_PERCENT / 100)
    .max(1)
    .nullable()
    .optional()
    .describe(
      "A fraction of the display per axis, 0.33 to 1, in place of the mode's; null gives the mode its own back",
    ),
  standard: z
    .literal(true)
    .optional()
    .describe(
      "The engine's own resolution, its mode and scale let go; with dynamic, the engine's automatic one (the frame budget's choice up to the display's default fraction)",
    ),
  dynamic: z
    .boolean()
    .optional()
    .describe(
      "The frame budget steers the resolution by what each frame costs, moving or still: down to half the scale when frames run over (a third of the display at least), back up when they have room. On the engine's own resolution (none asked: no mode, no scale) it is the engine's automatic one, up to the display's default fraction; on a mode or a scale, up to that share, the native mode up to the display's own size",
    ),
})
export type ResolutionChange = z.infer<typeof ResolutionChange>

export type QualityChange = {
  preset?: string
  groups?: Record<string, string>
  /** Merged into the current one; `null` removes it: the engine's own on the project, the
   *  project's on a level. */
  resolution?: ResolutionChange | null
}

type Quality = NonNullable<EngineSettings['quality']>

/** The engine's own resolution, fixed, said outright: on a level, none would be the project's. */
const STANDARD_RESOLUTION: NonNullable<Quality['resolution']> = { mode: 'native', standard: true }

/** The engine's own resolution made dynamic, as the engine names it: the frame budget's choice,
 *  up to the display's default fraction. Made fixed again, it is no resolution at all. */
const AUTO_RESOLUTION: NonNullable<Quality['resolution']> = {
  ...STANDARD_RESOLUTION,
  dynamic: true,
}

/** The quality `change` makes of `current`. With no mode and no scale asked, the resolution stays
 *  the engine's own, made dynamic or not; a mode or a scale asked on it starts from the native one,
 *  as the engine reads a field changed on its own resolution. `inherited` is the resolution in
 *  force when `current` has none — a level's, the project's (`mergedSettings`): a level's own
 *  replaces it whole, so a part of it changed starts from it, and the engine's own is then stored
 *  rather than left out, which would give it back; a result that says what `inherited` says is
 *  not stored, so the level follows it again. */
export function nextQuality(
  current: Quality | undefined,
  change: QualityChange,
  inherited?: Quality['resolution'],
): Quality {
  const { preset, groups, resolution } = change
  const { resolution: own, ...rest } = current ?? {}
  const next: Quality = {
    ...rest,
    ...(preset ? { preset } : {}),
    groups: { ...current?.groups, ...groups },
  }
  if (resolution === null) return next
  if (resolution === undefined) return own ? { ...next, resolution: own } : next
  const made =
    nextResolution(own ?? inherited, resolution) ?? (inherited ? STANDARD_RESOLUTION : undefined)
  // Stored, the level's own would hold it to this one when the project's changes: one that says
  // what the project's does is let go, and the level follows the project again.
  if (!made || (inherited && sameResolution(made, inherited))) return next
  return { ...next, resolution: made }
}

/** Whether two resolutions ask the engine the same thing, as it is sent them (`engineResolution`):
 *  no Adaptive is Adaptive off, and the engine's own lets its mode and scale go. */
function sameResolution(
  left: NonNullable<Quality['resolution']>,
  right: NonNullable<Quality['resolution']>,
): boolean {
  const sent = (resolution: NonNullable<Quality['resolution']>) => ({
    dynamic: false,
    ...engineResolution(resolution),
  })
  return sameValues(sent(left), sent(right))
}

/** The resolution `resolution` makes of `before`; none is the engine's own, fixed. */
function nextResolution(
  before: Quality['resolution'],
  resolution: ResolutionChange,
): Quality['resolution'] {
  // Asked back to the engine's own, the mode and scale go; dynamic stays.
  const kept = before?.standard || resolution.standard ? undefined : before
  const asked = resolution.standard ? undefined : resolution.scale
  const scale =
    asked === undefined
      ? kept?.scale
      : asked === null
        ? undefined
        : Math.max(MIN_RESOLUTION_SCALE, asked)
  const dynamic = resolution.dynamic ?? before?.dynamic
  const mode = resolution.standard ? undefined : (resolution.mode ?? kept?.mode)
  if (mode === undefined && scale === undefined) return dynamic ? AUTO_RESOLUTION : undefined
  return { mode: mode ?? 'native', ...defined({ scale, dynamic }) }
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
