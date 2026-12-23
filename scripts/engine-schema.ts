/**
 * The engine's whole settings surface as one JSON file, `public/engine/schema.json`, read by the
 * editor to draw its settings windows and by agents to know every option — generated from the
 * engine's own tables so it never drifts:
 * - `families`: every run-time setting family (`SETTING_FAMILIES`), its world accessor, the module
 *   through which alone it acts (`MODULE_SETTING_FAMILIES`: the sky's quality) and its
 *   fields with the engine's descriptions, defaults and bounds (`EXPLORER_OPTIONS_SCHEMA`);
 * - `world`: the other world options (budgets, pixel ratio…);
 * - `quality` (each resolution mode with its share, `resolutionShares`), `diagnostics`, `compiler`
 *   (`COMPILER_OPTIONS_SCHEMA`, HLOD included);
 * - `objects`: the writable fields of Material, Light, Mesh/Object3D and of a physics body and
 *   world, read from the engine's declarations with their documentation; and the character's
 *   (`world.controls` of kind `character`: its body and moves, its head, its arm camera), from the
 *   engine's own defaults (`HUMAN_BODY`, `HEAD_DEFAULTS`, `ARM_DEFAULTS`); and a vehicle's
 *   (`vehicle.car`, `motorcycle`, `tracked`: its tyre marks, sound and lists of differentials,
 *   anti-roll bars and wheels' own specs with their items' fields, each list bounded by
 *   `VEHICLE_LIST_LIMITS`, a « none » of its own marked `none`), with `vehicleKinds`: each kind's
 *   own machine (`VEHICLE_SPECS`) and the options it never reads (`VEHICLE_UNREAD_OPTIONS`);
 * - `objectDefaults`: what a fresh object of each type holds, and the film camera's lens and focus
 *   (`FILM_CAMERA_SCHEMA`, under `fields.FilmCamera`), and the bloom's convolution
 *   (`BLOOM_SCHEMA`, under `fields.Bloom.convolution`);
 * - `modules`: every module of the engine (`ENGINE_MODULES`), in its table's order — its name, its
 *   one-sentence summary, the modules it requires, its parts and whether it runs by default.
 *
 *   pnpm engine:schema
 */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { fieldsWhere, sameMembers } from '../src/shared/collections.ts'
import { isPlainRecord } from '../src/shared/guards.ts'
import { ENGINE, ENGINE_SCRATCH, ENGINE_TYPES, ROOT } from './engine.ts'

const OUT = resolve(ROOT, 'public/engine/schema.json')
/**
 * The fields' English sentences, beside `schema.json` and named by it with their hash: some
 * 500 KB the editor's start does without, read by the forms that fall back on them and by agents.
 */
const DESCRIPTIONS = 'schema-descriptions.json'
const SCRATCH = resolve(ENGINE_SCRATCH, 'engine-schema')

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
export { BLOOM_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/bloomSchema.ts'
export { RAGDOLL_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/ragdollSchema.ts'
export { STRUCTURED_FIELDS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/structuredFieldsSchema.ts'
export { CAMERA_POST_PROCESS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/cameraPostProcessSchema.ts'
export { FILM_CAMERA_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/sequenceSchema.ts'
export { WORLD_SETTINGS_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/worldSettingsSchema.ts'
export { COLLISION_CHANNELS, COLLISION_PROFILES, RESPONSE, defaultProfile } from '${ENGINE}/packages/sdk-core/src/physics/collisionChannels.ts'
export { HUMAN_BODY } from '${ENGINE}/packages/sdk-core/src/collision/characterSettings.ts'
export { HEAD_DEFAULTS } from '${ENGINE}/packages/sdk-browser/src/camera/controls/look.ts'
export { ARM_DEFAULTS } from '${ENGINE}/packages/sdk-browser/src/camera/controls/characterArm.ts'
export { STREAMING_SOURCE_RULES, STREAMING_SHAPE_RULES } from '${ENGINE}/packages/sdk-core/src/contracts/streamingSourceOptions.ts'
export { VEHICLE_SPECS } from '${ENGINE}/packages/sdk-core/src/physics/vehicle/vehicleSpec.ts'
export { VEHICLE_UNREAD_OPTIONS } from '${ENGINE}/packages/sdk-core/src/physics/vehicle/vehicleUnread.ts'
export { VEHICLE_LIST_LIMITS } from '${ENGINE}/packages/sdk-core/src/physics/vehicle/vehicleListLimits.ts'
export { ENGINE_MODULES } from '${ENGINE}/packages/sdk-core/src/modules/table.ts'
export { MODULE_SETTING_FAMILIES } from '${ENGINE}/packages/sdk-core/src/modules/settingFamilies.ts'
export { LOAD_PRIORITY } from '${ENGINE}/packages/sdk-core/src/contracts/loadPriority.ts'
`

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
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

const HIDDEN_WORLD = new Set(['manifestUrl', 'scope', 'interactive'])

/** A declaration read with its fields of no plain kind, as their docs alone. */
const MEANINGS = { meanings: true }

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

/** What `declaredFields` reads of a declaration beyond its writable, plainly typed fields. */
type Reading = {
  /** The others too, as their docs alone. */
  meanings?: boolean
  /** Each one's `@defaultValue`. */
  defaults?: boolean
  /** Its readonly fields as written ones: an item of a list, which is written whole. */
  whole?: boolean
  /** A list of numbers, a fixed-size one (a vector) and a list of those (a curve) as lists. */
  lists?: boolean
}

/** The writable, plainly typed fields of a declared class or interface, with their docs, and what
 *  `reading` asks for besides. */
function declaredFields(
  types: Declarations,
  file: string,
  name: string,
  { meanings = false, defaults = false, whole = false, lists = false }: Reading = {},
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
            (m.kind === ts.SyntaxKind.ReadonlyKeyword && !whole) ||
            m.kind === ts.SyntaxKind.PrivateKeyword ||
            m.kind === ts.SyntaxKind.ProtectedKeyword,
        )
        const fieldType = checker.getTypeOfSymbolAtLocation(symbol, declaration)
        const description = ts
          .displayPartsToString(symbol.getDocumentationComment(checker))
          .replace(/\s+/g, ' ')
          .trim()
        const declaredDefault = defaultOf(symbol, checker)
        const said = {
          description,
          ...unitOf(symbol, checker),
          ...(defaults ? declaredDefault : {}),
          ...noneOf(declaration, declaredDefault),
        }
        const schema = schemaOf(checker, fieldType, readonly, lists)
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

/**
 * `none` where a field's `null` is a value of its own, the engine's « none » apart from its default:
 * its declaration names `null` among its types and its `@defaultValue` is another value — an open
 * differential's `limitedSlip: number | null`, 1.4 by default. A field whose default is `null`
 * itself (a spring rate worked out from its frequency) has none: its null is its default. Read off
 * the declaration's words, the program reading without strict null checks, which erase it.
 */
function noneOf(declaration: ts.Declaration, stated: { default?: Json }): { none?: true } {
  const type =
    ts.isPropertySignature(declaration) || ts.isPropertyDeclaration(declaration)
      ? declaration.type
      : undefined
  const nullable =
    type !== undefined &&
    ts.isUnionTypeNode(type) &&
    type.types.some(
      part => ts.isLiteralTypeNode(part) && part.literal.kind === ts.SyntaxKind.NullKeyword,
    )
  return nullable && stated.default !== undefined && stated.default !== null ? { none: true } : {}
}

/** The unit `schema` is counted in, to lay over another schema of the same field. */
const unitIn = (schema: Schema | undefined): { unit?: string } =>
  typeof schema?.unit === 'string' ? { unit: schema.unit } : {}

/** `schema` with the registry's meaning of the field where it carries none of its own. */
const withRegistryDescription = (schema: Schema, registry: Schema | undefined): Schema =>
  schema.description || !registry?.description
    ? schema
    : { ...schema, description: registry.description }

/**
 * `declared`, each field the engine's own table (`OBJECT_DEFAULTS_SCHEMA.fields`) gives several
 * kinds (`anyOf`) taken whole from it: a declaration reads its getter's alone — an object's
 * `loadPriority` a number, where it takes a word of the scale too, whole, 0 to 255, or none.
 */
function withEngineKinds(
  declared: Record<string, Schema>,
  table: Record<string, Schema> = {},
): Record<string, Schema> {
  return Object.fromEntries(
    Object.entries(declared).map(([name, schema]): [string, Schema] => {
      const engine = table[name]
      if (!engine?.anyOf) return [name, schema]
      const { type: _getter, ...said } = schema
      const { description: _words, ...kinds } = engine
      return [name, withRegistryDescription({ ...said, ...kinds }, engine)]
    }),
  )
}

/** A field's kind, when it is one a form can draw; a colour is a readonly `Color` set in place;
 *  with `lists`, a list of numbers too (`listSchemaOf`). */
function schemaOf(
  checker: ts.TypeChecker,
  type: ts.Type,
  readonly: boolean,
  lists = false,
): Schema | null {
  const text = checker.typeToString(type)
  if (/^Color$/.test(text)) return { type: 'string', format: 'color' }
  if (readonly) return null
  const parts = type.isUnion()
    ? type.types.filter(t => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
    : [type]
  const [only] = parts
  if (lists && only && parts.length === 1) {
    const list = listSchemaOf(checker, only)
    if (list) return list
  }
  if (parts.every(t => t.flags & ts.TypeFlags.BooleanLike)) return { type: 'boolean' }
  // A few numbers named alone (a sound's `strokes: 2 | 4`): a form's choices, from the least.
  const counts = parts.filter(t => t.isNumberLiteral())
  if (counts.length > 1 && counts.length === parts.length)
    return { type: 'number', enum: counts.map(t => t.value).sort((a, b) => a - b) }
  if (parts.every(t => t.flags & ts.TypeFlags.NumberLike)) return { type: 'number' }
  // Names, and patterns a project names its own by (a collision channel's `custom${number}`):
  // the names are a form's choices.
  const names = parts.filter(t => t.isStringLiteral())
  const named = parts.every(t => t.isStringLiteral() || t.flags & ts.TypeFlags.TemplateLiteral)
  if (names.length > 1 && named) return { type: 'string', enum: names.map(t => t.value) }
  if (parts.every(t => t.flags & ts.TypeFlags.String)) return { type: 'string' }
  return null
}

const isNumber = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.NumberLike) !== 0

/**
 * A list of numbers as a form draws it: a fixed-size one (`readonly [number, number, number]`, a
 * vector) of its size, a list of numbers (`readonly number[]`, gears) of one at least, a list of
 * fixed-size ones (`readonly (readonly [number, number])[]`, a curve) of one point at least; none
 * for a list of anything else.
 */
function listSchemaOf(checker: ts.TypeChecker, type: ts.Type): Schema | null {
  const isList = checker.isTupleType(type) || checker.isArrayType(type)
  // A tuple or an array is a reference to its generic type, its elements its arguments.
  const elements = isList ? checker.getTypeArguments(type as ts.TypeReference) : []
  if (checker.isTupleType(type))
    return elements.length > 0 && elements.every(isNumber)
      ? {
          type: 'array',
          items: { type: 'number' },
          minItems: elements.length,
          maxItems: elements.length,
        }
      : null
  const [item] = elements
  if (!item) return null
  if (isNumber(item)) return { type: 'array', items: { type: 'number' }, minItems: 1 }
  const fixed = checker.isTupleType(item) ? listSchemaOf(checker, item) : null
  return fixed ? { type: 'array', items: fixed, minItems: 1 } : null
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

/** What a vehicle's fields are read from: the declarations, with what `vehicleSchema` takes. */
type VehicleDeclarations = {
  /** `VehicleSpec`'s fields, their meanings, their lists. */
  spec: Record<string, Schema>
  /** `VehicleOptions`' fields: the wheels' meaning. */
  options: Record<string, Schema>
  kinds: string[]
  /** The fields of each field that holds fields (`marks`, `VehicleMarksOptions`; `sound`,
   *  `VehicleSoundOptions`), by the field. */
  objects: Record<string, Record<string, Schema>>
  /** The fields of each item of a list of them (`differentials`, `VehicleDifferential`), by the
   *  list. */
  items: Record<string, Record<string, Schema>>
  /** The most items each list holds, by its name (`VEHICLE_LIST_LIMITS`): a vehicle's own and a
   *  wheel's own spec's (its grip curves). */
  limits: Record<string, number>
}

/**
 * A vehicle's fields, as `vehicle.<kind>(body, options)` and `vehicle.set` take them: each
 * declared field of `VehicleSpec`, its kind the declaration's — a list of gear ratios, a torque
 * curve of `[rpm, torque]` pairs, a vector —, refused where it types none this reads; a field
 * that holds fields (marks, sound) with its own, and a list of items (its differentials, its
 * anti-roll bars, each wheel's own spec) with each item's, drawn item by item (`itemized`); each
 * list bounded by the most items the engine takes (`VEHICLE_LIST_LIMITS`). No
 * default at the top: each kind starts as its own machine (`vehicleKinds`); a field of a field or
 * of an item, which no machine sets, has its declaration's. Its kind and its wheels, which the
 * engine takes as the family's member and as meshes, are named: a kind, and the names of the
 * body's children.
 */
export function vehicleSchema(
  specs: VehicleKinds,
  declared: VehicleDeclarations,
): Record<string, Schema> {
  const { spec: docs, options, kinds, objects, items, limits } = declared
  const car = specs.car ?? {}
  const limited = (fields: Record<string, Schema>): Record<string, Schema> =>
    Object.fromEntries(
      Object.entries(fields).map(([field, schema]) => {
        const most = limits[field]
        return [field, most === undefined ? schema : { ...schema, maxItems: most }]
      }),
    )
  const kindOf = (field: string): Schema => {
    const { default: _none, ...said } = docs[field] ?? {}
    const fields = objects[field]
    if (fields) return { ...said, type: 'object', properties: fields }
    const item = items[field]
    if (item)
      return {
        ...said,
        type: 'array',
        items: { type: 'object', properties: limited(item) },
        itemized: true,
      }
    if (said.type) return said
    // A kind this reads nothing of: guessed, a field of fields would be drawn as a list of numbers.
    throw new Error(
      `A vehicle's ${field} is of no kind the schema reads (VehicleSpec): a field holding fields is declared under \`objects\` with its declaration (as \`sound\`, VehicleSoundOptions), a list of items under \`items\` (as \`differentials\`), any other kind in \`schemaOf\``,
    )
  }
  // The car's fields, then those it leaves out, options no machine sets (its marks, its sound).
  const names = [...new Set([...Object.keys(car), ...Object.keys(docs)])]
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
    ...limited(Object.fromEntries(names.map(field => [field, kindOf(field)]))),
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

/**
 * The resolution modes (`RESOLUTION_MODES`), in the table's order, and each one's share of the
 * display per axis, by the mode: a mode is nothing but its share, so a scale on it is that mode.
 * Refused when the table lists no mode, or a share no render scale is (above 0, at most 1).
 */
export function resolutionSchema(modes: Record<string, unknown>): {
  resolutionModes: string[]
  resolutionShares: Record<string, number>
} {
  const shares = Object.entries(modes)
  if (shares.length === 0) throw new Error('RESOLUTION_MODES lists no mode')
  for (const [mode, share] of shares)
    if (typeof share !== 'number' || !(share > 0 && share <= 1))
      throw new Error(`RESOLUTION_MODES gives ${mode} the share ${String(share)}: none in (0, 1]`)
  return {
    resolutionModes: shares.map(([mode]) => mode),
    // Every share checked a number just above.
    resolutionShares: Object.fromEntries(shares) as Record<string, number>,
  }
}

type ModuleDescriptor = {
  name: string
  summary: string
  requires: readonly string[]
  parts: readonly string[]
  enabledByDefault: boolean
}

/**
 * Every module of the engine's table, in its order, as an editor's module manager lists it: the
 * fields a list, a switch and its dependencies read, the module's own data fields left out. The
 * summary stays in `schema.json`: the list shows it before any sentence is fetched.
 */
const modulesOf = (modules: readonly ModuleDescriptor[]) =>
  modules.map(({ name, summary, requires, parts, enabledByDefault }) => ({
    name,
    summary,
    requires: [...requires],
    parts: [...parts],
    enabledByDefault,
  }))

/** An English sentence of the engine's, which `schema.json` leaves to `DESCRIPTIONS`. */
const isText = (key: string, value: unknown): boolean =>
  key === 'description' && typeof value === 'string'

/**
 * `value` with the number each word of the load priority's scale stands for (`LOAD_PRIORITY`,
 * `marks`) where it is a field of a number or one of those words: a form shows a word held as its
 * number, where it would read it unset. Any other value as it is.
 */
function withScaleMarks(value: unknown, marks: Record<string, number>): unknown {
  if (!isPlainRecord(value) || !Array.isArray(value.anyOf)) return value
  const words = new Set(Object.keys(marks))
  const scale = value.anyOf.some(
    one => isPlainRecord(one) && Array.isArray(one.enum) && sameMembers(new Set(one.enum), words),
  )
  return scale ? { ...value, marks } : value
}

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
  // in the engine's own schema of them (`WORLD_SETTINGS_SCHEMA`), which also words a field the
  // option leaves undescribed.
  const settings: Record<string, { property: Schema }> = tables.WORLD_SETTINGS_SCHEMA
  // The module through which alone a family acts, by the family, as the engine's table holds it:
  // hidden and refused with it.
  const familyModules: Record<string, string | undefined> = tables.MODULE_SETTING_FAMILIES
  const explorer: Record<string, Schema> = Object.fromEntries(
    Object.entries<Schema>(tables.EXPLORER_OPTIONS_SCHEMA.properties).map(
      ([field, schema]): [string, Schema] => {
        const registry = settings[field]?.property
        return [field, withRegistryDescription({ ...schema, ...unitIn(registry) }, registry)]
      },
    ),
  )
  const families: Record<string, Family> = tables.SETTING_FAMILIES
  const inFamilies = new Set<string>()
  const familyList = Object.entries(families).map(([name, family]) => {
    const fields: Record<string, Schema> = {}
    for (const field of Object.keys(family.rules)) {
      inFamilies.add(field)
      fields[field] =
        explorer[field] ?? withRegistryDescription({ description: '' }, settings[field]?.property)
    }
    const module = familyModules[name]
    return {
      name,
      member: tables.memberOf(name),
      group: family.group,
      ...(module !== undefined && { module }),
      fields,
    }
  })
  const world = Object.fromEntries(
    Object.entries(explorer).filter(
      ([field]) => !inFamilies.has(field) && !HIDDEN_WORLD.has(field),
    ),
  )
  const FILES = {
    material: 'sdk-core/src/world/material/material.d.ts',
    light: 'sdk-core/src/world/light/light.d.ts',
    mesh: 'sdk-core/src/world/object/mesh.d.ts',
    body: 'sdk-core/src/physics/options.d.ts',
    physicsWorld: 'sdk-browser/src/physics/worldPhysicsOptions.d.ts',
    character: 'sdk-core/src/collision/characterSettings.d.ts',
    head: 'sdk-browser/src/camera/controls/look.d.ts',
    arm: 'sdk-browser/src/camera/controls/characterArm.d.ts',
    vehicleSpec: 'sdk-core/src/physics/vehicle/vehicleSpec.d.ts',
    vehicleParts: 'sdk-core/src/physics/vehicle/vehicleSpecParts.d.ts',
    vehicleWheel: 'sdk-core/src/physics/vehicle/vehicleWheelSpec.d.ts',
    vehicleMarks: 'sdk-core/src/modules/marks/ring/vehicleMarks.d.ts',
    vehicleSound: 'sdk-core/src/modules/vehicleSounds/options/vehicleSoundOptions.d.ts',
    vehicle: 'sdk-core/src/physics/vehicle/vehicle.d.ts',
    collision: 'sdk-core/src/physics/collisionChannels.d.ts',
    streamingSource: 'sdk-core/src/contracts/streamingSourceOptions.d.ts',
  }
  const path = (file: string) => resolve(ENGINE_TYPES, file)
  const types = declarations(Object.values(FILES).map(path))
  const fields = (file: string, name: string) => declaredFields(types, path(file), name)
  // A vehicle's fields with their lists (`listSchemaOf`), and a list's item written whole with its
  // declared defaults, what a new item starts from.
  const vehicleFields = (file: string, name: string) =>
    declaredFields(types, path(file), name, { ...MEANINGS, lists: true })
  const itemFields = (file: string, name: string) =>
    declaredFields(types, path(file), name, { whole: true, defaults: true })
  const schema = {
    generatedFrom: 'trillion3d',
    families: familyList,
    world,
    quality: {
      presets: ['auto', ...tables.QUALITY_PRESETS],
      groups: tables.QUALITY_GROUPS,
      levels: ['preset', ...tables.QUALITY_PRESETS],
      ...resolutionSchema(tables.RESOLUTION_MODES),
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
    // What a fresh object of each type and kind holds, from the engine's own factories; beside
    // them, the film camera's lens fields and focus method (`camera.cine`), its own table's
    // defaults, bounds and units, which no factory of the core makes; and the bloom's convolution,
    // an object of settings the pass's own table leaves out.
    objectDefaults: {
      ...tables.OBJECT_DEFAULTS_SCHEMA,
      fields: {
        ...tables.OBJECT_DEFAULTS_SCHEMA.fields,
        Bloom: {
          ...tables.OBJECT_DEFAULTS_SCHEMA.fields.Bloom,
          convolution: tables.BLOOM_SCHEMA.convolution,
        },
        FilmCamera: tables.FILM_CAMERA_SCHEMA,
      },
    },
    ragdoll: tables.RAGDOLL_SCHEMA,
    // A camera's own post-process (`Camera.postProcessSettings`): each field, its family, its blend.
    cameraPostProcess: tables.CAMERA_POST_PROCESS_SCHEMA,
    // The sky module's parts as the engine publishes them, each field's kind, bounds, the level's
    // defaults, colours, unit and sentence; the backdrop is the level's picture (`levelSky.ts`),
    // no form's.
    sky: fieldsWhere<Record<string, Schema>>(tables.SKY_SCHEMA, part => part !== 'backdrop'),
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
      light: withEngineKinds(
        fields(FILES.light, 'Light'),
        tables.OBJECT_DEFAULTS_SCHEMA.fields.Light,
      ),
      object: withEngineKinds(
        fields(FILES.mesh, 'Mesh'),
        tables.OBJECT_DEFAULTS_SCHEMA.fields.Mesh,
      ),
      body: {
        ...fields(FILES.body, 'PhysicsBodyOptions'),
        // What the declarations read above leave out, the engine's own schema of each: a body's
        // damping, its centre of mass and its inertia (its collision and shape have their rows).
        damping: tables.STRUCTURED_FIELDS_SCHEMA.body.damping,
        centerOfMassOffset: tables.STRUCTURED_FIELDS_SCHEMA.body.centerOfMassOffset,
        inertiaScale: tables.STRUCTURED_FIELDS_SCHEMA.body.inertiaScale,
      },
      physicsWorld: physicsWorldSchema(
        declaredFields(types, path(FILES.physicsWorld), 'WorldPhysicsOptions', {
          meanings: true,
          defaults: true,
        }),
        tables.OBJECT_DEFAULTS_SCHEMA.fields.WorldPhysicsOptions.budget,
      ),
      character: {
        ...defaultsSchema(tables.HUMAN_BODY, fields(FILES.character, 'CharacterSettings')),
        ...defaultsSchema(tables.HEAD_DEFAULTS, fields(FILES.head, 'HeadSettings')),
        ...defaultsSchema(tables.ARM_DEFAULTS, fields(FILES.arm, 'CharacterArmSettings')),
      },
      vehicle: vehicleSchema(tables.VEHICLE_SPECS, {
        spec: vehicleFields(FILES.vehicleSpec, 'VehicleSpec'),
        options: declaredFields(types, path(FILES.vehicle), 'VehicleOptions', MEANINGS),
        kinds: literalsOf(types, path(FILES.vehicle), 'VehicleKind'),
        objects: {
          marks: declaredFields(types, path(FILES.vehicleMarks), 'VehicleMarksOptions', {
            defaults: true,
          }),
          sound: declaredFields(types, path(FILES.vehicleSound), 'VehicleSoundOptions', {
            defaults: true,
          }),
        },
        items: {
          differentials: itemFields(FILES.vehicleParts, 'VehicleDifferential'),
          antiRollBars: itemFields(FILES.vehicleParts, 'VehicleAntiRollBar'),
          wheelSpecs: vehicleFields(FILES.vehicleWheel, 'VehicleWheelsSpec'),
        },
        limits: tables.VEHICLE_LIST_LIMITS,
      }),
      streamingSource: streamingSourceSchema(
        tables.ruleSchema,
        tables.STREAMING_SOURCE_RULES,
        tables.STREAMING_SHAPE_RULES,
        declaredFields(types, path(FILES.streamingSource), 'StreamingSourceOptions', MEANINGS),
        declaredFields(types, path(FILES.streamingSource), 'StreamingSourceShape', MEANINGS),
      ),
    },
    vehicleKinds: vehicleKinds(tables.VEHICLE_SPECS, tables.VEHICLE_UNREAD_OPTIONS),
    modules: modulesOf(tables.ENGINE_MODULES),
  }
  await mkdir(resolve(OUT, '..'), { recursive: true })
  const words = JSON.stringify(descriptionsIn(schema))
  const version = createHash('sha256').update(words).digest('hex').slice(0, 12)
  const named = { ...schema, descriptions: `${DESCRIPTIONS}?v=${version}` }
  await writeFile(
    OUT,
    JSON.stringify(named, (key, value: unknown) =>
      isText(key, value) ? undefined : withScaleMarks(value, tables.LOAD_PRIORITY),
    ),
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
    `engine schema: ${familyList.length} families, ${count} settings, ${Object.keys(world).length} world options, ${schema.modules.length} modules, objects: ${objects} → ${OUT}`,
  )
}

if (import.meta.main) await main()
