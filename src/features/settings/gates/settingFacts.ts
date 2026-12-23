import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { mergedSettings } from '@/engine/engineSettings'
import { cachedOn } from '@/engines/core/cachedOn'
import { worldFacts, type WorldFacts } from '@/features/details/engineWorld'
import type { JsonValue, Level, SkyPartName } from '@/model/level'
import type { Project } from '@/model/project'
import { skyAsDrawn } from '@/model/skyDrawn'
import { fieldsOf, partsOf } from '@/model/skyParts'
import type { KernelReading } from '@/runtime/bloomKernel'
import type { StagedSetting } from '@/stores/settingsDraft'
import { isPlainRecord } from '@shared/guards'
import type { EditorFact } from './conditions'
import { NO_CONTENT, type SceneContent, type SceneContentFact } from './sceneContent'

/**
 * What a gate reads: Details' `worldFacts`, given the value IN EFFECT rather than the one written.
 * The engine resolves a setting by `default < scene < quality < page < editor`
 * (`sdk-core/src/runtime/renderSettings.ts`), so what is on screen may not be what a project stored.
 */
export type SettingFacts = WorldFacts & {
  /** Whether a level is open; what belongs to a scene says nothing without one (`holds`). */
  hasLevel: boolean
  /** A field of a sky part as Details sets it, undefined where the sky does not hold the part. */
  skyField: (part: SkyPartName, field: string) => unknown
  /** Each light of the air, its fields by name: the sky's sun, the directional lamps. */
  airLights: readonly ((field: string) => unknown)[]
  /** A compiler default of the project, by a dotted path. */
  compiler: (path: string) => unknown
  physics: (name: string) => unknown
  /** A value of the level's post-process, by a dotted path; `bloom.method`, the one drawn,
   *  null while its kernel is read. */
  post: (path: string) => unknown
  /** Whether the scene holds a content some settings need (`sceneContent.ts`). */
  scene: (fact: SceneContentFact) => boolean
  /**
   * The settings a group standing on a named level writes over the page's own value, by world name:
   * the engine applies that level after the values, and a named level wins on purpose.
   */
  levelWritten: ReadonlySet<string>
  /** « Adaptative » in the Quality panel. */
  dynamicResolution: boolean
  /** A line of the window's own registry, what is staged included. */
  line: (path: string) => unknown
  editor: (fact: EditorFact) => boolean
}

export type FactSources = {
  /** `modules`: the sky switched off has the world hold no part of it (`worldFacts`). */
  project: Pick<Project, 'engine' | 'compiler' | 'modules'> | null
  /** `actors` for the lights of the air: unset, the scene holds none. */
  level: (Pick<Level, 'settings'> & Partial<Pick<Level, 'actors'>>) | null
  /** What the scene holds, read once per change of it (`useGateScene`); none where unset. */
  content?: SceneContent
  /** The window's buffer: a row wakes when its master is staged, not once it is applied. */
  staged: Readonly<Record<string, StagedSetting>>
  /** Where the reading of the bloom's kernel is (`stores/bloomKernels.ts`), null without one. */
  kernel?: KernelReading | null
  /** The levels the hardware benchmark gave, `null` until one is known. */
  hardwareGroups: Readonly<Record<string, string>> | null
  lines: Readonly<Record<string, unknown>>
  editor: Readonly<Partial<Record<EditorFact, boolean>>>
}

/** What the world writes under a name of its own: the preset's table names the registry's. */
const WORLD_NAME: Readonly<Record<string, string>> = { antialiasing: 'temporalAntialiasing' }

/** The registry's settings a group always writes, listed or not (`quality.ts`: `qualityWriter`). */
const ALWAYS_WRITTEN: Readonly<Record<string, readonly string[]>> = {
  edgeSmoothing: ['antialiasing'],
  indirectLight: ['bounce'],
  viewDistance: ['pixelError'],
}

/** What the level's post-process starts on: the engine's own, where the level sets nothing. */
const POST_DEFAULTS: Readonly<Record<string, unknown>> = {
  exposure: 'auto',
  toneMapping: 'filmic',
  vignette: 0.4,
  'bloom.method': 'gaussian',
  'bloom.intensity': 0.675,
}

/**
 * The method a convolution's bloom draws by: the engine refuses it without its kernel, and the
 * Gaussian blurs draw (`bloomOptions.ts`, `refuseKernelless`). Null while the kernel is read: one
 * method draws, the other is about to, and neither's settings are without effect.
 */
function convolutionDrawn(kernel: KernelReading | null | undefined): string | null {
  if (kernel === 'reading') return null
  return kernel === 'read' ? 'convolution' : 'gaussian'
}

/** What a lamp's field is unset: `cloudShadow.ts`, `flag`, `CLOUD_SHADOW_LIGHT_RULES`. */
const LAMP_DEFAULTS: Readonly<Record<string, unknown>> = { cloudShadowStrength: 1 }

type Actors = NonNullable<NonNullable<FactSources['level']>['actors']>

/** The scene's lamps that may light the air: `atmosphereSun.ts`, `mayLightAir`. */
function lampsOfTheAir(actors: Actors | undefined): SettingFacts['airLights'] {
  return (actors ?? []).flatMap(actor => {
    if (actor.kind !== 'light' || actor.light !== 'directional' || actor.visible === false)
      return []
    const engine = actor.engine?.light
    if (engine?.atmosphereSun === false) return []
    return [
      (field: string) =>
        field === 'castShadow' ? actor.castShadow : (engine?.[field] ?? LAMP_DEFAULTS[field]),
    ]
  })
}

type Values = Record<string, unknown>

/** `stored` with what is staged under `prefix`: `null` is a restore, so the name goes away. */
function withStaged<V extends JsonValue>(
  stored: Readonly<Record<string, V>> | undefined,
  staged: FactSources['staged'],
  prefix: string,
): Record<string, V> {
  const values: Record<string, V> = { ...stored }
  for (const [key, { value }] of Object.entries(staged)) {
    if (!key.startsWith(prefix)) continue
    const name = key.slice(prefix.length)
    if (value === null || value === undefined) delete values[name]
    else values[name] = value as V // staged by this name's own control, of this name's own type
  }
  return values
}

/** The project and the level with the window's buffer over each: the sources `mergedSettings` reads. */
function drafted(sources: FactSources) {
  const { project, level, staged } = sources
  const engine = (scope: 'project' | 'level', stored: Project['engine']) => {
    const groups = withStaged(stored?.quality?.groups, staged, `quality.${scope}.group.`)
    const preset = staged[`quality.${scope}.preset`]?.value
    return {
      values: withStaged(stored?.values, staged, `engine.${scope}.`),
      physics: withStaged(stored?.physics, staged, `physics.${scope}.`),
      quality: {
        ...stored?.quality,
        ...(typeof preset === 'string' ? { preset } : {}),
        groups,
      },
    }
  }
  return {
    project: { engine: engine('project', project?.engine) },
    level: level && {
      settings: { ...level.settings, engine: engine('level', level.settings.engine) },
    },
  }
}

type LevelWrites = NonNullable<EngineSchema['quality']['levelWrites']>

const listedByGroup = new WeakMap<LevelWrites, Map<string, readonly string[]>>()

/** Every setting a group's levels name: no level writes the others (`quality.ts`). */
function listedIn(writes: LevelWrites, group: string): readonly string[] {
  const listed = cachedOn(
    listedByGroup,
    writes,
    () =>
      new Map(
        Object.entries(writes).map(([name, levels]) => [
          name,
          [
            ...new Set([
              ...Object.values(levels).flatMap(values => Object.keys(values)),
              ...(ALWAYS_WRITTEN[name] ?? []),
            ]),
          ],
        ]),
      ),
  )
  return listed.get(group) ?? []
}

const worldName = (name: string): string => WORLD_NAME[name] ?? name

/**
 * What the world holds of every setting. The preset writes the `quality` layer, under the project's
 * values; a group on a level of its own writes the `page` layer, and `applyEngineSettings` writes it
 * after them, so it wins, with a setting's default for what the level does not name. The names the
 * levels write are answered apart (`written`), for the row that takes no change.
 */
function inEffect(
  schema: EngineSchema,
  merged: ReturnType<typeof mergedSettings>,
  hardware: FactSources['hardwareGroups'],
  defaultOf: (name: string) => unknown,
): { values: Values; written: ReadonlySet<string> } {
  const writes = schema.quality.levelWrites
  if (!writes)
    return { values: levelsNamed(schema, { ...merged.values }, defaultOf), written: new Set() }
  const quality = merged.quality ?? {}
  const preset = quality.preset ?? 'auto'
  const under: Values = {}
  const over: Values = {}
  for (const [group, levels] of Object.entries(writes)) {
    const followed = preset === 'auto' ? (hardware?.[group] ?? 'max') : preset
    for (const [name, value] of Object.entries(levels[followed] ?? {}))
      under[worldName(name)] = value
    const own = quality.groups?.[group]
    if (own === undefined || own === 'preset') continue
    for (const name of listedIn(writes, group)) {
      const named = worldName(name)
      over[named] = levels[own]?.[name] ?? defaultOf(named)
    }
  }
  return {
    values: levelsNamed(schema, { ...under, ...merged.values, ...over }, defaultOf),
    written: new Set(Object.keys(over)),
  }
}

const switchableLevels = new WeakMap<EngineSchema, ReadonlySet<string>>()

/** The settings that take a level or a switch: `temporalAntialiasing`, `reflectionQuality`… */
function takingASwitch(schema: EngineSchema): ReadonlySet<string> {
  return cachedOn(
    switchableLevels,
    schema,
    () =>
      new Set(
        [...schema.families.map(family => family.fields), schema.world].flatMap(fields =>
          Object.entries(fields).flatMap(([name, field]) =>
            field.anyOf?.some(one => one.type === 'boolean') &&
            field.anyOf.some(one => one.enum?.includes('off'))
              ? [name]
              : [],
          ),
        ),
      ),
  )
}

/** Such a setting's switch as the level it stands for: `true` its default, `false` none. */
function levelsNamed(
  schema: EngineSchema,
  values: Values,
  defaultOf: (name: string) => unknown,
): Values {
  const switches = takingASwitch(schema)
  const named = { ...values }
  for (const [name, asked] of Object.entries(values))
    if (typeof asked === 'boolean' && switches.has(name))
      named[name] = asked ? defaultOf(name) : 'off'
  return named
}

/** The value at a dotted path of nested records. */
function atPath(values: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((held, part) => (isPlainRecord(held) ? held[part] : undefined), values)
}

/** The default at a dotted path of a schema's fields. */
function defaultAt(fields: Readonly<Record<string, FieldSchema>>, path: string): unknown {
  const [first = '', ...rest] = path.split('.')
  const found = rest.reduce<FieldSchema | undefined>(
    (held, part) => held?.properties?.[part],
    fields[first],
  )
  return found?.default
}

/** The facts as `sources` hold them. Pure: `GateProvider` calls it once per change of a source. */
export function settingFacts(schema: EngineSchema, sources: FactSources): SettingFacts {
  const { project, level } = drafted(sources)
  const merged = mergedSettings(project, level)
  // Once, here: the world's facts take it as it stands (drawing it again changes nothing) and
  // `skyField` reads its parts.
  const drawn = skyAsDrawn(sources.level?.settings.sky ?? false)
  const defaults = worldFacts(schema)
  const effect = inEffect(schema, merged, sources.hardwareGroups, defaults.setting)
  const world = worldFacts(schema, effect.values, drawn, sources.project?.modules)
  const compilerValues = withStaged(sources.project?.compiler, sources.staged, 'compiler.')
  const skyField: SettingFacts['skyField'] = (part, field) => {
    if (!world.skyHas(part)) return undefined
    return (
      // The schema's default is the level's own (`SKY_SCHEMA` reads it over the light's rule).
      fieldsOf(partsOf(drawn)[part])[field] ?? schema.sky[part]?.[field]?.default
    )
  }
  const lamps = lampsOfTheAir(sources.level?.actors)
  return {
    ...world,
    hasLevel: sources.level !== null,
    levelWritten: effect.written,
    skyField,
    // No lamp lights an air the world does not draw: the sky switched off by the project.
    airLights:
      world.skyOffReason !== undefined
        ? []
        : world.skyHas('sun')
          ? [field => skyField('sun', field), ...lamps]
          : lamps,
    compiler: path => atPath(compilerValues, path) ?? defaultAt(schema.compiler.properties, path),
    physics: name => merged.physics?.[name] ?? schema.objects.physicsWorld[name]?.default,
    post: path => {
      const value = atPath(sources.level?.settings.post, path) ?? POST_DEFAULTS[path]
      return path === 'bloom.method' && value === 'convolution'
        ? convolutionDrawn(sources.kernel)
        : value
    },
    scene: fact => (sources.content ?? NO_CONTENT)[fact],
    dynamicResolution: merged.quality?.resolution?.dynamic === true,
    line: path => sources.lines[path],
    editor: fact => sources.editor[fact] === true,
  }
}
