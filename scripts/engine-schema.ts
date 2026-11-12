/**
 * The engine's whole settings surface as one JSON file, `public/engine/schema.json`, read by the
 * editor to draw its settings windows and by agents to know every option — generated from the
 * engine's own tables so it never drifts:
 * - `families`: every run-time setting family (`SETTING_FAMILIES`), its world accessor and its
 *   fields with the engine's descriptions, defaults and bounds (`EXPLORER_OPTIONS_SCHEMA`);
 * - `world`: the other world options (budgets, pixel ratio…);
 * - `quality`, `diagnostics`, `compiler` (`COMPILER_OPTIONS_SCHEMA`, HLOD included);
 * - `objects`: the writable fields of Material, Light, Mesh/Object3D and of a physics body and
 *   world, read from the engine's declarations with their documentation; and the character's
 *   (`world.controls` of kind `character`: its body and moves, its head, its spring arm), from the
 *   engine's own defaults (`HUMAN_BODY`, `HEAD_DEFAULTS`, `ARM_DEFAULTS`); and a vehicle's
 *   (`vehicle.car`, `motorcycle`, `tracked`), with `vehicleKinds`: each kind's own machine
 *   (`VEHICLE_SPECS`) and the options it never reads (`VEHICLE_UNREAD_OPTIONS`).
 *
 *   pnpm engine:schema
 */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { isPlainRecord } from '../src/shared/guards.ts'
import { ENGINE, ENGINE_TYPES, ROOT } from './engine.ts'

const OUT = resolve(ROOT, 'public/engine/schema.json')
/**
 * The fields' English sentences, beside `schema.json` and named by it with their hash: some
 * 500 KB the editor's start does without, read by the forms that fall back on them and by agents.
 */
const DESCRIPTIONS = 'schema-descriptions.json'
const SCRATCH = resolve(ROOT, 'node_modules/.cache/engine-schema')

const ENTRY = `
export { SETTING_FAMILIES, memberOf } from '${ENGINE}/packages/sdk-core/src/runtime/settingFamilies.ts'
export { EXPLORER_OPTIONS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/explorerOptionsSchema.ts'
export { COMPILER_OPTIONS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/compilerOptionsSchema.ts'
export { TRILLION3D_RUNTIME_TOOLS } from '${ENGINE}/packages/sdk-core/src/llm/runtimeToolsSchema.ts'
export { DIAGNOSTICS } from '${ENGINE}/packages/sdk-core/src/diagnostic/views.ts'
export { QUALITY_PRESETS, RESOLUTION_MODES } from '${ENGINE}/packages/sdk-core/src/runtime/qualityNames.ts'
export { QUALITY_LEVELS } from '${ENGINE}/packages/sdk-core/src/runtime/qualityLevels.ts'
export { QUALITY_GROUPS } from '${ENGINE}/packages/sdk-core/src/runtime/renderSettings.ts'
export { ruleSchema } from '${ENGINE}/packages/sdk-core/src/llm/schemaParts.ts'
export { SKY_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/skySchema.ts'
export { OBJECT_DEFAULTS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/objectDefaultsSchema.ts'
export { RAGDOLL_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/ragdollSchema.ts'
export { STRUCTURED_FIELDS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/structuredFieldsSchema.ts'
export { CAMERA_POST_PROCESS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/cameraPostProcessSchema.ts'
export { WORLD_SETTINGS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/worldSettingsSchema.ts'
export { SUN_LIGHT_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/sunPart.ts'
export { LIGHT_SHAFT_LIGHT_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/lightShafts.ts'
export { CLOUD_SHADOW_LIGHT_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/cloudShadow.ts'
export { SKY_LIGHT_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/skyLight.ts'
export { CLOUD_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/clouds.ts'
export { CLOUD_MATERIAL_RULES } from '${ENGINE}/packages/sdk-core/src/modules/sky/cloudMaterial.ts'
export { ATMOSPHERE_DEFAULTS } from '${ENGINE}/packages/sdk-core/src/scene/core/atmosphere.ts'
export { HEIGHT_FOG_DEFAULTS } from '${ENGINE}/packages/sdk-core/src/scene/core/fogHeight.ts'
export { COLLISION_CHANNELS, COLLISION_PROFILES, RESPONSE, defaultProfile } from '${ENGINE}/packages/sdk-core/src/physics/collisionChannels.ts'
export { HUMAN_BODY } from '${ENGINE}/packages/sdk-core/src/collision/characterSettings.ts'
export { HEAD_DEFAULTS } from '${ENGINE}/packages/sdk-browser/src/camera/controls/look.ts'
export { ARM_DEFAULTS } from '${ENGINE}/packages/sdk-browser/src/camera/controls/characterArm.ts'
export { STREAMING_SOURCE_RULES, STREAMING_SHAPE_RULES } from '${ENGINE}/packages/sdk-core/src/contracts/streamingSourceOptions.ts'
export { VEHICLE_SPECS, VEHICLE_UNREAD_OPTIONS } from '${ENGINE}/packages/sdk-core/src/physics/vehicle/vehicleSpec.ts'
`

/** Tables the engine keeps module-private: exported for this build only, so their fields can be
 *  listed without asking the engine to publish them (an engine gap, `docs/fr/ecarts-moteur.md`). */
const PRIVATE_TABLES: Record<string, string> = {
  'scene/core/atmosphere.ts': 'ATMOSPHERE_DEFAULTS',
}
const PRIVATE_FILTER = new RegExp(
  `sdk-core/src/(${Object.keys(PRIVATE_TABLES)
    .map(file => file.replace(/[.]ts$/, ''))
    .join('|')})\\.ts$`,
)
const exposePrivate = {
  name: 'expose-private-tables',
  setup(bundler: {
    onLoad: (
      options: { filter: RegExp },
      run: (args: { path: string }) => Promise<{ contents: string; loader: 'ts' } | undefined>,
    ) => void
  }) {
    bundler.onLoad({ filter: PRIVATE_FILTER }, async ({ path }) => {
      const table = Object.entries(PRIVATE_TABLES).find(([file]) => path.endsWith(file))?.[1]
      if (!table) return undefined
      return { contents: `${await readFile(path, 'utf8')}\nexport { ${table} }\n`, loader: 'ts' }
    })
  },
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Schema = { [key: string]: Json }

/** A rule's default kept when it is plain JSON (a number, a flag, a vector, a word). */
function asJson(value: unknown): Json | undefined {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return value as Json // checked just above
  if (Array.isArray(value) && value.every(item => asJson(item) !== undefined))
    return value as Json[] // every item checked
  return undefined
}
type Family = { rules: Record<string, unknown>; group: string | null }

async function engineTables() {
  await mkdir(SCRATCH, { recursive: true })
  const entry = resolve(SCRATCH, 'entry.ts')
  const out = resolve(SCRATCH, 'tables.mjs')
  await writeFile(entry, ENTRY)
  await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'warning',
    plugins: [exposePrivate],
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

const HIDDEN_WORLD = new Set(['manifestUrl', 'scope', 'interactive'])

/** One TypeScript program over every declaration file read: parsing the engine's types once. */
type Declarations = { program: ts.Program; checker: ts.TypeChecker }

function declarations(files: string[]): Declarations {
  const program = ts.createProgram(files, { allowJs: false, noResolve: false, skipLibCheck: true })
  return { program, checker: program.getTypeChecker() }
}

/** The declaration named `name` in `file`: a class, an interface or a type alias. */
function declared({ program }: Declarations, file: string, name: string): ts.Node {
  const source = program.getSourceFile(file)
  if (!source) throw new Error(`No declarations at ${file}`)
  let found: ts.Node | undefined
  const visit = (node: ts.Node) => {
    const named =
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    if (named && node.name?.text === name) found = node
    else ts.forEachChild(node, visit)
  }
  visit(source)
  if (!found) throw new Error(`No ${name} in ${file}`)
  return found
}

/** The string literals of a union type alias, or of its members' `key` property (a tagged union);
 *  refused when it lists none: a schema with no choice is no schema. */
function literalsOf(types: Declarations, file: string, name: string, key?: string): string[] {
  const node = declared(types, file, name)
  if (!ts.isTypeAliasDeclaration(node)) throw new Error(`${name} is not a type alias`)
  const type = types.checker.getTypeAtLocation(node.name)
  const members = type.isUnion() ? type.types : [type]
  const tags = members.map(member => {
    const tag = key ? member.getProperty(key) : undefined
    const literal = tag ? types.checker.getTypeOfSymbol(tag) : member
    return literal.isStringLiteral() ? literal.value : null
  })
  const names = tags.filter((tag): tag is string => tag !== null)
  if (names.length === 0) throw new Error(`${name} lists no name: has the engine widened it?`)
  return names
}

/** The writable, plainly typed fields of a declared class or interface, with their docs; with
 *  `meanings`, the others too, as their docs alone; with `defaults`, each one's `@defaultValue`. */
function declaredFields(
  types: Declarations,
  file: string,
  name: string,
  meanings = false,
  defaults = false,
): Record<string, Schema> {
  const { program, checker } = types
  const source = program.getSourceFile(file)
  if (!source) throw new Error(`No declarations at ${file}`)
  const fields: Record<string, Schema> = {}
  const visit = (node: ts.Node) => {
    if (
      (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
      node.name?.text === name
    ) {
      const type = checker.getTypeAtLocation(node.name)
      for (const symbol of type.getProperties()) {
        const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
        if (!declaration || symbol.name.startsWith('_') || symbol.name.startsWith('is')) continue
        const modifiers = ts.canHaveModifiers(declaration)
          ? (ts.getModifiers(declaration) ?? [])
          : []
        const readonly = modifiers.some(
          m =>
            m.kind === ts.SyntaxKind.ReadonlyKeyword ||
            m.kind === ts.SyntaxKind.PrivateKeyword ||
            m.kind === ts.SyntaxKind.ProtectedKeyword,
        )
        const fieldType = checker.getTypeOfSymbolAtLocation(symbol, declaration)
        const description = ts
          .displayPartsToString(symbol.getDocumentationComment(checker))
          .replace(/\s+/g, ' ')
          .trim()
        const said = {
          description,
          ...unitOf(symbol, checker),
          ...(defaults ? defaultOf(symbol, checker) : {}),
        }
        const schema = schemaOf(checker, fieldType, readonly)
        if (schema) fields[symbol.name] = { ...schema, ...said }
        else if (meanings) fields[symbol.name] = said
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return fields
}

/**
 * The unit a field is counted in (the engine's `SettingUnit`: `radians`, `metres`…), by its
 * declaration's `@unit` tag; none for a factor, a share or a count.
 */
function unitOf(symbol: ts.Symbol, checker: ts.TypeChecker): { unit?: string } {
  const tag = symbol.getJsDocTags(checker).find(one => one.name === 'unit')
  const unit = tag?.text ? ts.displayPartsToString(tag.text).trim() : ''
  return unit ? { unit } : {}
}

/** A field's `@defaultValue`, as the JSON its declaration writes it; none where it is no JSON. */
function defaultOf(symbol: ts.Symbol, checker: ts.TypeChecker): { default?: Json } {
  const tag = symbol.getJsDocTags(checker).find(one => one.name === 'defaultValue')
  if (!tag?.text) return {}
  try {
    const value = asJson(JSON.parse(ts.displayPartsToString(tag.text)))
    return value === undefined ? {} : { default: value }
  } catch {
    return {}
  }
}

/** The unit `schema` is counted in, to lay over another schema of the same field. */
const unitIn = (schema: Schema | undefined): { unit?: string } =>
  typeof schema?.unit === 'string' ? { unit: schema.unit } : {}

/** A field's kind, when it is one a form can draw; a colour is a readonly `Color` set in place. */
function schemaOf(checker: ts.TypeChecker, type: ts.Type, readonly: boolean): Schema | null {
  const text = checker.typeToString(type)
  if (/^Color$/.test(text)) return { type: 'string', format: 'color' }
  if (readonly) return null
  const parts = type.isUnion()
    ? type.types.filter(t => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
    : [type]
  if (parts.every(t => t.flags & ts.TypeFlags.BooleanLike)) return { type: 'boolean' }
  if (parts.every(t => t.flags & ts.TypeFlags.NumberLike)) return { type: 'number' }
  // Names, and patterns a project names its own by (a collision channel's `gameTrace${number}`):
  // the names are a form's choices.
  const names = parts.filter(t => t.isStringLiteral())
  const named = parts.every(t => t.isStringLiteral() || t.flags & ts.TypeFlags.TemplateLiteral)
  if (names.length > 1 && named) return { type: 'string', enum: names.map(t => t.value) }
  if (parts.every(t => t.flags & ts.TypeFlags.String)) return { type: 'string' }
  return null
}

type Rules = Record<string, { kind: string }>

/** A rule table as JSON-schema fields, with the meanings the declarations carry where they exist. */
function rulesSchema(
  ruleSchema: (rule: unknown, description: string) => Schema,
  rules: Rules,
  docs: Record<string, Schema> = {},
) {
  const field = (name: string, rule: unknown): Schema => {
    const schema = ruleSchema(rule, String(docs[name]?.description ?? ''))
    // The engine's rule holds the default the LLM schema leaves out; an open bound is no bound.
    const value =
      typeof rule === 'object' && rule !== null && 'default' in rule
        ? asJson(rule.default)
        : undefined
    const { minimum, maximum, ...rest } = schema
    return {
      ...rest,
      ...unitIn(docs[name]),
      ...(bounded(minimum) ? { minimum } : {}),
      ...(bounded(maximum) ? { maximum } : {}),
      ...(value !== undefined ? { default: value } : {}),
    }
  }
  return Object.fromEntries(Object.entries(rules).map(([name, rule]) => [name, field(name, rule)]))
}

const bounded = (value: Json | undefined): value is number =>
  typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER

/**
 * A sky field as the engine's own sky schema publishes it: a colour a person picks marked so
 * (`format: 'color'`, 0 to 1; a coefficient or a scale is `linear-rgb`, never a picker), counted in
 * the unit (`unit`) given it, and said in the engine's sentence.
 */
function markedField(schema: Schema, engine: Schema | undefined): Schema {
  const said = engine?.description || schema.description
  return {
    ...schema,
    ...(engine?.format === 'color' && { format: 'color' }),
    ...unitIn(engine),
    ...(said && { description: said }),
  }
}

/** The sky's parts, each field marked as the engine's own sky schema publishes it (`markedField`). */
function markedSky(
  marked: Record<string, Record<string, Schema>>,
  parts: Record<string, Record<string, Schema>>,
) {
  return Object.fromEntries(
    Object.entries(parts).map(([part, fields]) => [
      part,
      Object.fromEntries(
        Object.entries(fields).map(([field, schema]) => [
          field,
          markedField(schema, marked[part]?.[field]),
        ]),
      ),
    ]),
  )
}

/** Defaults written as plain values: each field's kind read from its default. */
function defaultsSchema(defaults: Record<string, unknown>, docs: Record<string, Schema> = {}) {
  const out: Record<string, Schema> = {}
  for (const [field, value] of Object.entries(defaults)) {
    const description = String(docs[field]?.description ?? '')
    // A default of none (`null`, the engine's own choice): the kind is the declaration's.
    if (value === null && docs[field]) out[field] = { ...docs[field], default: null }
    else if (typeof value === 'boolean')
      out[field] = { type: 'boolean', default: value, description }
    else if (typeof value === 'number')
      out[field] = { type: 'number', default: value, description, ...unitIn(docs[field]) }
    // A text among the declaration's names keeps them as its choices (`schemaOf`).
    else if (typeof value === 'string') {
      const names = docs[field]?.enum
      out[field] = { type: 'string', ...(names && { enum: names }), default: value, description }
    } else if (Array.isArray(value) && value.every(v => typeof v === 'number'))
      out[field] = {
        type: 'array',
        items: { type: 'number' },
        minItems: value.length,
        default: value,
        description,
        ...unitIn(docs[field]),
      }
  }
  return out
}

/**
 * The physics world's options with their defaults — what a scene that leaves one out gives the
 * running world back —, its budget the struct of named numbers the engine publishes, its default
 * each envelope's. The gravity is the level's own (its World Settings): left out.
 */
function physicsWorldSchema(
  declared: Record<string, Schema>,
  budget: Schema,
): Record<string, Schema> {
  const { gravity: _level, budget: said, ...fields } = declared
  const envelopes = isPlainRecord(budget.properties) ? budget.properties : {}
  const fallback = Object.fromEntries(
    Object.entries(envelopes).flatMap(([name, envelope]) =>
      isPlainRecord(envelope) && envelope.default !== undefined ? [[name, envelope.default]] : [],
    ),
  )
  const { nullable: _none, ...struct } = budget
  return {
    ...fields,
    budget: { ...struct, description: said?.description ?? '', default: fallback },
  }
}

/**
 * A streaming source's settings (`STREAMING_SOURCE_RULES`) and its two lists — the grids it
 * targets and its shapes, each a shape's settings (`STREAMING_SHAPE_RULES`) —, with the meanings
 * the declarations carry: what an actor's streaming source component holds. Its node, its name
 * and whether it streams are the actor's own — its node, its name, its component's switch —, left
 * out.
 */
function streamingSourceSchema(
  ruleSchema: (rule: unknown, description: string) => Schema,
  sourceRules: Rules,
  shapeRules: Rules,
  declared: Record<string, Schema>,
  shapeDeclared: Record<string, Schema>,
): Record<string, Schema> {
  const { name: _name, enabled: _enabled, ...own } = sourceRules
  return {
    ...rulesSchema(ruleSchema, own, declared),
    targetGrids: { ...declared.targetGrids, type: 'array', items: { type: 'string' }, default: [] },
    shapes: {
      ...declared.shapes,
      type: 'array',
      items: { type: 'object', properties: rulesSchema(ruleSchema, shapeRules, shapeDeclared) },
      default: [],
    },
  }
}

type VehicleKinds = Record<string, Record<string, unknown>>

/**
 * A vehicle's fields, as `vehicle.<kind>(body, options)` takes them: each kind of value read off
 * the car's machine (`VEHICLE_SPECS`) where the declaration types none — a list of gear ratios, a
 * torque curve of `[rpm, torque]` pairs —, the meanings the declarations'. No default: each kind
 * starts as its own machine (`vehicleKinds`). Its kind and its wheels, which the engine takes as
 * the family's member and as meshes, are named: a kind, and the names of the body's children.
 */
function vehicleSchema(
  specs: VehicleKinds,
  docs: Record<string, Schema>,
  kinds: string[],
  options: Record<string, Schema>,
): Record<string, Schema> {
  const car = specs.car ?? {}
  const kindOf = (field: string, value: unknown): Schema => {
    const { default: _none, ...declared } = docs[field] ?? {}
    if (declared.type) return declared
    const pairs = Array.isArray(value) && value.every(Array.isArray)
    const item: Schema = pairs
      ? { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }
      : { type: 'number' }
    return { ...declared, type: 'array', items: item, minItems: 1 }
  }
  return {
    kind: {
      type: 'string',
      enum: kinds,
      description:
        'The machine the body is: a car (three wheels or more), a motorcycle (two, it keeps itself upright) or a tracked vehicle (two wheels or more on each side, steered by its tracks); each starts as its own real machine.',
    },
    wheels: {
      type: 'array',
      items: { type: 'string' },
      description: `The names of the body's children that are its wheels. ${String(options.wheels?.description ?? '')}`,
    },
    ...Object.fromEntries(
      Object.entries(car).map(([field, value]) => [field, kindOf(field, value)]),
    ),
  }
}

/**
 * Each kind's machine (`VEHICLE_SPECS`) and the options it never reads, with why
 * (`VEHICLE_UNREAD_OPTIONS`).
 */
function vehicleKinds(specs: VehicleKinds, unread: VehicleKinds) {
  return Object.fromEntries(
    Object.entries(specs).map(([kind, spec]) => [
      kind,
      { defaults: spec, ignored: unread[kind] ?? {} },
    ]),
  )
}

/** An English sentence of the engine's, which `schema.json` leaves to `DESCRIPTIONS`. */
const isText = (key: string, value: unknown): boolean =>
  key === 'description' && typeof value === 'string'

/**
 * Every non-empty sentence of `value`, by where it stood (`families/3/fields/bloomIntensity`):
 * what the editor sets back with the forms that fall back on it (`loadEngineDescriptions`).
 */
function descriptionsIn(
  value: unknown,
  at: readonly string[] = [],
  out: Record<string, string> = {},
): Record<string, string> {
  if (Array.isArray(value))
    value.forEach((item, index) => descriptionsIn(item, [...at, `${index}`], out))
  else if (isPlainRecord(value))
    for (const [key, item] of Object.entries(value))
      if (!isText(key, item)) descriptionsIn(item, [...at, key], out)
      else if (typeof item === 'string' && item) out[at.join('/')] = item
  return out
}

async function main() {
  const tables = await engineTables()
  // The explorer's options are a tool's parameters, which carry no unit: each world setting's is
  // in the engine's own schema of them (`WORLD_SETTINGS_SCHEMA`).
  const settings: Record<string, { property: Schema }> = tables.WORLD_SETTINGS_SCHEMA
  const explorer: Record<string, Schema> = Object.fromEntries(
    Object.entries<Schema>(tables.EXPLORER_OPTIONS_SCHEMA.properties).map(([field, schema]) => [
      field,
      { ...schema, ...unitIn(settings[field]?.property) },
    ]),
  )
  const families: Record<string, Family> = tables.SETTING_FAMILIES
  const inFamilies = new Set<string>()
  const familyList = Object.entries(families).map(([name, family]) => {
    const fields: Record<string, Schema> = {}
    for (const field of Object.keys(family.rules)) {
      inFamilies.add(field)
      fields[field] = explorer[field] ?? { description: '' }
    }
    return { name, member: tables.memberOf(name), group: family.group, fields }
  })
  const world = Object.fromEntries(
    Object.entries(explorer).filter(
      ([field]) => !inFamilies.has(field) && !HIDDEN_WORLD.has(field),
    ),
  )
  const FILES = {
    atmosphere: 'sdk-core/src/scene/core/atmosphere.d.ts',
    fog: 'sdk-core/src/scene/core/fogHeight.d.ts',
    material: 'sdk-core/src/world/material/material.d.ts',
    light: 'sdk-core/src/world/light/light.d.ts',
    mesh: 'sdk-core/src/world/object/mesh.d.ts',
    body: 'sdk-core/src/physics/options.d.ts',
    physicsWorld: 'sdk-browser/src/physics/worldPhysicsOptions.d.ts',
    character: 'sdk-core/src/collision/characterSettings.d.ts',
    head: 'sdk-browser/src/camera/controls/look.d.ts',
    arm: 'sdk-browser/src/camera/controls/characterArm.d.ts',
    vehicleSpec: 'sdk-core/src/physics/vehicle/vehicleSpec.d.ts',
    vehicle: 'sdk-core/src/physics/vehicle/vehicle.d.ts',
    collision: 'sdk-core/src/physics/collisionChannels.d.ts',
    streamingSource: 'sdk-core/src/contracts/streamingSourceOptions.d.ts',
  }
  const path = (file: string) => resolve(ENGINE_TYPES, file)
  const types = declarations(Object.values(FILES).map(path))
  const fields = (file: string, name: string) => declaredFields(types, path(file), name)
  const schema = {
    generatedFrom: 'trillion3d',
    families: familyList,
    world,
    quality: {
      presets: ['auto', ...tables.QUALITY_PRESETS],
      groups: tables.QUALITY_GROUPS,
      levels: ['preset', ...tables.QUALITY_PRESETS],
      resolutionModes: Object.keys(tables.RESOLUTION_MODES),
      levelWrites: tables.QUALITY_LEVELS,
    },
    diagnostics: Object.entries(tables.DIAGNOSTICS).map(([mode, info]) => ({
      mode,
      ...(info as Schema),
    })),
    compiler: tables.COMPILER_OPTIONS_SCHEMA,
    tools: tables.TRILLION3D_RUNTIME_TOOLS.map((tool: { name: string; description: string }) => ({
      name: tool.name,
      description: tool.description,
    })),
    // What a fresh object of each type and kind holds, from the engine's own factories.
    objectDefaults: tables.OBJECT_DEFAULTS_SCHEMA,
    ragdoll: tables.RAGDOLL_SCHEMA,
    // A camera's own post-process (`Camera.postProcessSettings`): each field, its family, its blend.
    cameraPostProcess: tables.CAMERA_POST_PROCESS_SCHEMA,
    sky: markedSky(tables.SKY_SCHEMA, {
      atmosphere: defaultsSchema(
        tables.ATMOSPHERE_DEFAULTS,
        fields(FILES.atmosphere, 'SceneAtmosphere'),
      ),
      sun: {
        ...rulesSchema(tables.ruleSchema, tables.SUN_LIGHT_RULES),
        ...rulesSchema(tables.ruleSchema, tables.LIGHT_SHAFT_LIGHT_RULES),
        ...rulesSchema(tables.ruleSchema, tables.CLOUD_SHADOW_LIGHT_RULES),
      },
      skyLight: rulesSchema(tables.ruleSchema, tables.SKY_LIGHT_RULES),
      heightFog: defaultsSchema(tables.HEIGHT_FOG_DEFAULTS, fields(FILES.fog, 'SceneHeightFog')),
      clouds: {
        ...rulesSchema(tables.ruleSchema, tables.CLOUD_RULES),
        ...rulesSchema(tables.ruleSchema, tables.CLOUD_MATERIAL_RULES),
      },
    }),
    // The collision tables, all from the engine: its 64 channels (the first eight its own), its
    // profiles, the profile a body gets when it names none, the responses and the shapes.
    collision: {
      channels: tables.COLLISION_CHANNELS,
      engineChannels: tables.COLLISION_CHANNELS.slice(0, 8),
      profiles: tables.COLLISION_PROFILES,
      defaultProfiles: {
        static: tables.defaultProfile('static'),
        dynamic: tables.defaultProfile('dynamic'),
        kinematic: tables.defaultProfile('kinematic'),
        sensor: tables.defaultProfile('static', true),
      },
      responses: Object.keys(tables.RESPONSE),
      enabled: literalsOf(types, path(FILES.collision), 'CollisionEnabled'),
      shapes: literalsOf(types, path(FILES.body), 'PhysicsShape', 'type'),
    },
    objects: {
      material: fields(FILES.material, 'Material'),
      light: fields(FILES.light, 'Light'),
      object: fields(FILES.mesh, 'Mesh'),
      body: {
        ...fields(FILES.body, 'PhysicsBodyOptions'),
        // What the declarations read above leave out, the engine's own schema of each: a body's
        // damping, its centre of mass and its inertia (its collision and shape have their rows).
        damping: tables.STRUCTURED_FIELDS_SCHEMA.body.damping,
        centerOfMassOffset: tables.STRUCTURED_FIELDS_SCHEMA.body.centerOfMassOffset,
        inertiaScale: tables.STRUCTURED_FIELDS_SCHEMA.body.inertiaScale,
      },
      physicsWorld: physicsWorldSchema(
        declaredFields(types, path(FILES.physicsWorld), 'WorldPhysicsOptions', true, true),
        tables.OBJECT_DEFAULTS_SCHEMA.fields.WorldPhysicsOptions.budget,
      ),
      character: {
        ...defaultsSchema(tables.HUMAN_BODY, fields(FILES.character, 'CharacterSettings')),
        ...defaultsSchema(tables.HEAD_DEFAULTS, fields(FILES.head, 'HeadSettings')),
        ...defaultsSchema(tables.ARM_DEFAULTS, fields(FILES.arm, 'CharacterArmSettings')),
      },
      vehicle: vehicleSchema(
        tables.VEHICLE_SPECS,
        declaredFields(types, path(FILES.vehicleSpec), 'VehicleSpec', true),
        literalsOf(types, path(FILES.vehicle), 'VehicleKind'),
        declaredFields(types, path(FILES.vehicle), 'VehicleOptions', true),
      ),
      streamingSource: streamingSourceSchema(
        tables.ruleSchema,
        tables.STREAMING_SOURCE_RULES,
        tables.STREAMING_SHAPE_RULES,
        declaredFields(types, path(FILES.streamingSource), 'StreamingSourceOptions', true),
        declaredFields(types, path(FILES.streamingSource), 'StreamingSourceShape', true),
      ),
    },
    vehicleKinds: vehicleKinds(tables.VEHICLE_SPECS, tables.VEHICLE_UNREAD_OPTIONS),
  }
  await mkdir(resolve(OUT, '..'), { recursive: true })
  const words = JSON.stringify(descriptionsIn(schema))
  const version = createHash('sha256').update(words).digest('hex').slice(0, 12)
  const named = { ...schema, descriptions: `${DESCRIPTIONS}?v=${version}` }
  await writeFile(
    OUT,
    JSON.stringify(named, (key, value: unknown) => (isText(key, value) ? undefined : value)),
  )
  await writeFile(resolve(OUT, '..', DESCRIPTIONS), words)
  const count = familyList.reduce((sum, f) => sum + Object.keys(f.fields).length, 0)
  const objects = Object.entries(schema.objects)
    .map(([k, v]) => `${k} ${Object.keys(v).length}`)
    .join(', ')
  const sky = Object.entries(schema.sky)
    .map(([k, v]) => `${k} ${Object.keys(v).length}`)
    .join(', ')
  console.log(`sky parts: ${sky}`)
  console.log(
    `engine schema: ${familyList.length} families, ${count} settings, ${Object.keys(world).length} world options, objects: ${objects} → ${OUT}`,
  )
}

if (import.meta.main) await main()
