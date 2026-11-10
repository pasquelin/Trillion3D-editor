import type { QualityResolution as EngineResolution, World } from 'trillion3d'
import type { EngineSettings, JsonValue, Level, QualityResolution } from '@/model/level'
import type { Project } from '@/model/project'
import { sameValues } from '@/helpers/objects'
import { messageOf } from '@shared/guards'
import { familyOf, type SettingsSchema } from './engineSchema'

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

/** The groups `quality` sets on a level of their own: one that follows the preset is not told. */
const ownLevels = (quality: EngineSettings['quality']): Record<string, string> =>
  Object.fromEntries(
    Object.entries(quality?.groups ?? {}).filter(([, level]) => level !== 'preset'),
  )

/** What `createWorld` takes of merged settings (`mergedSettings`). */
export function worldOptionsOf(settings: EngineSettings): Record<string, unknown> {
  const options: Record<string, unknown> = { ...settings.values }
  const { preset, resolution } = settings.quality ?? {}
  const own = ownLevels(settings.quality)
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

/**
 * The settings last written per world (or noted, `noteEngineSettings`): what the next leave out
 * goes back to the engine's own — a value to its schema default, a preset to `auto`, a group to
 * its preset, a live physics field to its default — and a resolution unchanged is not written
 * again (rewriting it restarts the frame budget).
 */
const lastWritten = new WeakMap<World, EngineSettings>()

/** The settings `world` holds, as `applyEngineSettings` last wrote them or `noteEngineSettings` noted them. */
export const writtenOn = (world: World): EngineSettings | undefined => lastWritten.get(world)

/** The preset a world follows when it is told none (`WorldQualityOptions.preset`). */
const ENGINE_PRESET = 'auto'

/**
 * The world physics options the engine reads once, when the physics starts
 * (`WorldPhysicsOptions`): `createWorld` takes them, a live world has none of them.
 */
export const CREATION_PHYSICS: ReadonlySet<string> = new Set([
  'budget',
  'step',
  'restitutionThreshold',
])

/**
 * The physics fields of `settings` the world reads live, and those it has no live member for —
 * refused, as an unknown value is. Read at creation, the others were `createWorld`'s; the
 * level's gravity is the game's own to write.
 */
function physicsOf(world: World, settings: EngineSettings) {
  const live: EngineValues = {}
  const foreign: string[] = []
  for (const [field, value] of Object.entries(settings.physics ?? {})) {
    if (field === 'gravity' || CREATION_PHYSICS.has(field)) continue
    if (world.physics !== undefined && field in world.physics) live[field] = value
    else foreign.push(`physics.${field}: not a live field of the world's physics`)
  }
  return { live, foreign }
}

/** What the last write set and this one leaves out, each with what it goes back to, if any. */
function leftOut<T>(
  last: Record<string, unknown>,
  now: Record<string, unknown>,
  fallback: (key: string) => T | undefined,
): [string, T][] {
  return Object.keys(last).flatMap((key): [string, T][] => {
    if (key in now) return []
    const back = fallback(key)
    return back === undefined ? [] : [[key, back]]
  })
}

/**
 * A world made by `createWorld` with `settings`, noted as if `applyEngineSettings` had written
 * them — the next call puts back to the engine's own what they set and its own leave out — and
 * given the live physics fields `createWorld` takes none of. Answers the fields it refused.
 */
export function noteEngineSettings(world: World, settings: EngineSettings): string[] {
  const { live, foreign } = physicsOf(world, settings)
  const refused = [...foreign]
  writePhysics(world, Object.entries(live), refused)
  lastWritten.set(world, settings)
  return refused
}

/** A physics field's engine default, as the schema gives it: its value, or its text when null. */
function physicsDefault(schema: SettingsSchema, field: string): JsonValue | undefined {
  const known = schema.objects.physicsWorld[field]
  if (known?.default !== undefined) return known.default as JsonValue // a JSON default of the schema
  return known?.defaultText === 'null' ? null : undefined
}

type Writable = Record<string, unknown>

/**
 * Writes settings on a live world; returns the fields the engine refused, with its reasons. With
 * `physics`, a game's world (`game.ts`) is given the live physics fields too, those the last
 * write set and these leave out back to their default; the editor's world simulates nothing and
 * is told none.
 */
export function applyEngineSettings(
  world: World,
  schema: SettingsSchema,
  settings: EngineSettings,
  { physics: withPhysics = false }: { physics?: boolean } = {},
): string[] {
  const quality = settings.quality
  const before = lastWritten.get(world) ?? {}
  const physics = withPhysics ? physicsOf(world, settings) : { live: {}, foreign: [] }
  const refused = [...physics.foreign]
  // A group the last write set on a level of its own and this one leaves out goes back to the preset.
  const groups = [
    ...Object.entries(quality?.groups ?? {}),
    ...leftOut(ownLevels(before.quality), quality?.groups ?? {}, () => 'preset'),
  ]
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
        // A preset no longer asked gives the world back the engine's own.
        const preset = quality?.preset ?? (before.quality?.preset ? ENGINE_PRESET : null)
        if (preset) write(() => (world.quality.preset = preset as never), 'quality.preset', refused) // same: the engine checks the name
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
      run: () =>
        writeValues(
          world,
          schema,
          settings.values ?? {},
          before.values ?? {},
          refused,
          followingPreset,
        ),
    },
    {
      name: 'groupsOnOwnLevel',
      run: () => {
        for (const [group, level] of groups) if (level !== 'preset') setGroup(group, level)
      },
    },
  ] as const
  for (const phase of PHASES) phase.run()
  if (withPhysics)
    writePhysics(
      world,
      [
        ...leftOut(physicsOf(world, before).live, physics.live, field =>
          physicsDefault(schema, field),
        ),
        ...Object.entries(physics.live),
      ],
      refused,
    )
  // A world starts at the engine's own resolution, so an absent one is written only once removed.
  if (!sameValues(before.quality?.resolution ?? null, quality?.resolution ?? null))
    write(
      () => (world.quality.resolution = engineResolution(quality?.resolution)),
      'quality.resolution',
      refused,
    )
  lastWritten.set(world, settings)
  return refused
}

/** Live physics fields, written in order (those gone back to their default first). */
function writePhysics(world: World, fields: readonly [string, JsonValue][], refused: string[]) {
  const target = world.physics as unknown as Writable // its live fields are members by name
  for (const [field, value] of fields)
    write(() => (target[field] = value), `physics.${field}`, refused)
}

/** The values by field: a family's together through its world member, the others one by one. A
 *  field written before and gone now is written at its schema default, as nothing else clears it
 *  from the live world; one whose group follows the preset was cleared by that, and is left. */
function writeValues(
  world: World,
  schema: SettingsSchema,
  values: EngineValues,
  previous: EngineValues,
  refused: string[],
  followingPreset: ReadonlySet<string>,
) {
  const target = world as unknown as Writable // the families are members by name (`memberOf`)
  const restored = leftOut(previous, values, (field): JsonValue | undefined => {
    const family = familyOf(schema, field)
    if (family?.group && followingPreset.has(family.group)) return undefined
    const fallback = (family?.fields[field] ?? schema.world[field])?.default
    return fallback === undefined ? undefined : (fallback as JsonValue) // a JSON default of the schema
  })
  const byMember = new Map<string, EngineValues>()
  for (const [field, value] of [...restored, ...Object.entries(values)]) {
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
