import type { QualityResolution as EngineResolution, World } from 'trillion3d'
import type { EngineSettings, JsonValue, Level, QualityResolution } from '@/model/level'
import type { Project } from '@/model/project'
import { messageOf } from '@shared/guards'
import { familyOf, type EngineSchema } from './engineSchema'

/**
 * Project and level engine settings onto a world. Values are engine fields by name; a level's
 * own win over the project's. At creation they are `createWorld` options; later, each family is
 * written through its world member (`world.film = { … }`), as the engine documents.
 */

export type EngineValues = Record<string, JsonValue>

/** The project's settings with the level's over them. */
export function mergedSettings(
  project: Pick<Project, 'engine'> | null,
  level: Pick<Level, 'settings'> | null,
): EngineSettings {
  const base = project?.engine ?? {}
  const own = level?.settings.engine ?? {}
  return {
    values: { ...base.values, ...own.values },
    quality: {
      ...base.quality,
      ...own.quality,
      groups: { ...base.quality?.groups, ...own.quality?.groups },
    },
    physics: { ...base.physics, ...own.physics },
  }
}

/** What `createWorld` takes of them: every setting by field, and the quality. */
export function worldOptionsFor(
  project: Pick<Project, 'engine'> | null,
  level: Pick<Level, 'settings'> | null,
): Record<string, unknown> {
  const settings = mergedSettings(project, level)
  const options: Record<string, unknown> = { ...settings.values }
  const { preset, groups = {}, resolution } = settings.quality ?? {}
  // A group that follows the preset is one the world is not told about.
  const own = Object.fromEntries(Object.entries(groups).filter(([, level]) => level !== 'preset'))
  if (preset || resolution || Object.keys(own).length)
    options.quality = {
      ...(preset ? { preset } : {}),
      groups: own,
      ...(resolution ? { resolution: engineResolution(resolution) } : {}),
    }
  return options
}

/** The engine's own resolution, the display's default fraction: what a removed one goes back to. */
const STANDARD_RESOLUTION: EngineResolution = { mode: 'native', standard: true }

/** A resolution of the settings as `world.quality.resolution` takes it; none is the engine's own. */
export function engineResolution(resolution: QualityResolution | undefined): EngineResolution {
  if (!resolution) return STANDARD_RESOLUTION
  // The engine's own, left to the frame budget (`AUTO_RESOLUTION`): its mode and scale not read.
  if (resolution.standard)
    return { ...STANDARD_RESOLUTION, ...(resolution.dynamic ? { dynamic: true } : {}) }
  const { mode, scale, dynamic } = resolution
  return {
    mode: mode as EngineResolution['mode'], // checked by the engine, which refuses an unknown mode
    ...(scale !== undefined ? { scale } : {}),
    ...(dynamic !== undefined ? { dynamic } : {}),
  }
}

/** The resolution last written per world: rewriting an unchanged one restarts the frame budget. */
const appliedResolution = new WeakMap<World, string>()

/** The fields written per world: one that is no longer there goes back to its schema default. */
const appliedFields = new WeakMap<World, Set<string>>()

type Writable = Record<string, unknown>

/** Writes settings on a live world; returns the fields the engine refused, with its reasons. */
export function applyEngineSettings(
  world: World,
  schema: EngineSchema,
  settings: EngineSettings,
): string[] {
  const refused: string[] = []
  const quality = settings.quality
  const groups = Object.entries(quality?.groups ?? {})
  const followingPreset = new Set(groups.filter(([, level]) => level === 'preset').map(([g]) => g))
  const setGroup = (group: string, level: string) =>
    write(() => world.quality.set(group as never, level as never), `quality.${group}`, refused) // checked by the engine, which refuses an unknown name
  // The order matters, and is these phases' order: giving a group back to the preset clears what the
  // page wrote of its settings, so it comes before the values; a level of its own writes over them,
  // so it comes after.
  const PHASES = [
    {
      name: 'preset',
      run: () => {
        if (quality?.preset)
          write(() => (world.quality.preset = quality.preset as never), 'quality.preset', refused) // same: the engine checks the name
      },
    },
    {
      name: 'groupsFollowingPreset',
      run: () => {
        for (const [group, level] of groups) if (level === 'preset') setGroup(group, level)
      },
    },
    {
      name: 'values',
      run: () => writeValues(world, schema, settings.values ?? {}, refused, followingPreset),
    },
    {
      name: 'groupsOnOwnLevel',
      run: () => {
        for (const [group, level] of groups) if (level !== 'preset') setGroup(group, level)
      },
    },
  ] as const
  for (const phase of PHASES) phase.run()
  // A world starts at the engine's own resolution, so an absent one is written only once removed.
  const resolution = JSON.stringify(quality?.resolution ?? null)
  if ((appliedResolution.get(world) ?? 'null') !== resolution) {
    appliedResolution.set(world, resolution)
    write(
      () => (world.quality.resolution = engineResolution(quality?.resolution)),
      'quality.resolution',
      refused,
    )
  }
  return refused
}

/** The values by field: a family's together through its world member, the others one by one. A
 *  field written before and gone now is written at its schema default, as nothing else clears it
 *  from the live world; one whose group follows the preset was cleared by that, and is left. */
function writeValues(
  world: World,
  schema: EngineSchema,
  values: EngineValues,
  refused: string[],
  followingPreset: ReadonlySet<string>,
) {
  const target = world as unknown as Writable // the families are members by name (`memberOf`)
  const previous = appliedFields.get(world) ?? new Set<string>()
  const restored: EngineValues = {}
  for (const field of previous) {
    if (field in values) continue
    const family = familyOf(schema, field)
    if (family?.group && followingPreset.has(family.group)) continue
    const fallback = (family?.fields[field] ?? schema.world[field])?.default
    if (fallback !== undefined) restored[field] = fallback as JsonValue // a JSON default of the schema
  }
  appliedFields.set(world, new Set(Object.keys(values)))
  const byMember = new Map<string, EngineValues>()
  for (const [field, value] of Object.entries({ ...restored, ...values })) {
    const family = familyOf(schema, field)
    if (!family) {
      write(() => (target[field] = value), field, refused)
      continue
    }
    const own = byMember.get(family.member) ?? {}
    own[field] = value
    byMember.set(family.member, own)
  }
  for (const [member, own] of byMember) write(() => (target[member] = own), member, refused)
}

type QualityGroup = Parameters<World['quality']['get']>[0]

/** What `world.quality` draws now, for `engine.quality`: `groups` are the engine schema's names. */
export function qualityState(world: World, groups: readonly string[], withLevels: boolean) {
  const { quality } = world
  const resolution = quality.resolution
  return {
    preset: quality.preset,
    // The schema's groups are the engine's own `QUALITY_GROUPS`, written out by `engine:schema`.
    groups: Object.fromEntries(groups.map(group => [group, quality.get(group as QualityGroup)])),
    // `standard` is not enumerable on the engine's object: spelled out, so it survives JSON.
    resolution: { ...resolution, ...(resolution.standard ? { standard: true } : {}) },
    renderScale: world.renderScale,
    renderSize: quality.renderSize,
    display: { width: world.canvas.width, height: world.canvas.height },
    hardware: quality.hardware,
    ...(withLevels ? { levels: quality.levels() } : {}),
  }
}

export type QualityState = ReturnType<typeof qualityState>

function write(run: () => unknown, name: string, refused: string[]) {
  try {
    run()
  } catch (error) {
    refused.push(`${name}: ${messageOf(error)}`)
  }
}

/** Writes engine fields by name on an engine object (a material, a light, a mesh). A colour field
 *  holds a `Color`, set in place; other fields are assigned. Unknown fields are reported. */
export function applyFields(target: object, values: EngineValues | undefined): string[] {
  const refused: string[] = []
  if (!values) return refused
  const record = target as Writable // engine objects expose their parameters as fields
  for (const [field, value] of Object.entries(values)) {
    if (value === null) continue
    const current = record[field]
    if (
      current &&
      typeof current === 'object' &&
      'set' in current &&
      typeof current.set === 'function' &&
      typeof value === 'string'
    ) {
      write(() => (current.set as (v: string) => unknown)(value), field, refused)
    } else if (field in record) write(() => (record[field] = value), field, refused)
    else refused.push(`${field}: not a field of this engine object`)
  }
  return refused
}
