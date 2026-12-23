import type { QualityResolution as EngineResolution, World, WorldOptions } from 'trillion3d'
import type { EngineSettings, JsonValue, Level, QualityResolution } from '@/model/level'
import type { Project } from '@/model/project'
import { sameValues } from '@/helpers/objects'
import { writeOrNote } from '@shared/guards'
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

/**
 * What the editor's view makes its world with (`createViewport`), whatever the project says. No
 * engine loading indicator: it is for a page that shows a world alone, a website's example; the
 * editor says its own loading — its start screen, its view's message.
 */
export const EDITOR_WORLD: WorldOptions = { controls: 'orbit', loadingIndicator: false }

/** What an editor's view opens its world for: the open project, and the level it shows. */
export type EditorWorldFor = {
  project: Pick<Project, 'engine'> | null
  level: Pick<Level, 'settings'> | null
  /** The samples per pixel and axis of a world made for a reference image alone (`referenceShot.ts`). */
  reference?: number
}

/**
 * The options the editor's view of `level` makes its world with (`openEditorWorld`), and its
 * preparation is asked with (`prepareEngine`): the editor's own (`EDITOR_WORLD`) over the
 * project's and the level's settings — a preset other than `auto` draws with programs of its own.
 * No project and no level: what a new scene opens with.
 */
export const editorWorldOptions = ({
  project,
  level,
  reference,
}: EditorWorldFor): WorldOptions => ({
  ...worldOptionsOf(mergedSettings(project, level)),
  ...EDITOR_WORLD,
  // Its canvas is the picture: a pixel of one is a pixel of the other, whatever the display. Its
  // meshes appear at once: the engine's reference frames do not step the time a fade-in runs on.
  ...(reference ? { reference: { factor: reference }, pixelRatio: 1, loadingDither: false } : {}),
})

/**
 * The world of an editor's view, made by `make` with `editorWorldOptions` and noted as written
 * with those settings (`writtenOn`): its view, following them, finds nothing to write at once. One
 * the engine refuses so — a preset it no longer names — is made with the editor's own options
 * alone (`EDITOR_WORLD`), and noted as nothing: the view writes the settings then, its warnings
 * saying each one refused.
 */
export function openEditorWorld(
  make: (options: WorldOptions) => World,
  made: EditorWorldFor,
): World {
  let world: World
  try {
    world = make(editorWorldOptions(made))
  } catch {
    return make(EDITOR_WORLD)
  }
  lastWritten.set(world, mergedSettings(made.project, made.level))
  return world
}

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
 * goes back to the engine's own — a family's value to the preset, a world option to its schema
 * default, a preset to `auto`, a group to its preset, a live physics field to its default — and a
 * resolution unchanged is not written again (rewriting it restarts the frame budget).
 */
const lastWritten = new WeakMap<World, EngineSettings>()

/** The settings `world` holds, as `applyEngineSettings` last wrote them or `noteEngineSettings` noted them. */
export const writtenOn = (world: World): EngineSettings | undefined => lastWritten.get(world)

/** The physics options each world was made with (`noteEngineSettings`), for those it reads once. */
const madeWith = new WeakMap<World, EngineValues>()

/** The preset a world follows when it is told none (`WorldQualityOptions.preset`). */
const ENGINE_PRESET = 'auto'

/**
 * The world physics options `createWorld` takes (`WorldPhysicsOptions`): a world made with them
 * opens its physics sized and stepped right. A live world takes them too, `step` as its member
 * `fixedStep` (`LIVE_MEMBER`), but those of `READ_ONCE`; a budget that differs opens the physics
 * again, the world carried.
 */
export const CREATION_PHYSICS: ReadonlySet<string> = new Set([
  'budget',
  'step',
  'restitutionThreshold',
  'gpuDebris',
])

/** The physics options a world reads only as it is made: no write moves them after. */
const READ_ONCE: ReadonlySet<string> = new Set(['gpuDebris'])

/** A physics option under another name on the live world. */
const LIVE_MEMBER: Readonly<Record<string, string>> = { step: 'fixedStep' }

const liveMemberOf = (field: string): string => LIVE_MEMBER[field] ?? field

/**
 * The physics fields of `settings` the world reads live, and those it has no live member for —
 * refused, as an unknown value is. The level's gravity is the game's own to write, and the options
 * read once are the world's making (`staleOnce`).
 */
function physicsOf(world: World, settings: EngineSettings) {
  const live: EngineValues = {}
  const foreign: string[] = []
  for (const [field, value] of Object.entries(settings.physics ?? {})) {
    if (field === 'gravity' || READ_ONCE.has(field)) continue
    if (world.physics !== undefined && liveMemberOf(field) in world.physics) live[field] = value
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
 * given the live physics fields `createWorld` takes none of. `made`: the physics options
 * `createWorld` was given, none where the project switched the module off. Answers the fields it
 * refused.
 */
export function noteEngineSettings(
  world: World,
  settings: EngineSettings,
  made: object | boolean = settings.physics ?? {},
): string[] {
  madeWith.set(world, typeof made === 'object' ? { ...made } : {})
  const { live, foreign } = physicsOf(world, settings)
  const refused = [...foreign]
  writePhysics(world, Object.entries(live), refused)
  lastWritten.set(world, settings)
  return refused
}

/** A physics field's engine default, as the schema gives it (its declaration's). */
function physicsDefault(schema: SettingsSchema, field: string): JsonValue | undefined {
  return schema.objects.physicsWorld[field]?.default as JsonValue | undefined // the schema's JSON
}

/** The options read once that `settings` want otherwise than `world` was made, absent meaning default. */
function staleOnce(world: World, schema: SettingsSchema, settings: EngineSettings): string[] {
  const made = madeWith.get(world)
  return [...READ_ONCE].flatMap(field => {
    const byDefault = physicsDefault(schema, field)
    if ((settings.physics?.[field] ?? byDefault) === (made?.[field] ?? byDefault)) return []
    return [`physics.${field}: read once, as the world is made; start the game again to change it`]
  })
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
  const refused = [...physics.foreign, ...(withPhysics ? staleOnce(world, schema, settings) : [])]
  // A group the last write set on a level of its own and this one leaves out goes back to the preset.
  const groups = [
    ...Object.entries(quality?.groups ?? {}),
    ...leftOut(ownLevels(before.quality), quality?.groups ?? {}, () => 'preset'),
  ]
  const setGroup = (group: string, level: string) =>
    writeOrNote(
      // `as`: checked by the engine, which refuses an unknown name.
      () => world.quality.set(group as never, level as never),
      `quality.${group}`,
      refused,
    )
  // The order matters, and is these phases' order: giving a group back to the preset clears what the
  // page wrote of its settings, so it comes before the values; a level of its own writes over them,
  // so it comes after.
  const PHASES = [
    {
      name: 'preset',
      run: () => {
        // A preset no longer asked gives the world back the engine's own.
        const preset = quality?.preset ?? (before.quality?.preset ? ENGINE_PRESET : null)
        if (preset)
          writeOrNote(() => (world.quality.preset = preset as never), 'quality.preset', refused) // same: the engine checks the name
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
      run: () => writeValues(world, schema, settings.values ?? {}, before.values ?? {}, refused),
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
    writeOrNote(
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
    writeOrNote(() => (target[liveMemberOf(field)] = value), `physics.${field}`, refused)
}

/** The values by field: a family's together through its world member, the others one by one. A
 *  field written before and gone now goes back: a family's to the preset — `undefined` clears what
 *  the page wrote of it, so the quality's levels write it again —, a world option to its schema
 *  default, as nothing else clears it from the live world. */
function writeValues(
  world: World,
  schema: SettingsSchema,
  values: EngineValues,
  previous: EngineValues,
  refused: string[],
) {
  const target = world as unknown as Writable // the families are members by name (`memberOf`)
  const byMember = new Map<string, Record<string, JsonValue | undefined>>()
  const write = (field: string, value: JsonValue | undefined) => {
    const family = familyOf(schema, field)
    if (!family) {
      if (value !== undefined) writeOrNote(() => (target[field] = value), field, refused)
      return
    }
    const own = byMember.get(family.member) ?? {}
    own[field] = value
    byMember.set(family.member, own)
  }
  for (const field of Object.keys(previous)) {
    if (Object.hasOwn(values, field)) continue
    const fallback = familyOf(schema, field) ? undefined : schema.world[field]?.default
    write(field, fallback as JsonValue | undefined) // a JSON default of the schema
  }
  for (const [field, value] of Object.entries(values)) write(field, value)
  for (const [member, own] of byMember) writeOrNote(() => (target[member] = own), member, refused)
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
