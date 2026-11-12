import { z } from 'zod'
import { i18n } from '@/i18n/i18n'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { sameValues } from '@/helpers/objects'
import { isModelSource, MODEL_EXTENSIONS } from '@/model/project'
import { noProject, projectFs } from '@/stores/project'
import { basename, joinPath } from '@/vfs/types'
import {
  defaultLayerOf,
  gridNamesOf,
  hlodForm,
  keyText,
  layerName,
  layersOf,
  objectRulesOf,
  objectSettingsOf,
  othersMaySet,
  withGrids,
  withObjectSettings,
  writtenDistance,
  type Besides,
  type DrawDistancePatch,
  type HlodLayer,
  type ObjectKey,
  type Options,
} from './hlodModel'
import {
  checkGrid,
  checkGrids,
  checkLayers,
  checkModelLayer,
  ElementSettingsInput,
  GridsInput,
  LayersInput,
  withCheckedLayers,
  withGridRenamed,
  withLayerRenamed,
} from './hlodInput'
import { compileUnavailable, pageBlock } from './compileAvailability'
import { RUNNER, RUNNER_NOTE } from './compileRoute'
import { runningCompileOf } from './compileStore'
import { followInStatusLine } from './followJobs'
import { jobSummary } from './jobSummary'
import { ruleGrids, withGridsLeft, withPresetGrid } from './loadingDistances'
import type { ModelSettings } from './modelSettings'
import { OptionsInput, projectDefaults } from './options'
import type { ModelObject } from './sourceObjects'

/**
 * Each model's own compile settings, as agents reach them: its HLOD layers, its streaming grids and
 * the HLOD and streaming settings of the objects (source nodes) of one model, and the rebuild of
 * its HLODs (`compile.rebuild`). Everything is written into the model's `.compile.json`; the
 * source file is never touched.
 */

const MODEL = z
  .string()
  .describe(
    'The model: its folder (Models/Robot), a file inside it such as its manifest, or the source it is compiled from (Models/Robot.glb)',
  )

/**
 * The model an action names, with what reads and writes its settings and its objects: fetched with
 * the first of these actions, since `modelTarget` reaches the compiler's runner, which start-up
 * has no use for.
 */
async function modelOf(model: string) {
  const [settings, objects, target, jobs] = await Promise.all([
    import('./modelSettings'),
    import('./sourceObjects'),
    import('./modelTarget'),
    import('./jobs'),
  ])
  return {
    ref: await target.resolveModel(model),
    ...settings,
    ...objects,
    startCompile: jobs.startCompile,
  }
}

const names = (layers: readonly HlodLayer[]) => layers.map(layerName)

/** What a model's settings come to: what an agent reads before changing them. */
async function described(folder: string, settings: ModelSettings, source: string | null) {
  const { COMPILE_FILE, effectiveOptions } = await import('./modelSettings')
  const effective = effectiveOptions(settings)
  return {
    model: folder,
    source,
    file: joinPath(folder, COMPILE_FILE),
    options: settings.options,
    overridden: Object.keys(settings.options),
    defaults: projectDefaults(),
    effective,
    hlod: {
      form: hlodForm(effective),
      layers: layersOf(effective).map(layer => ({
        name: layer.name,
        builder: layer.builder,
        parent: layer.parent ?? null,
      })),
      default: defaultLayerOf(effective),
    },
    // The default grid, unwritten, by the name an object or a rename gives it.
    grids: gridNamesOf(effective),
  }
}

/**
 * The objects `key` names in the model's listing, refused when it holds none, and the whole
 * listing, whose nodes' extras name grids too; null when no listing can be read here.
 */
async function checkObject(
  source: string | null,
  key: ObjectKey,
  options: Options,
): Promise<{ found: ModelObject[]; all: ModelObject[] } | null> {
  if (!source || (await pageBlock())) return null
  const { readModelObjects } = await import('./sourceObjects')
  const all = await readModelObjects(source, options)
  const found = all.filter(one =>
    'index' in key ? one.index === key.index : one.name === key.node,
  )
  if (!found.length)
    throw new Error(`${source} holds no ${keyText(key)} (compile.listObjects lists its objects)`)
  return { found, all }
}

/**
 * What the objects `key` names take besides its rule, whose distance ends named build on: refused
 * when the write would give them different distances, as a name reaches every node holding it, or
 * when an end named alone would build on rules it cannot read, the model's objects not listed.
 */
function besidesOf(
  options: Options,
  key: ObjectKey,
  objects: readonly ModelObject[] | null,
  change: DrawDistancePatch,
): Besides | undefined {
  const alone = change.min === undefined || change.max === undefined
  if (!objects) {
    if (alone && othersMaySet(options, key, 'drawDistance'))
      throw new Error(
        `The model's objects cannot be listed here, nor the rules that may set the draw distance of ${keyText(key)} read: give both ends`,
      )
    // Both ends named, or no rule but its own sets it: the setting for every object serves.
    return undefined
  }
  const rules = objectRulesOf(options.objectSettings)
  // A group holds no mesh: nothing of it is drawn, at any distance.
  const found = objects
    .filter(one => one.mesh)
    .map(one => rules.inherited(one, key, ['drawDistance']))
  const [first, ...namesakes] = found
  if (!first) return undefined
  if (alone && found.some(one => one.unsure))
    throw new Error(
      `A rule whose match cannot be settled here (a pattern the compiler reads otherwise, an option it refuses) may set the draw distance of ${keyText(key)}: give both ends`,
    )
  const own = objectSettingsOf(options, key)
  const written = writtenDistance(own, change, first)
  if (namesakes.some(one => !sameValues(writtenDistance(own, change, one), written)))
    throw new Error(
      `The nodes named by ${keyText(key)} would keep different draw distances: ${alone ? 'give both ends, or ' : ''}set each by its index (compile.listObjects)`,
    )
  return first
}

export const MODEL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'compile.getModelSettings',
    title: 'actions.compile.getModelSettings',
    description:
      "Reads one model's own compile settings, kept in its folder's .compile.json (moved and duplicated with the model): options (what this model sets, each replacing the project's whole option; null leaves the project's out), overridden (their names), defaults (the project's, compile.getDefaults), effective (what its next compile gets), its HLOD layers and default layer, and its streaming grids. Each object's own settings, its HLOD inclusion and instancing too, are objectSettings and hlod.assign rules among the options; the source file is never written. source is the file compile.rebuild sends.",
    input: z.object({ model: MODEL }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      const { ref, readModelSettings } = await modelOf(model)
      return described(ref.folder, await readModelSettings(ref.folder), ref.source)
    },
  }),
  defineAction({
    name: 'compile.setModelSettings',
    title: 'actions.compile.setModelSettings',
    description:
      "Sets one model's own compiler options, saved in its folder's .compile.json: merged into its current ones (a null value gives that option back to the project's default), or replacing them all with replace: true. An option set here replaces the project's whole option for this model only (compile.options lists them; compile.getModelSettings shows the result). source links the model to the file it is compiled from. For HLOD layers, grids and objects prefer compile.setHlodLayers, compile.setPartitionGrids and compile.setObjectSettings, which keep their references whole.",
    input: z.object({
      model: MODEL,
      options: OptionsInput.default({}).describe(
        'Compiler options, e.g. { "triangleBudget": 200000, "hlod": { "levels": 3 } }',
      ),
      replace: z.boolean().default(false),
      source: z
        .string()
        .optional()
        .describe('Project path of the source file the model is compiled from'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, options, replace, source }) => {
      const { ref, updateModelSettings, setModelOptions } = await modelOf(model)
      if (source !== undefined) {
        if ((await projectFs().stat(source))?.kind !== 'file' || !isModelSource(source))
          throw new Error(
            `${source} is not a model source of the project (${MODEL_EXTENSIONS.join(' ')})`,
          )
        await updateModelSettings(ref.folder, settings => ({ ...settings, source }))
      }
      const settings = await setModelOptions(ref.folder, options, replace)
      return described(ref.folder, settings, source ?? ref.source)
    },
  }),
  defineAction({
    name: 'compile.rebuild',
    title: 'actions.compile.rebuild',
    description: `Recompiles one model with its own settings (the project's defaults, then its .compile.json: HLOD layers, grids and object settings), into its own folder, its HLODs built again. Starts the job and returns at once, as compile.model does; follow it with compile.wait. While a compile of that model still runs, starts none and returns that one with alreadyRunning: true. The previous folder is handed to the compiler, which keeps what did not change. place: true adds it to the open scene when done. ${RUNNER_NOTE}`,
    input: z.object({
      model: MODEL,
      place: z.boolean().default(false),
      runner: RUNNER,
      followed: z
        .boolean()
        .default(true)
        .describe('A row of the status line follows it; false when the caller shows its own'),
    }),
    risk: 'files',
    unavailable: compileUnavailable,
    run: async ({ model, place, runner, followed }) => {
      const { ref, startCompile } = await modelOf(model)
      if (!ref.source)
        throw new Error(
          `No source is known for ${ref.folder}: link it with compile.setModelSettings { model, source }, or compile it once with compile.model.`,
        )
      // A second would redo the same work after it, into the same folder.
      const running = runningCompileOf(ref.folder)
      if (running) return { ...jobSummary(running), alreadyRunning: true }
      const job = await startCompile({ source: ref.source, target: ref.folder, place, runner })
      if (followed)
        followInStatusLine(`${i18n.t('actions.compile.rebuild')} · ${basename(ref.folder)}`, [
          job.id,
        ])
      return jobSummary(job)
    },
  }),
  defineAction({
    name: 'compile.listObjects',
    title: 'actions.compile.listObjects',
    description:
      "Lists the objects of one model — the nodes of its source as the compiler lists them without compiling, whatever its format (glTF, FBX, OBJ, USD, .blend: converted in the page as a compile converts them, the conversion kept for the next compile), in tree order, each with index (its rank in the scene the compile publishes), name (null for none), parent (an index), mesh (only a node drawing a mesh is an object the compiler streams and builds HLODs of), namesakes (how many nodes share its name: a setting by name reaches all of them), key (how compile.setObjectSettings names it alone: { node } when its name is its own, else { index }) and, for an object, the settings it sets for itself: hlodLayer, includeInHlod, keepAsInstance, spatiallyLoaded, runtimeGrid, drawDistance, farField, null where it follows the default. Also the model's HLOD layers and grids, which those settings name. Needs the page's compiler (not with the bridge alone).",
    input: z.object({
      model: MODEL,
      limit: z.number().int().min(1).max(5000).default(1000),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model, limit }) => {
      const { ref, effectiveOptions, readModelSettings, readModelObjects, objectKeyOf } =
        await modelOf(model)
      if (!ref.source) throw new Error(`No source is known for ${ref.folder}`)
      const effective = effectiveOptions(await readModelSettings(ref.folder))
      const nodes = await readModelObjects(ref.source, effective)
      return {
        model: ref.folder,
        source: ref.source,
        layers: names(layersOf(effective)),
        defaultLayer: defaultLayerOf(effective),
        grids: gridNamesOf(effective),
        objects: nodes.slice(0, limit).map(node => {
          const key = objectKeyOf(node)
          return {
            ...node,
            key,
            ...(node.mesh ? { settings: objectSettingsOf(effective, key) } : {}),
          }
        }),
        truncated: nodes.length > limit,
      }
    },
  }),
  defineAction({
    name: 'compile.setObjectSettings',
    title: 'actions.compile.setObjectSettings',
    description:
      "Sets one object's HLOD and streaming settings inside a model, whatever its source's format. Name it by node (its node's exact name: every node of that name) or by index (its rank in compile.listObjects: that node alone, named or not — the way to reach an unnamed node or one sharing its name; compile.listObjects gives each object's key). Fields: hlodLayer (the HLOD layer it enters: a layer of the model; null takes its own rule away, so another hlod.assign rule naming it, else the default layer, decides — name the default layer to beat such a rule), includeInHlod (false keeps it out of every HLOD layer), keepAsInstance (it stands as itself in every HLOD actor its chain builds, never merged in), spatiallyLoaded (true loads it with its cell, within view range; false with the scene, always drawn), runtimeGrid (the grid it loads on: a grid of compile.setPartitionGrids), drawDistance and farField. Each field left out stays; null takes it back to the default (the model's objectSettings for every object, then the node's own extras). A drawDistance naming one end keeps the other end the object draws at: refused when that cannot be read (its objects not listed here, or a rule whose match cannot be settled may set it) — give both ends then. They are written as the model's compiler options — an hlod.assign rule and an objectSettings.objects rule matching that object, put first so they win; a simple HLOD keeps its form, the rule joining its assign. Returns the object's settings.",
    input: z
      .object({
        model: MODEL,
        node: z.string().min(1).optional().describe("The node's exact name"),
        index: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("The node's rank in the published scene (compile.listObjects)"),
        ...ElementSettingsInput,
      })
      .refine(input => (input.node === undefined) !== (input.index === undefined), {
        message: 'Name the object by exactly one of node or index',
      }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, node, index, ...patch }) => {
      const { ref, effectiveOptions, readModelSettings, changeOptions } = await modelOf(model)
      const key: ObjectKey = index === undefined ? { node: node ?? '' } : { index }
      const listed = await checkObject(
        ref.source,
        key,
        effectiveOptions(await readModelSettings(ref.folder)),
      )
      const settings = await changeOptions(ref.folder, (effective, current) => {
        // A preset distance no grid holds yet becomes one, in the same step.
        const held = withPresetGrid(effective, patch.runtimeGrid)
        checkModelLayer(held, patch)
        checkGrid(held, patch, 'model')
        // What it draws at besides its own rule, which an end typed alone keeps: from the rules
        // naming it when it is listed, else from the setting for every object (the default).
        const besides = patch.drawDistance
          ? besidesOf(held, key, listed?.found ?? null, patch.drawDistance)
          : undefined
        const next = withObjectSettings(held, key, patch, besides)
        // And the one it left, when no object loads on it any more, in the same step.
        const left = objectSettingsOf(effective, key).runtimeGrid
        // Without a listing (the page is blocked, or the model has no source) the nodes' own extras
        // cannot be read, and one may still name the grid: none is let go.
        return {
          ...current,
          options: listed
            ? withGridsLeft(
                next,
                left ? [left] : [],
                // Every node's extras: one may name a grid too.
                ruleGrids(
                  next,
                  listed.all.map(one => one.extras),
                ),
              )
            : next,
        }
      })
      return {
        model: ref.folder,
        ...key,
        settings: objectSettingsOf(effectiveOptions(settings), key),
      }
    },
  }),
  defineAction({
    name: 'compile.setHlodLayers',
    title: 'actions.compile.setHlodLayers',
    description:
      "Sets one model's HLOD layers, replacing the list (the expert form of the compiler's hlod option). Each layer: name (unique), builder — instanced (the objects themselves, batched: Instancing), merge (one mesh per cell: Merged mesh), simplify (remeshed through its volume: Simplified mesh), approximate (a shell baked from views: Approximated mesh), voxel (bricks of voxels) — parent (the layer that builds this one's cells' actors, one level up; none at a chain's top), spatiallyLoaded (false keeps the actors it builds always loaded), cellSize and loadingRange in metres (under spatialHash its grid; under hashSet its level's grid unless the main grid's hlodGrids names that level, else the main grid's doubled at each level), and any setting of its builder (compile.options { field: \"hlod\" }). default names the layer an object no rule names enters (null: such an object has no HLOD). A rule, a parent or a grid naming a layer no longer listed lets go of it. An empty list with default null removes the HLOD.",
    input: z.object({
      model: MODEL,
      layers: LayersInput,
      default: z.string().nullable().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, layers, default: fallback }) => {
      const { ref, changeOptions } = await modelOf(model)
      await checkLayers(layers)
      const settings = await changeOptions(ref.folder, (effective, current) => ({
        ...current,
        options: withCheckedLayers(effective, layers, fallback),
      }))
      return described(ref.folder, settings, ref.source)
    },
  }),
  defineAction({
    name: 'compile.renameHlodLayer',
    title: 'actions.compile.renameHlodLayer',
    description:
      "Renames one HLOD layer of a model, everywhere it is named: the layers' parents, the rules putting objects in it, the default layer and the grids' hlodLayers.",
    input: z.object({ model: MODEL, from: z.string(), to: z.string().min(1) }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, from, to }) => {
      const { ref, changeOptions } = await modelOf(model)
      const settings = await changeOptions(ref.folder, (effective, current) => ({
        ...current,
        options: withLayerRenamed(effective, from, to),
      }))
      return described(ref.folder, settings, ref.source)
    },
  }),
  defineAction({
    name: 'compile.setPartitionGrids',
    title: 'actions.compile.setPartitionGrids',
    description:
      'Sets one model\'s streaming grids, the grids its objects load on by cells, replacing the list (the compiler\'s partitionGrids, never beside partitionGrid). Each grid: name (the first may go without: MainPartition; no : or .; case does not count), cellSize and loadingRange in metres, priority (lower loads sooner), and any other grid setting (compile.options { field: "partitionGrids" }: origin, flat, streamBounds, hlodGrids, hlodLayers…). An object streams on the first grid unless its runtimeGrid names another (compile.setObjectSettings). An object rule naming a grid no longer listed lets go of it. An empty list goes back to the one default grid, and is the only list taken while loading by zones is off (partitionGrid false), turning it back on.',
    input: z.object({
      model: MODEL,
      grids: GridsInput,
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, grids }) => {
      const { ref, changeOptions } = await modelOf(model)
      checkGrids(grids)
      const settings = await changeOptions(ref.folder, (effective, current) => ({
        ...current,
        options: withGrids(effective, grids),
      }))
      return described(ref.folder, settings, ref.source)
    },
  }),
  defineAction({
    name: 'compile.renameGrid',
    title: 'actions.compile.renameGrid',
    description:
      'Renames one streaming grid of a model; the objects whose runtimeGrid named it follow it.',
    input: z.object({ model: MODEL, from: z.string(), to: z.string().min(1) }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, from, to }) => {
      const { ref, changeOptions } = await modelOf(model)
      const settings = await changeOptions(ref.folder, (effective, current) => ({
        ...current,
        options: withGridRenamed(effective, from, to),
      }))
      return described(ref.folder, settings, ref.source)
    },
  }),
]
