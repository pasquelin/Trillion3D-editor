import { z } from 'zod'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture } from '@/core/gesture'
import { hlodBuilders } from '@/features/compile/hlodInput'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { UNNAMED } from '@/features/library/templateWords'
import {
  HLOD_LAYER_EXTENSION,
  HLOD_LAYER_TEMPLATES,
  HlodLayerFile,
  HlodLayerTemplate,
  hlodLayerOf,
} from '@/model/hlodLayer'
import { JsonValue } from '@/model/level'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { noLevel } from '@/stores/level'
import { noProject } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { createHlodChain, createHlodLayerFile } from './createHlodLayer'
import { checkLayerFile } from './layerFiles'
import { hlodLayerDocuments } from './hlodLayerDocuments'
import { withBuilder, withLayerFields, withParent } from './hlodLayerEdits'

/**
 * HLOD layers as agents drive them: files of the project (`.hlod.json`), each the recipe of the
 * stand-in far objects become, edited as one undoable step each and saved by `hlodLayer.save`. A
 * scene names its default layer (`level.setDefaultHlodLayer`), an actor its own
 * (`level.setActorPartition`), both by path.
 */

const HLOD_FOLDER = DEFAULT_ROLE_PATHS.hlod

const FORMAT_HINT = `An HLOD layer is a ${HLOD_LAYER_EXTENSION} (JSON): { format: "trillion3d.hlodLayer", version: 1, builder, parent?, ...settings }. builder: instanced (the objects themselves, lighter, as instances), merge (one mesh and one material for the cell), simplify (merged then simplified), approximate (a new hull with its textures captured), voxel. parent: the ${HLOD_LAYER_EXTENSION} that builds this layer's stand-ins again, farther, for a chain of levels. Every other field is one of the compiler's layer settings (engine.schema compiler.hlod.layers items): spatiallyLoaded, cellSize, loadingRange (metres), and the builder's own (approximation, simplification, mapSizes, textureSize…). A builder refuses another's settings.`

const PATH = z
  .string()
  .optional()
  .describe(
    `The layer, a ${HLOD_LAYER_EXTENSION} project path such as "${HLOD_FOLDER}/Buildings${HLOD_LAYER_EXTENSION}". Default: the layer whose tab is in front.`,
  )

const family = fileFamily({
  kind: 'hlodLayer',
  documents: hlodLayerDocuments,
  schema: HlodLayerFile,
  extension: HLOD_LAYER_EXTENSION,
  noun: 'HLOD layer',
})

const answer = (path: string) => ({ ...family.held(path), layer: family.value(path) })

/** Refuses a builder the engine's schema does not list. */
async function checkBuilder(builder: string): Promise<void> {
  const allowed = await hlodBuilders()
  if (!allowed.includes(builder))
    throw new Error(`builder must be one of ${allowed.join(', ')}, got ${builder}`)
}

/** Refuses a parent that is no layer file, or whose own parents come back to `path`. */
async function checkParent(path: string, parent: string): Promise<void> {
  const seen = [path]
  let at: string | undefined = await checkLayerFile(parent)
  while (at) {
    if (seen.includes(at))
      throw new Error(`${parent}: its parents come back to ${path}, which would never end`)
    seen.push(at)
    const next: string | undefined = family.value(await family.target(at, false)).parent
    at = next === undefined ? undefined : await checkLayerFile(next)
  }
}

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'hlodLayer.list',
    title: 'actions.hlodLayer.list',
    description: `Lists the HLOD layers (${HLOD_LAYER_EXTENSION}) of the project: path, builder, parent, whether a tab holds unsaved changes. Also the starting points hlodLayer.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      layers: await family.list(layer => ({
        builder: layer.builder,
        parent: layer.parent ?? null,
      })),
      templates: HLOD_LAYER_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'hlodLayer.get',
    title: 'actions.hlodLayer.get',
    description: `Reads an HLOD layer as the editor holds it (unsaved edits included): the layer, whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
]

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'hlodLayer.create',
    title: 'actions.hlodLayer.create',
    description: `Creates an HLOD layer from a starting point in <name>${HLOD_LAYER_EXTENSION} of the hlod role's folder (${HLOD_FOLDER} by default, found by its role marker, laid down if missing) or of folder, opens it and returns its path and layer. Starting points, named by what the stand-ins are, whatever they stand for: light (instanced: the objects themselves, lighter), merged (merge: one mesh and one material per cell), simplified (simplify: merged then fewer triangles), silhouette (approximate: a new hull with captured textures, the lightest, for the farthest). hlodLayer.createChain makes the engine's whole default chain at once. ${FORMAT_HINT}`,
    input: z.object({
      template: HlodLayerTemplate.default('merged'),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "Buildings". ${UNNAMED}`),
      folder: z.string().optional().describe(`Project folder; default "${HLOD_FOLDER}"`),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, open }) => {
      const { path, layer } = await createHlodLayerFile({ template, name, folder })
      if (open) family.open(path)
      return { path, layer }
    },
  }),
  defineAction({
    name: 'hlodLayer.createChain',
    title: 'actions.hlodLayer.createChain',
    description: `Creates the engine's own default HLOD chain as layer files in the hlod role's folder (${HLOD_FOLDER} by default) or folder: the layers its compiler makes of a bare hlod (4 by default: hlod0 the objects themselves instanced, then hlod1 to hlod3 merged, each over cells twice as large), named as there and each the next one's parent. Sets the first as the open scene's default HLOD layer when a scene is open. Returns the paths, nearest first. ${FORMAT_HINT}`,
    input: z.object({
      folder: z.string().optional().describe(`Project folder; default "${HLOD_FOLDER}"`),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ folder }, source) => {
      const gesture = currentEditGesture()
      const paths = await createHlodChain(folder)
      const first = paths[0]
      // The scene takes it at once, so every mesh and model has a stand-in without a setting.
      if (first && !noLevel())
        await inEditGesture(gesture, () =>
          runPart('level.setDefaultHlodLayer', { layer: first }, source),
        )
      return { paths }
    },
  }),
  defineAction({
    name: 'hlodLayer.set',
    title: 'actions.hlodLayer.set',
    description: `Replaces an HLOD layer whole with the one given (one undoable step; save with hlodLayer.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), layer: z.record(z.string(), JsonValue) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layer }) => {
      const read = hlodLayerOf(layer)
      const whole = read.parent ? { ...read, parent: normalizePath(read.parent) } : read
      await checkBuilder(whole.builder)
      if (whole.parent) await checkParent(normalizePath(path), whole.parent)
      return { ...(await family.replace(path, whole)), layer: whole }
    },
  }),
  defineAction({
    name: 'hlodLayer.update',
    title: 'actions.hlodLayer.update',
    description: `Changes some fields of an HLOD layer, one undoable step: builder (a new one starts from its own defaults: the other builder's settings are let go of), parent (another ${HLOD_LAYER_EXTENSION}, null for none; refused when its parents come back to this one), and settings, each field set to its value or taken back to the engine's default by null. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      builder: z.string().min(1).optional(),
      parent: z.string().min(1).nullable().optional(),
      settings: z.record(z.string(), JsonValue.nullable()).optional(),
      open: z.boolean().default(true).describe('Brings its tab forward'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, builder, parent, settings, open }) => {
      // Taken before the awaits, which leave it: a drag's steps are one undo step.
      const gesture = currentEditGesture()
      const at = await family.target(path, open)
      if (builder !== undefined) await checkBuilder(builder)
      if (parent) await checkParent(at, parent)
      return answer(
        await inEditGesture(gesture, () =>
          family.edit(
            at,
            layer => {
              let next = builder === undefined ? layer : withBuilder(layer, builder)
              if (settings) next = withLayerFields(next, settings)
              if (parent !== undefined) next = withParent(next, parent && normalizePath(parent))
              return family.checked(next)
            },
            open,
          ),
        ),
      )
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes an HLOD layer to its ${HLOD_LAYER_EXTENSION}. Refused, with the reason, when the layer (or the JSON typed in its tab) does not pass the format.`,
    undo: 'Undoes the last edit of an HLOD layer (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of an HLOD layer.',
  }),
]

export const HLOD_LAYER_ACTIONS: ActionDef[] = [...READ_ACTIONS, ...EDIT_ACTIONS]
