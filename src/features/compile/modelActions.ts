import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { JsonValue } from '@/model/level'
import { isModelSource, MODEL_EXTENSIONS } from '@/model/project'
import { noProject, projectFs } from '@/stores/project'
import { joinPath } from '@/vfs/types'
import { withoutKey } from '@shared/collections'
import { chooseSource, inspectModel } from './compileStore'
import {
  defaultLayerOf,
  gridName,
  gridsOf,
  hlodForm,
  keyText,
  layerName,
  layersOf,
  objectSettingsOf,
  renameGrid,
  renameLayer,
  withGrids,
  withLayers,
  withObjectSettings,
  type HlodLayer,
  type ObjectKey,
  type ObjectPatch,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import { compileUnavailable, pageBlock } from './compileAvailability'
import { RUNNER, RUNNER_NOTE } from './compileRoute'
import { jobSummary } from './jobSummary'
import type { ModelSettings } from './modelSettings'
import { compilerFields, OptionsInput, projectDefaults } from './options'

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

/** The builders the engine's schema allows a layer, read from it. */
async function builders(): Promise<string[]> {
  const fields = await compilerFields()
  const builder = fields.hlod?.properties?.layers?.items?.properties?.builder
  return (builder?.enum ?? []).filter(value => typeof value === 'string')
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
    grids: gridsOf(effective).map(gridName),
  }
}

async function checkLayers(layers: readonly HlodLayer[]): Promise<void> {
  const allowed = await builders()
  const seen = new Set<string>()
  for (const layer of layers) {
    const name = layerName(layer)
    if (!name) throw new Error('Every HLOD layer needs a name')
    if (seen.has(name)) throw new Error(`Two HLOD layers are named ${name}`)
    seen.add(name)
    if (typeof layer.builder !== 'string' || !allowed.includes(layer.builder))
      throw new Error(`Layer ${name}: builder must be one of ${allowed.join(', ')}`)
  }
  for (const layer of layers) {
    const parent = layer.parent
    if (parent === undefined) continue
    if (typeof parent !== 'string' || !seen.has(parent) || parent === layer.name)
      throw new Error(
        `Layer ${layerName(layer)}: parent must name another layer (${[...seen].join(', ')})`,
      )
  }
}

/** The compiler's rule for a grid's name (the-partitions-grids.md). */
function checkGrids(grids: readonly PartitionGrid[]): void {
  const seen = new Set<string>()
  grids.forEach((grid, at) => {
    const name = gridName(grid, at)
    if (!name) throw new Error(`Grid ${at + 1} needs a name: only the first may go without`)
    if (/[:.]/.test(name)) throw new Error(`Grid name ${name} may hold neither : nor .`)
    const folded = name.toLowerCase()
    if (seen.has(folded)) throw new Error(`Two grids are named ${name} (case does not count)`)
    seen.add(folded)
  })
}

/** Refuses an object the source does not hold, when the page can list the source's nodes. */
async function checkObject(source: string | null, key: ObjectKey, options: Options) {
  if (!source || (await pageBlock())) return
  const { readModelObjects } = await import('./sourceObjects')
  const found = await readModelObjects(source, options)
  const held =
    'index' in key
      ? found.some(one => one.index === key.index)
      : found.some(one => one.name === key.node)
  if (!held)
    throw new Error(`${source} holds no ${keyText(key)} (compile.listObjects lists its objects)`)
}

const DRAW_DISTANCE = z
  .union([
    z.literal(false),
    z.object({
      min: z.number().min(0).optional().describe('Not drawn nearer than this, metres; 0 none'),
      max: z.number().min(0).optional().describe('Not drawn farther than this, metres; 0 none'),
    }),
  ])
  .nullable()
  .optional()
  .describe(
    "Its draw distances: { min, max } in metres (0 for none at that end), false to draw it at every distance, null to take the scene's setting back",
  )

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
    description: `Recompiles one model with its own settings (the project's defaults, then its .compile.json: HLOD layers, grids and object settings), into its own folder, its HLODs built again. Starts the job and returns at once, as compile.model does; follow it with compile.wait. The previous folder is handed to the compiler, which keeps what did not change. place: true adds it to the open scene when done. ${RUNNER_NOTE}`,
    input: z.object({ model: MODEL, place: z.boolean().default(false), runner: RUNNER }),
    risk: 'files',
    unavailable: compileUnavailable,
    run: async ({ model, place, runner }) => {
      const { ref, startCompile } = await modelOf(model)
      if (!ref.source)
        throw new Error(
          `No source is known for ${ref.folder}: link it with compile.setModelSettings { model, source }, or compile it once with compile.model.`,
        )
      return jobSummary(
        await startCompile({ source: ref.source, target: ref.folder, place, runner }),
      )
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
        grids: gridsOf(effective).map(gridName),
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
      "Sets one object's HLOD and streaming settings inside a model, whatever its source's format. Name it by node (its node's exact name: every node of that name) or by index (its rank in compile.listObjects: that node alone, named or not — the way to reach an unnamed node or one sharing its name; compile.listObjects gives each object's key). Fields: hlodLayer (the HLOD layer it enters: a layer of the model; null for its default layer), includeInHlod (false keeps it out of every HLOD layer), keepAsInstance (it stands as itself in every HLOD actor its chain builds, never merged in), spatiallyLoaded (true loads it with its cell, within view range; false with the scene, always drawn), runtimeGrid (the grid it loads on: a grid of compile.setPartitionGrids), drawDistance and farField. Each field left out stays; null takes it back to the default (the scene's objectSettings, then the node's own extras). They are written as the model's compiler options — an hlod.assign rule and an objectSettings.objects rule matching that object, put first so they win; a simple HLOD keeps its form, the rule joining its assign. Returns the object's settings.",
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
        hlodLayer: z.string().nullable().optional(),
        includeInHlod: z.boolean().nullable().optional(),
        keepAsInstance: z.boolean().nullable().optional(),
        spatiallyLoaded: z
          .boolean()
          .nullable()
          .optional()
          .describe('false: loaded with the scene and always drawn; true: streamed by its cell'),
        runtimeGrid: z.string().nullable().optional(),
        drawDistance: DRAW_DISTANCE,
        farField: z.boolean().nullable().optional(),
      })
      .refine(input => (input.node === undefined) !== (input.index === undefined), {
        message: 'Name the object by exactly one of node or index',
      }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, node, index, ...patch }) => {
      const { ref, effectiveOptions, readModelSettings, changeOptions } = await modelOf(model)
      const key: ObjectKey = index === undefined ? { node: node ?? '' } : { index }
      await checkObject(ref.source, key, effectiveOptions(await readModelSettings(ref.folder)))
      const settings = await changeOptions(ref.folder, (effective, current) => {
        const layers = names(layersOf(effective))
        if (patch.hlodLayer && !layers.includes(patch.hlodLayer))
          throw new Error(
            `${patch.hlodLayer} is none of this model's HLOD layers (${layers.join(', ') || 'none: compile.setHlodLayers names them'})`,
          )
        const grids = gridsOf(effective).map(gridName)
        if (
          patch.runtimeGrid &&
          !grids.some(grid => grid.toLowerCase() === patch.runtimeGrid?.toLowerCase())
        )
          throw new Error(
            `${patch.runtimeGrid} is none of this model's grids (${grids.join(', ') || 'none: compile.setPartitionGrids names them'})`,
          )
        const changed: ObjectPatch = patch
        return { ...current, options: withObjectSettings(effective, key, changed) }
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
      "Sets one model's HLOD layers, replacing the list (the expert form of the compiler's hlod option). Each layer: name (unique), builder — instanced (the objects themselves, batched: Instancing), merge (one mesh per cell: Merged mesh), simplify (remeshed through its volume: Simplified mesh), approximate (a shell baked from views: Approximated mesh), voxel (bricks of voxels) — parent (the layer that builds this one's cells' actors, one level up; none at a chain's top), spatiallyLoaded (false keeps the actors it builds always loaded), cellSize and loadingRange in metres (read under the spatialHash scheme; under hashSet each level's grid comes from the grid's hlodGrids), and any setting of its builder (compile.options { field: \"hlod\" }). default names the layer an object no rule names enters (null: such an object has no HLOD). A rule, a parent or a grid naming a layer no longer listed lets go of it. An empty list with default null removes the HLOD.",
    input: z.object({
      model: MODEL,
      layers: z
        .array(z.record(z.string(), JsonValue))
        .describe(
          'e.g. [{ "name": "hlod0", "builder": "instanced", "parent": "hlod1" }, { "name": "hlod1", "builder": "merge" }]',
        ),
      default: z.string().nullable().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, layers, default: fallback }) => {
      const { ref, changeOptions } = await modelOf(model)
      await checkLayers(layers)
      if (fallback && !names(layers).includes(fallback))
        throw new Error(`default ${fallback} is none of the layers listed`)
      const settings = await changeOptions(ref.folder, (effective, current) => {
        // No layer and no default: the model builds no HLOD at all.
        const next: Options =
          layers.length === 0 && !fallback
            ? withoutKey(withLayers(effective, [], null), 'hlod')
            : withLayers(effective, layers, fallback)
        return { ...current, options: next }
      })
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
      const settings = await changeOptions(ref.folder, (effective, current) => {
        const known = names(layersOf(effective))
        if (!known.includes(from)) throw new Error(`No HLOD layer ${from} (${known.join(', ')})`)
        if (known.includes(to) && to !== from) throw new Error(`A layer is already named ${to}`)
        return { ...current, options: renameLayer(effective, from, to) }
      })
      return described(ref.folder, settings, ref.source)
    },
  }),
  defineAction({
    name: 'compile.setPartitionGrids',
    title: 'actions.compile.setPartitionGrids',
    description:
      'Sets one model\'s streaming grids, the grids its objects load on by cells, replacing the list (the compiler\'s partitionGrids, never beside partitionGrid). Each grid: name (the first may go without: MainPartition; no : or .; case does not count), cellSize and loadingRange in metres, priority (lower loads sooner), and any other grid setting (compile.options { field: "partitionGrids" }: origin, flat, streamBounds, hlodGrids, hlodLayers…). An object streams on the first grid unless its runtimeGrid names another (compile.setObjectSettings). An object rule naming a grid no longer listed lets go of it. An empty list goes back to the one default grid.',
    input: z.object({
      model: MODEL,
      grids: z
        .array(z.record(z.string(), JsonValue))
        .describe(
          'e.g. [{ "cellSize": 128, "loadingRange": 256 }, { "name": "Far", "cellSize": 1024, "loadingRange": 4096, "priority": 1 }]',
        ),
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
      const settings = await changeOptions(ref.folder, (effective, current) => {
        const grids = gridsOf(effective)
        if (!grids.some((grid, at) => gridName(grid, at).toLowerCase() === from.toLowerCase()))
          throw new Error(`No grid ${from} (${grids.map(gridName).join(', ')})`)
        const next = renameGrid(effective, from, to)
        checkGrids(gridsOf(next))
        return { ...current, options: next }
      })
      return described(ref.folder, settings, ref.source)
    },
  }),
  defineAction({
    name: 'compile.showModelSettings',
    title: 'actions.compile.showModelSettings',
    description:
      "Opens one model's compile settings window, as the Content Browser's « Réglages de compilation… » does: its HLOD layers, streaming grids and objects (a tree of its source's nodes, whatever its format, each with its HLOD and streaming settings), and Recompile.",
    input: z.object({ model: MODEL }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      const { ref } = await modelOf(model)
      if (ref.source) chooseSource(ref.source)
      inspectModel(ref.folder)
      return { model: ref.folder, source: ref.source }
    },
  }),
]
