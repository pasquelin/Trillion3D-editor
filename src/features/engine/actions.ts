import { z } from 'zod'
import {
  defineAction,
  editContext,
  RefusalForPerson,
  refusalOfModules,
  type ActionDef,
} from '@/core/actions/registry'
import {
  checkValue,
  EngineObjectClass,
  familyOf,
  loadEngineDescriptions,
  loadEngineSchema,
  settingField,
  type EngineSchema,
  type FieldSchema,
} from '@/engine/engineSchema'
import { mergedSettings, qualityState } from '@/engine/engineSettings'
import { loadEngine, type Engine } from '@/engine/loadEngine'
import {
  levelViewUnavailable,
  requireLevelView,
  requireViewport,
  viewportUnavailable,
} from '@/engine/viewportRegistry'
import { CLASS_OF, TARGET_MODULES } from '@/features/details/engineCategories'
import { settingFacts } from '@/features/settings/gates/settingFacts'
import { Scope as SettingScope } from '@/features/settings/scope'
import { actorsById } from '@/model/hierarchy'
import { patchActors, updateSettings, withEngineNones } from '@/model/edits'
import {
  engineFieldsRefused,
  meshBodyShapes,
  PARTS_SHAPE,
  patchedEngineFields,
  WHOLE_BODY_SHAPES,
  type EngineTarget,
} from '@/model/engineFields'
import { JsonValue, type Actor, type EngineSettings, type Level } from '@/model/level'
import { machineOf } from '@/model/machine'
import { updateProject } from '@/project/projects'
import { refusedEdit } from '@/runtime/build'
import { useEditorStore } from '@/stores/editor'
import {
  editLevel,
  editLevelDocument,
  levelDocumentState,
  noLevel,
  useLevelStore,
} from '@/stores/level'
import { noProject, useProjectStore } from '@/stores/project'
import { fieldsWhere, withoutNulls } from '@shared/collections'
import { isPlainRecord, messageOf } from '@shared/guards'
import { engineFields } from '@shared/legacyNames'
import { nextQuality, qualityProblems, ResolutionChange } from './quality'

/**
 * The whole engine, by its own names: every run-time setting (1800+ fields in 50+ families),
 * the quality, the physics world, the diagnostic views, and any engine field of an actor.
 */

const Scope = SettingScope.describe(
  "project = Project Settings (every scene); level = this scene only, over the project — refused while the tab in front is a Level Sequence's showing a stage of its own, which shows no scene",
)
// The engine's own names: one it gave up is read under the one it took (`engineFields`).
const Values = engineFields(z.record(z.string(), JsonValue))

const brief = (schema: FieldSchema): Record<string, unknown> => ({
  type: schema.enum ? 'enum' : (schema.format ?? schema.type ?? 'any'),
  ...(schema.enum ? { values: schema.enum } : {}),
  ...(schema.default !== undefined ? { default: schema.default } : {}),
  ...(schema.minimum !== undefined ? { min: schema.minimum } : {}),
  ...(schema.maximum !== undefined ? { max: schema.maximum } : {}),
  // The unit the engine counts it in, values written in it: an angle in radians.
  ...(schema.unit ? { unit: schema.unit } : {}),
  // A null of its own, the engine's « none » apart from the default (`FieldSchema.none`).
  ...(schema.none ? { none: true } : {}),
  // What a list holds, at most how many, and the fields of what is held: a source's shapes, each
  // its own settings.
  ...(schema.items ? { items: brief(schema.items) } : {}),
  ...(schema.maxItems !== undefined ? { maxItems: schema.maxItems } : {}),
  ...(schema.properties ? { fields: briefs(schema.properties) } : {}),
  description: schema.description ?? '',
})

const briefs = (fields: Record<string, FieldSchema>) =>
  Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, brief(field)]))

async function checked(values: Record<string, JsonValue>): Promise<Record<string, JsonValue>> {
  const schema = await loadEngineSchema()
  const problems: string[] = []
  for (const [field, value] of Object.entries(values)) {
    const field_ = settingField(schema, field)
    if (!field_) problems.push(`${field}: no such engine setting (search with engine.schema)`)
    else {
      const problem = checkValue(field_, value)
      if (problem) problems.push(`${field} ${problem}`)
    }
  }
  if (problems.length) throw new Error(problems.join('\n'))
  return values
}

/**
 * Refused when `scope` cannot be written now: the level's own is written from the tab in front,
 * never in a scene a sequence's stage hides (`noLevel`).
 */
function refuseScope(scope: 'project' | 'level'): void {
  const refused = scope === 'level' ? noLevel() : null
  if (refused) throw new Error(refused)
}

/** Writes engine settings at a scope: null removes a field (back to the engine's default). */
async function writeSettings(
  scope: 'project' | 'level',
  change: (current: EngineSettings) => EngineSettings,
) {
  refuseScope(scope)
  return writeSettingsOf(scope, useLevelStore.getState().document, change)
}

/**
 * `writeSettings` with the level's own written in the document `key` — let through
 * (`refuseScope`) before work that cannot be undone —, edited or parked behind another's tab since;
 * refused once its tab closed, which no write reaches.
 */
async function writeSettingsOf(
  scope: 'project' | 'level',
  key: string,
  change: (current: EngineSettings) => EngineSettings,
) {
  if (scope === 'project') {
    const project = useProjectStore.getState().project
    if (!project) throw new Error('No project is open')
    return (await updateProject({ engine: clean(change(project.engine ?? {})) })).engine
  }
  const edit = (level: Level) =>
    updateSettings(level, { engine: clean(change(level.settings.engine ?? {})) })
  editLevelDocument(key, `engine:${Date.now()}`, edit, false)
  return levelDocumentState(key)?.level?.settings.engine
}

function clean(settings: EngineSettings): EngineSettings {
  const values = withoutNulls(settings.values ?? {})
  const physics = withoutNulls(settings.physics ?? {})
  return { ...settings, values, physics }
}

const viewportFree = () => viewportUnavailable(useLevelStore.getState().level !== null)

/**
 * The own view of the level document edited — the scene's, or a model's or an avatar's opened as a
 * scene —, whose world its sky and settings are written on, whichever view is in front: a
 * sequence's tab shows the scene's world, or a stage of its own, which is never this one.
 */
const levelView = () => requireLevelView(useLevelStore.getState().document)

/** Whose world `levelView` reaches, as the actions that read or measure it tell an agent. */
const EDITED_WORLD =
  "the scene's, or that of a model or an avatar opened as a scene while its tab is the one edited"

/** Why `levelView` cannot be reached: a sequence's stage in front, no scene open, stands for none. */
const levelViewFree = () => {
  const { document, level } = useLevelStore.getState()
  return levelViewUnavailable(document, level !== null)
}

/** The engine options that are structures rather than fields, which the schema cannot list:
 *  a body's collision, shape and damping pair; an object's or a light's light groups. */
const STRUCTURES: Record<EngineTarget, ReadonlySet<string>> = {
  object: new Set(['lightGroups']),
  material: new Set(),
  light: new Set(['lightGroups']),
  physics: new Set(['collision', 'shape', 'damping']),
  vehicle: new Set(),
}

/**
 * A vehicle's fields as one actor takes them: only on a vehicle, never its kind (`level.setMachine`
 * makes it one), and only what its kind reads — the engine refuses the rest on it.
 */
function checkVehicle(schema: EngineSchema, actor: Actor, written: Record<string, unknown>) {
  const kind = machineOf(actor)
  const known = schema.vehicleKinds[kind]
  if (!known) throw new Error(`${actor.name} is no vehicle: level.setMachine makes it one first`)
  if ('kind' in written) throw new Error(`A vehicle's kind is its machine: level.setMachine`)
  const refused = Object.keys(written).filter(field => field in known.ignored)
  if (refused.length)
    throw new Error(
      `A ${kind} reads no ${refused.map(field => `${field} (${known.ignored[field]})`).join(', ')}`,
    )
}

/**
 * Refuses a collision or a damping the engine would refuse when the game starts. The collision goes
 * through the engine's own `resolveCollision`: its profiles, channels and responses are the
 * engine's words, not a copy of them. The shape is `engineFieldsRefused`'s, the rule
 * `level.updateActor` follows too.
 */
function checkBody(engine: Engine, { collision, damping }: Record<string, JsonValue>) {
  if (damping !== undefined && damping !== null) {
    const pair = isPlainRecord(damping) ? Object.entries(damping) : null
    if (
      !pair ||
      !pair.every(
        ([axis, value]) =>
          (axis === 'linear' || axis === 'angular') && typeof value === 'number' && value >= 0,
      )
    )
      throw new Error('damping is { linear?: number ≥ 0, angular?: number ≥ 0 }, per second')
  }
  // A structure the engine reads whole: anything else would be stored, and refused at play.
  if (collision !== undefined && collision !== null && !isPlainRecord(collision))
    throw new Error('collision is an object (engine.schema collision=true lists its words)')
  if (isPlainRecord(collision)) {
    try {
      // The engine reads it and refuses any word it does not know: that is the check.
      engine.resolveCollision(collision as Parameters<Engine['resolveCollision']>[0], 'solid')
    } catch (error) {
      throw new Error(
        `collision: ${messageOf(error)} (engine.schema collision=true lists the words)`,
      )
    }
  }
}

export const ENGINE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'engine.schema',
    title: 'actions.engine.schema',
    description: `Describes the engine settings. No input: the families (rendering features such as shadows, bloom, volumetricFog, cut, streaming…) with their field counts, the quality presets/groups, and the object kinds. family: every field of that family with type, default, range, unit (the engine's, which values are written in: radians for an angle, metres…) and meaning. search: fields whose name or meaning holds the words. objects: ${EngineObjectClass.options.join(' | ')} lists the engine fields of that class. compiler: the model compiler options (HLOD…). diagnostics: every debug view. collision: the collision channels, profiles (presets), responses and shapes. ragdoll: a ragdoll's controls (mode, strength, hold), a part's controls, a recovery, the budget, and its asset's part and joint fields. filmCamera: the lens and focus fields of the engine's film camera, which a camera actor's cine names (level.updateActor).`,
    input: z.object({
      family: z.string().optional(),
      search: z.string().optional(),
      objects: EngineObjectClass.optional(),
      compiler: z.boolean().optional(),
      diagnostics: z.boolean().optional(),
      collision: z.boolean().optional(),
      ragdoll: z.boolean().optional(),
      filmCamera: z.boolean().optional(),
    }),
    risk: 'read',
    run: async ({
      family,
      search,
      objects,
      compiler,
      diagnostics,
      collision,
      ragdoll,
      filmCamera,
    }) => {
      // The fields' meanings, which the start leaves out: what an agent searches and reads.
      const schema = await loadEngineDescriptions()
      if (family) {
        const found = schema.families.find(f => f.name === family)
        if (!found)
          throw new Error(
            `No family ${family}. Families: ${schema.families.map(f => f.name).join(', ')}`,
          )
        return {
          family: found.name,
          qualityGroup: found.group,
          fields: briefs(found.fields),
        }
      }
      if (search) {
        const words = search.toLowerCase().split(/\s+/).filter(Boolean)
        const hits: Record<string, unknown> = {}
        for (const f of schema.families)
          for (const [name, field] of Object.entries(f.fields)) {
            const text = `${name} ${field.description ?? ''}`.toLowerCase()
            if (words.every(w => text.includes(w))) hits[name] = { family: f.name, ...brief(field) }
          }
        for (const [name, field] of Object.entries(schema.world))
          if (words.every(w => `${name} ${field.description ?? ''}`.toLowerCase().includes(w)))
            hits[name] = { family: 'world', ...brief(field) }
        return Object.fromEntries(Object.entries(hits).slice(0, 80))
      }
      if (objects) return briefs(schema.objects[objects])
      if (compiler) return schema.compiler
      if (diagnostics) return schema.diagnostics
      // The shapes a body of the level takes: the height field is the terrain's alone.
      if (collision) return { ...schema.collision, shapes: meshBodyShapes(schema.collision.shapes) }
      if (ragdoll) return schema.ragdoll
      if (filmCamera) return briefs(schema.objectDefaults?.fields?.FilmCamera ?? {})
      return {
        families: schema.families.map(f => ({
          name: f.name,
          qualityGroup: f.group,
          ...(f.module && { module: f.module }),
          fields: Object.keys(f.fields).length,
        })),
        world: Object.keys(schema.world),
        quality: schema.quality,
        objects: Object.fromEntries(
          Object.entries(schema.objects).map(([k, v]) => [k, Object.keys(v).length]),
        ),
      }
    },
  }),
  defineAction({
    name: 'engine.getSettings',
    title: 'actions.engine.getSettings',
    description:
      "Returns the engine settings set at the project, at the open scene, and the two merged (what the open scene's world and the game use; a Level Sequence's stage, a world of its own, draws with the project's alone). Fields left out run at the engine default or the quality preset.",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: () => {
      const project = useProjectStore.getState().project
      const level = useLevelStore.getState().level
      return {
        project: project?.engine ?? {},
        level: level?.settings.engine ?? {},
        merged: mergedSettings(project, level),
      }
    },
  }),
  defineAction({
    name: 'engine.setSettings',
    title: 'actions.engine.setSettings',
    description:
      'Sets engine settings by field name, e.g. { "values": { "bloomQuality": "high", "volumetricFog": true } }. Each field is checked against the engine schema; null puts a field back to its default. Applies live to the worlds drawn (project settings to every one, the stage of a Level Sequence included; level settings to the world of that scene) and to the game. A field a quality group on a named level writes is kept but has no effect: the answer lists it in noEffect (engine.setQuality puts the group back on "preset"). A field of a family that acts through one module alone (engine.schema families: module, the sky\'s quality) is refused while the project switches that module off.',
    input: z.object({ scope: Scope.default('project'), values: Values }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ scope, values }) => {
      const valid = await checked(values)
      // A field of a family that acts through one module alone, as the engine's schema names it,
      // read here where the schema is known: refused while the project switches it off.
      const schema = await loadEngineSchema()
      const off = refusalOfModules(Object.keys(valid).map(field => familyOf(schema, field)?.module))
      if (off) throw new RefusalForPerson(off.error, off.toPerson)
      const saved = await writeSettings(scope, current => ({
        ...current,
        values: { ...current.values, ...valid },
      }))
      // A group standing on a named level writes these over the value at each apply: kept, but
      // with no effect until that group goes back to « preset » (engine.setQuality).
      const facts = settingFacts(schema, {
        project: useProjectStore.getState().project,
        level: useLevelStore.getState().level,
        staged: {},
        hardwareGroups: null,
        lines: {},
        editor: {},
      })
      const noEffect = Object.entries(valid)
        .filter(([field, value]) => value !== null && facts.levelWritten.has(field))
        .map(([field]) => field)
      return noEffect.length
        ? {
            ...saved,
            noEffect,
            note: 'Saved, but without effect for now: a quality group stands on a named level that writes these settings over the value at each apply. Put the group back on "preset" with engine.setQuality to make them count.',
          }
        : saved
    },
  }),
  defineAction({
    name: 'engine.setQuality',
    title: 'actions.engine.setQuality',
    description:
      "Sets the quality, as the Render Quality panel does: preset auto | smooth | balanced | fine | max | cinematic (auto measures the GPU once and keeps it); groups, each of the quality groups engine.schema lists (quality.groups: viewDistance, shadows, foliage…) → a level of the preset names or \"preset\" (follow the preset); resolution { mode, scale, standard, dynamic }, merged into the current one; { standard: true } for the engine's own (the display's default fraction: 100 % up to 720p, about 73 % at 1080p, 50 % at 4K); { dynamic: true } on the engine's own makes it the automatic one, the frame budget's choice up to that fraction (stored { mode: native, standard: true, dynamic: true }), where native dynamic reaches the display's full size. At project scope null is the engine's own too; at level scope null removes the level's own resolution and the project's applies again, a part changed starts from the resolution in force (the level's own, else the project's), and a result equal to the project's is not stored: the level follows the project. Read what the viewport draws with engine.quality.",
    input: z.object({
      scope: Scope.default('project'),
      preset: z.string().optional(),
      groups: z.record(z.string(), z.string()).optional(),
      resolution: ResolutionChange.nullable().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ scope, ...change }) => {
      const schema = await loadEngineSchema()
      const project = useProjectStore.getState().project?.engine?.quality
      const current =
        scope === 'project' ? project : useLevelStore.getState().level?.settings.engine?.quality
      // A level with no resolution of its own draws the project's: a part of it changed there
      // starts from that one, as the level's page shows it.
      const inherited = scope === 'level' ? project?.resolution : undefined
      const problems = qualityProblems(
        schema.quality,
        change,
        nextQuality(schema.quality.resolutionShares, current, change, inherited),
      )
      if (problems.length) throw new Error(problems.join('\n'))
      return writeSettings(scope, settings => ({
        ...settings,
        quality: nextQuality(schema.quality.resolutionShares, settings.quality, change, inherited),
      }))
    },
  }),
  defineAction({
    name: 'engine.quality',
    title: 'actions.engine.quality',
    description: `The quality the world of the level document edited draws now, as the engine resolves it — ${EDITED_WORLD} —, read whichever view is in front (a Level Sequence's stage is a world of its own, drawn with the project's settings alone, never read here): preset (custom once a group differs from it), each group's level, the resolution asked ({ mode, scale, dynamic }, or standard: the engine's own), renderScale and renderSize (the fraction of the display and the pixels its tab's last image was drawn at), display (its tab's canvas pixels), hardware (the GPU benchmark's indices and the scene they give each group; null before one). levels: true adds every group's levels with each engine setting they write, and each resolution mode's scale.`,
    input: z.object({ levels: z.boolean().optional() }),
    risk: 'read',
    unavailable: levelViewFree,
    run: async ({ levels }) => {
      const [{ world }, schema] = await Promise.all([levelView(), loadEngineSchema()])
      return qualityState(world, schema.quality.groups, levels === true)
    },
  }),
  defineAction({
    name: 'engine.benchmark',
    title: 'actions.engine.benchmark',
    description: `Measures this machine with the engine's hardware benchmark, the measure the preset auto rests on: a few seconds of GPU and CPU work on the world of the level document edited — ${EDITED_WORLD} —, whichever view is in front, while it holds still, kept for this GPU between visits. That world then draws each group at the level the result gives (never cinematic) and the preset auto is written at scope (level: that document's own settings); a document with a preset of its own keeps it. A world opened later takes the result kept; one already open with the preset auto — the scene's while a model is edited, another model's, a Level Sequence's stage — keeps the levels it had until it opens again. Returns the quality as engine.quality reads it, hardware included (gpuIndex, cpuIndex: higher is faster).`,
    input: z.object({
      scope: Scope.default('project'),
      workScale: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe('The work of a run, 10 by default: more is longer and steadier'),
    }),
    risk: 'edit',
    unavailable: () => noProject() ?? levelViewFree(),
    run: async ({ scope, workScale }) => {
      // Before the GPU works, and the scene's world takes levels its settings would not then say.
      refuseScope(scope)
      // Its world draws the result now: its document's settings say so, whichever tab came to the
      // front during the seconds it ran.
      const measured = useLevelStore.getState().document
      const [{ world }, schema] = await Promise.all([levelView(), loadEngineSchema()])
      await world.quality.benchmark(workScale ? { workScale } : undefined)
      await writeSettingsOf(scope, measured, settings => ({
        ...settings,
        quality: nextQuality(schema.quality.resolutionShares, settings.quality, { preset: 'auto' }),
      }))
      return qualityState(world, schema.quality.groups, false)
    },
  }),
  defineAction({
    name: 'engine.setPhysicsWorld',
    title: 'actions.engine.setPhysicsWorld',
    description:
      "Sets the physics world options a game plays with, for the project or the open level over it (fields of engine.schema objects=physicsWorld: simulationRange, step, restitutionThreshold, gpuDebris, read only as a game starts, and budget, a struct of named numbers; each checked against its bounds). null removes one. Gravity is not one of them: it is the level's World Settings (World Settings › Gravity, AI Desktop Studio's scene gravity), set with level.updateSettings { gravity } in m/s² downward; a gravity given here is refused, gravity: null takes away one stored before.",
    input: z.object({ scope: Scope.default('project'), values: Values }),
    risk: 'edit',
    unavailable: noProject,
    // Project Settings › Physics: the simulation's own options.
    module: 'physics',
    run: async ({ scope, values }) => {
      if (values.gravity !== undefined && values.gravity !== null)
        throw new Error(
          "gravity is the level's World Settings, not a physics world option: level.updateSettings { gravity } in m/s², downward (9.81 is Earth's)",
        )
      // Checked as the engine bounds them: a budget out of bounds would stop the game's world from
      // being made. A live member the schema does not list is the running physics' to judge.
      const fields = (await loadEngineSchema()).objects.physicsWorld
      const problems = Object.entries(values).flatMap(([field, value]) => {
        const known = Object.hasOwn(fields, field) ? fields[field] : undefined
        const problem = known && value !== null ? checkValue(known, value) : null
        return problem ? [`${field} ${problem}`] : []
      })
      if (problems.length) throw new Error(problems.join('\n'))
      return writeSettings(scope, current => ({
        ...current,
        physics: { ...current.physics, ...values },
      }))
    },
  }),
  defineAction({
    name: 'engine.setActorFields',
    title: 'actions.engine.setActorFields',
    description:
      "Sets engine fields of one actor (`id`) or of several at once (`ids`, one undo step) by name, Details' rows in their categories: target object (Mesh fields: mobility, castContactShadow, renderMarkedDepth, markedDepthStencilValue, holdout…; a compiled model's object takes grassUnder and mobility alone, written on the model), object and light also take lightGroups { channel0, channel1, channel2 }, a light lighting an object only where they share one; material (Material fields: blending, alphaTest, side, litFrom, translucencyPass, physics, density…; the kind, colour, maps, tiling and the physical fields transmission, ior, clearcoat, sheen are the actor's material, set with level.updateActor { material: {…} }), light (Light fields: intensityUnits, lightGroups { channel0, channel1, channel2 }, useTemperature, temperatureKelvin, radius, softRadius, tubeLength, width, height, shaftBloom…; the sun's shadowDistance and cascade fields are stored but change nothing on screen), physics (body options: gravityScale, friction, restitution, ccd, sensor, decorative, damping { linear, angular }, plus the collision { profile, channel, enabled, responses: { channel: ignore | sense | stop } } and shape { type: " +
      WHOLE_BODY_SHAPES.join(' | ') +
      ', sizes; or ' +
      PARTS_SHAPE +
      ", parts: [primitive, position?, quaternion?…] }), vehicle (on a body level.setMachine made a car, motorcycle or tracked vehicle: wheels, the names of its children that are its wheels, and every field of its machine in the engine's units and words, as engine.schema objects=vehicle lists them with their meanings, each field that holds fields or a list of items with theirs under it (fields, items.fields) — its engine, gearbox, tyres, suspension, steering, brakes, driving aids, a motorcycle's lean, a tracked vehicle's tracks and its chassis; each kind starts as its own machine and never takes what it does not read, engine.schema vehicleKinds; changed while the game plays, a vehicle takes it in place). See engine.schema objects=… and engine.schema collision=true; null resets a field, but where engine.schema marks a field none (a vehicle's limitedSlip, centreLimitedSlip, tractionLimit and antiLock, a differential's limitedSlip: no bound) a null set whole by values is that none, the engine's word, and patch's null resets it. Two modes: values sets each field whole, patch edits only the keys it names inside each actor's own value.",
    input: z.object({
      id: z.string().optional(),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several actors at once, one undo step (Details multi-selection); wins over id'),
      target: z.enum(['object', 'material', 'light', 'physics', 'vehicle']),
      values: Values.optional().describe(
        'Set: each field written whole on every actor named, what it held before replaced (a preset, a paste); null is a field’s none where engine.schema marks it none, else its reset',
      ),
      patch: Values.optional().describe(
        "Edit: the keys named laid into each actor's own value of each field, the keys not named kept per actor — collision { responses: { camera: 'stop' } } leaves every actor's profile and other channels; null takes a key away. A structure an actor does not hold yet starts from the engine's default (lightGroups), a damping half left out is the engine's own, a shape of another type starts from the body's own geometry. Give values or patch, not both",
      ),
    }),
    risk: 'edit',
    unavailable: noLevel,
    // A body's and a vehicle's fields are the physics' alone, as Details draws them.
    module: ({ target }) => [TARGET_MODULES[target]],
    run: async ({ id, ids, target, values, patch }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (chosen.length === 0 || (values === undefined) === (patch === undefined))
        throw new Error('Give id or ids, with values (set) or patch (edit)')
      // A Details scrub stays one step of its gesture across the schema's read.
      const within = editContext()
      const schema = await loadEngineSchema()
      // The values are tried by the engine, loaded before the level is read: nothing waits
      // between reading what each actor holds and writing the edit into it.
      const engine = await loadEngine()
      const fields = schema.objects[CLASS_OF[target]]
      // Read once the schema is in: an edit is laid into what each actor holds as it lands.
      const level = useLevelStore.getState().level
      if (!level) throw new Error('No scene is open')
      const held = actorsById(level)
      const writes = chosen.map((one): [Actor, z.infer<typeof Values>] => {
        const actor = held.get(one)
        if (!actor) throw new Error(`No actor with id ${one}`)
        const written = patch ? patchedEngineFields(actor, target, patch) : (values ?? {})
        // An actor of a kind that holds none of them is said first (`patchedActor` refuses it
        // too): the checks below would speak of a body or wheels it never has.
        const refused = engineFieldsRefused(actor, { [target]: written })
        if (refused) throw new Error(refused)
        return [actor, written]
      })
      // Set whole, every actor is handed the same value: checked once, not once per actor.
      for (const written of new Set(writes.map(([, written]) => written))) {
        const unknown = Object.keys(written).filter(
          field => !(field in fields) && !STRUCTURES[target].has(field),
        )
        if (unknown.length)
          throw new Error(
            `Not engine fields of ${target}: ${unknown.join(', ')} (see engine.schema objects=${CLASS_OF[target]})`,
          )
        const wrong = Object.entries(written).flatMap(([field, value]) => {
          const problem = fields[field] ? checkValue(fields[field], value) : null
          return problem ? [`${field} ${problem}`] : []
        })
        if (wrong.length) throw new Error(wrong.join('\n'))
        if (target === 'physics') checkBody(engine, written)
      }
      for (const [actor, written] of writes) {
        // The schema carries no bounds: what the engine refuses is found by trying it, on an
        // object of the actor's kind made afresh, and never stored (`refusedEdit`).
        const refused = refusedEdit(actor, target, written)
        if (refused.length) throw new Error(`${actor.name}: ${refused.join('; ')}`)
        if (target === 'vehicle') checkVehicle(schema, actor, written)
      }
      // Set whole, a field's « none » (`none`: an open differential) is the null the engine reads,
      // kept; any other null, and every null of an edit, takes the field back to its default.
      const nones = Object.entries(values ?? {}).flatMap(([field, value]) =>
        value === null && fields[field]?.none === true ? [field] : [],
      )
      within(() =>
        editLevel(`engineFields:${chosen.join(',')}:${target}`, current =>
          withEngineNones(
            patchActors(
              current,
              writes.map(([actor, written]) => [
                actor.id,
                { engine: { [target]: fieldsWhere(written, field => !nones.includes(field)) } },
              ]),
            ),
            new Set(chosen),
            target,
            nones,
          ),
        ),
      )
      const after = actorsById(useLevelStore.getState().level ?? level)
      if (chosen.length === 1) return after.get(chosen[0] ?? '')?.engine
      return Object.fromEntries(chosen.map(one => [one, after.get(one)?.engine]))
    },
  }),
  defineAction({
    name: 'engine.debug',
    title: 'actions.engine.debug',
    description:
      'Viewport debugging: stats (the engine\'s statistics panel), debug (frame profiling), view (any diagnostic view from engine.schema diagnostics=true, e.g. "clusters", "shadows", "lighting", "overdraw"; "beauty" is the normal image).',
    input: z.object({
      stats: z.boolean().optional(),
      debug: z.boolean().optional(),
      view: z.string().optional(),
    }),
    risk: 'read',
    // The statistics panel, and the profile only it reads: the stats module's own overlay.
    module: ({ stats, debug }) => [
      stats === undefined && debug === undefined ? undefined : 'stats',
    ],
    run: async ({ stats, debug, view }) => {
      const state = useEditorStore.getState()
      if (view) {
        const schema = await loadEngineSchema()
        if (!schema.diagnostics.some(d => d.mode === view))
          throw new Error(`No diagnostic view ${view}`)
      }
      useEditorStore.setState({
        engineStats: stats ?? state.engineStats,
        engineDebug: debug ?? state.engineDebug,
        diagnosticView: view ?? state.diagnosticView,
      })
      return {
        stats: useEditorStore.getState().engineStats,
        debug: useEditorStore.getState().engineDebug,
        view: useEditorStore.getState().diagnosticView,
      }
    },
  }),
  defineAction({
    name: 'engine.skyState',
    title: 'actions.engine.skyState',
    description: `The sky module as the engine resolved it on the world of the level document edited — ${EDITED_WORLD} —, read whichever view is in front (a Level Sequence's stage draws a new empty scene's sky of its own, never read here): whether it is on, who switched it, and every part (atmosphere, sun, skyLight, heightFog, clouds) with all its fields and values. Change it with level.updateSettings { sky: { sun: { intensity: 8 } } }, which writes that same document.`,
    input: z.object({}),
    risk: 'read',
    unavailable: levelViewFree,
    run: async () => (await levelView()).skyState(),
  }),
  defineAction({
    name: 'engine.metrics',
    title: 'actions.engine.metrics',
    description:
      "The last frame's metrics of the world drawn in the tab in front, as the engine reports them (time, pages, memory…): the open scene's world for its own tab and for a Level Sequence's tab that shows it — its frame lists the views drawn beside the world's own in views, that tab's among them —, a model's world for its tab, a Level Sequence's stage for a tab that shows one.",
    input: z.object({}),
    risk: 'read',
    unavailable: viewportFree,
    run: async () => (await requireViewport()).metrics(),
  }),
]
