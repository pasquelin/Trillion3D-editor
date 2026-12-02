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

/** Each resolution mode's share of the display per axis, by the mode: the schema's
 *  (`quality.resolutionShares`, the engine's `RESOLUTION_MODES`). A mode is nothing but its share:
 *  the engine sends the render scale alone (`renderScaleOf`), so a scale equal to a mode's is that
 *  mode. */
export type ResolutionShares = EngineSchema['quality']['resolutionShares']

/** The least fraction of the display per axis a page asks, fixed or dynamic (`MIN_RENDER_SCALE`):
 *  the coarsest mode's, a third, so every mode is drawn at its own share. */
export const minResolutionScale = (shares: ResolutionShares): number =>
  Math.min(...Object.values(shares))

/** The same in whole percents, as the panel and an agent write it: 33, drawn at the third. */
export const minResolutionPercent = (shares: ResolutionShares): number =>
  Math.floor(minResolutionScale(shares) * 100)

export const ResolutionChange = z.object({
  mode: z
    .string()
    .optional()
    .describe(
      'native | sharp | mixed | fast | turbo: 100, 67, 59, 50 or 33 % of the display per axis, each drawn at its own share',
    ),
  scale: z
    .number()
    // Its least, the coarsest mode's share, is the schema's: checked with it (`qualityProblems`).
    .positive()
    .max(1)
    .nullable()
    .optional()
    .describe(
      "A fraction of the display per axis, from the coarsest mode's share to 1, in place of the mode's; null gives the mode its own back. One equal to a mode's share in whole percents (engine.schema quality.resolutionShares) is stored as that mode, with no scale",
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

/** The mode whose share `scale` is, compared as the Mode row shows shares: in whole percents, so a
 *  scale released on 33 is the third's mode. */
export function modeOfScale(shares: ResolutionShares, scale: number): string | undefined {
  const percent = Math.round(scale * 100)
  return Object.entries(shares).find(([, share]) => Math.round(share * 100) === percent)?.[0]
}

/** `resolution` as it is stored: a scale that is a mode's share is that mode, with no scale, its
 *  Dynamic kept. Every write goes through it (`nextResolution`), the panel's and an agent's
 *  alike. */
export function storedResolution(
  shares: ResolutionShares,
  resolution: NonNullable<Quality['resolution']>,
): NonNullable<Quality['resolution']> {
  const mode =
    resolution.standard || resolution.scale === undefined
      ? undefined
      : modeOfScale(shares, resolution.scale)
  return mode ? { mode, ...defined({ dynamic: resolution.dynamic }) } : resolution
}

/** The quality `change` makes of `current`, a mode's share read in `shares`. With no mode and no
 *  scale asked, the resolution stays the engine's own, made dynamic or not; a mode or a scale asked
 *  on it starts from the native one, as the engine reads a field changed on its own resolution.
 *  `inherited` is the resolution in force when `current` has none — a level's, the project's
 *  (`mergedSettings`): a level's own replaces it whole, so a part of it changed starts from it,
 *  and the engine's own is then stored rather than left out, which would give it back; a result
 *  that says what `inherited` says is not stored, so the level follows it again. A scale that is
 *  a mode's share is stored as that mode (`storedResolution`). */
export function nextQuality(
  shares: ResolutionShares,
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
    nextResolution(shares, own ?? inherited, resolution) ??
    (inherited ? STANDARD_RESOLUTION : undefined)
  // Stored, the level's own would hold it to this one when the project's changes: one that says
  // what the project's does is let go, and the level follows the project again.
  // `made` is stored already; `inherited` may be a file's from before it was (`storedResolution`).
  if (!made || (inherited && sameResolution(made, storedResolution(shares, inherited)))) return next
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
  shares: ResolutionShares,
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
        : Math.max(minResolutionScale(shares), asked)
  const dynamic = resolution.dynamic ?? before?.dynamic
  const mode = resolution.standard ? undefined : (resolution.mode ?? kept?.mode)
  if (mode === undefined && scale === undefined) return dynamic ? AUTO_RESOLUTION : undefined
  return storedResolution(shares, { mode: mode ?? 'native', ...defined({ scale, dynamic }) })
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
  // The name asked, which a scale on a mode's share replaces in `next` (`storedResolution`).
  const mode = change.resolution?.mode ?? next.resolution?.mode
  if (change.resolution && mode && !schema.resolutionModes.includes(mode))
    problems.push(`resolution.mode must be one of ${schema.resolutionModes.join(', ')}`)
  // Drawn at the coarsest mode's share (`nextResolution`): its percent, floored, is taken too.
  const least = minResolutionPercent(schema.resolutionShares) / 100
  const scale = change.resolution?.scale
  if (typeof scale === 'number' && scale < least)
    problems.push(`resolution.scale must be from ${least} to 1`)
  return problems
}

/** A preset chosen as a preset button chooses one: every group back on it. */
export const presetChange = (groups: readonly string[], preset: string): QualityChange => ({
  preset,
  groups: Object.fromEntries(groups.map(group => [group, 'preset'])),
})
