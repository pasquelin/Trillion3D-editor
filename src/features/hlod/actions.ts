import { z } from 'zod'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture } from '@/core/gesture'
import { checkBuilder, checkLayerSettings } from '@/features/compile/hlodInput'
import { partitionOf, sceneLayerOf } from '@/features/level/partitionRule'
import { UNNAMED } from '@/features/library/templateWords'
import { heldDocuments } from '@/features/document/documentKinds'
import { keyedQueue } from '@/helpers/keyedQueue'
import {
  HLOD_LAYER_EXTENSION,
  HLOD_LAYER_TEMPLATES,
  HlodLayerTemplate,
  hlodLayerOf,
} from '@/model/hlodLayer'
import { JsonValue } from '@/model/level'
import { assetKindOf } from '@/model/project'
import { referenceIndex } from '@/project/references'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import {
  aimAtLevel,
  noLevel,
  noScene,
  requireAimed,
  requireLevel,
  useLevelStore,
} from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { projectPathOf } from '@/vfs/types'
import { createHlodChain, createHlodLayerFile } from './createHlodLayer'
import { engineChainsIn, untouchedEngineLayer } from './layerChain'
import { hlodLayerFamily as family, isLayerPath, readChain } from './layerFamily'
import {
  NAMED_BY_PATH,
  NOT_SETTINGS,
  withBuilder,
  withLayerFields,
  withParent,
} from './hlodLayerEdits'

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

const answer = (path: string) => ({ ...family.held(path), layer: family.value(path) })

/** Refuses a parent that is no layer file, or whose own parents come back to `path` or loop. */
async function checkParent(path: string, parent: string): Promise<void> {
  // The parent itself must read; a broken link farther up only ends what is checked, as the
  // panels show it.
  const { loop } = await readChain(parent, { until: path, brokenEnds: true })
  if (loop !== null)
    throw new Error(`${parent}: its parents come back to ${loop}, which would never end`)
}

/** Each layer file of the project as `hlodLayer.list` answers: path, builder, parent or problem. */
const listLayers = () =>
  family.list(layer => ({ builder: layer.builder, parent: layer.parent ?? null }))

/**
 * Whether a scene other than `scene` names a layer — as its default or an actor's own. One it
 * builds on farther goes through a layer outside the engine's chain, which `engineChainsIn` already
 * leaves that chain to.
 */
async function namedElsewhere(scene: string | null): Promise<(path: string) => boolean> {
  const { index } = await referenceIndex(projectFs(), heldDocuments())
  return path =>
    (index.usedBy.get(path) ?? []).some(from => from !== scene && assetKindOf(from) === 'level')
}

/**
 * The engine's default chain the open scene takes for its own while it names none: one already in
 * the project as the engine makes it, which no other scene reaches and no other layer builds on —
 * as an undone choice leaves it —, else one made; one made too while a layer does not read.
 * Checked against the scene's opening before one is made.
 */
async function engineChainFor(scene: string | null, stillOpen: () => void): Promise<string[]> {
  const named = await namedElsewhere(scene)
  const listed = await listLayers()
  // Asked before what is held is read: another project opened meanwhile lets go of it all.
  stillOpen()
  const layers = listed.flatMap(entry => ('builder' in entry ? [entry] : []))
  // A layer that does not read may build on any chain: none is taken while one does not.
  const free =
    layers.length === listed.length
      ? engineChainsIn(layers).find(
          chain =>
            !chain.some(named) &&
            chain.every((path, at) => untouchedEngineLayer(family.value(path), at)),
        )
      : undefined
  return free ?? createHlodChain()
}

/**
 * One chain made or taken at a time: two calls at once — two presses, an agent's parallel calls,
 * `hlodLayer.createChain` beside `level.setHlodForever` — would each find none and each make one.
 */
const inTurn = keyedQueue()
const CHAIN_TURN = 'chain'
/** And one parent set at a time: two at once, each checked before the other lands, could loop. */
const PARENT_TURN = 'parent'
/** `task` run once `parent`, named, is checked for `at`, both in the parents' turn. */
const withCheckedParent = <T>(
  at: string,
  parent: string | null | undefined,
  task: () => Promise<T>,
): Promise<T> =>
  parent
    ? inTurn(PARENT_TURN, async () => {
        await checkParent(at, parent)
        return task()
      })
    : task()

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'hlodLayer.list',
    title: 'actions.hlodLayer.list',
    description: `Lists the HLOD layers (${HLOD_LAYER_EXTENSION}) of the project: path, builder, parent, whether a tab holds unsaved changes. Also the starting points hlodLayer.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      layers: await listLayers(),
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
    description: `Creates the engine's own default HLOD chain as layer files in the hlod role's folder (${HLOD_FOLDER} by default) or folder: the layers its compiler makes of a bare hlod (4 by default: hlod0 the objects themselves instanced, then hlod1 to hlod3 merged, each over cells twice as large), named as there and each the next one's parent. Sets the first as the open scene's default HLOD layer when a scene is open, unless take is false or another scene was opened while the files were written. Returns the paths, nearest first, and whether the scene took the chain (taken). ${FORMAT_HINT}`,
    input: z.object({
      folder: z.string().optional().describe(`Project folder; default "${HLOD_FOLDER}"`),
      take: z
        .boolean()
        .default(true)
        .describe(
          "Whether the open scene takes the chain as its default layer; false leaves the scene's layer as it is",
        ),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ folder, take }, source) => {
      const gesture = currentEditGesture()
      const opened = aimAtLevel()
      return inTurn(CHAIN_TURN, async () => {
        const paths = await createHlodChain(folder)
        const first = paths[0]
        // The scene takes it at once, so every mesh and model has a stand-in without a setting —
        // the scene it was asked in, never one opened while the files were written.
        const taken = take && first !== undefined && !noLevel() && opened()
        if (taken)
          await inEditGesture(gesture, () =>
            runPart('level.setDefaultHlodLayer', { layer: first }, source),
          )
        return { paths, taken }
      })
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
      const whole = hlodLayerOf(layer)
      if ('name' in whole) throw new Error(NAMED_BY_PATH)
      await checkBuilder(whole.builder)
      await checkLayerSettings(Object.keys(whole).filter(field => !NOT_SETTINGS.includes(field)))
      // The family refuses a path that is no layer file's, with its own words.
      return withCheckedParent(projectPathOf(path) ?? path, whole.parent, async () => ({
        ...(await family.replace(path, whole)),
        layer: whole,
      }))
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
      // A field taken back with null may be one the engine no longer lists: that is how it goes.
      if (settings)
        await checkLayerSettings(
          Object.entries(settings).flatMap(([field, value]) => (value === null ? [] : [field])),
        )
      return withCheckedParent(at, parent, async () =>
        answer(
          await inEditGesture(gesture, () =>
            family.edit(
              at,
              layer => {
                let next = builder === undefined ? layer : withBuilder(layer, builder)
                if (settings) next = withLayerFields(next, settings)
                if (parent !== undefined) next = withParent(next, parent)
                return family.checked(next)
              },
              open,
            ),
          ),
        ),
      )
    },
  }),
  defineAction({
    name: 'level.setHlodForever',
    title: 'actions.level.setHlodForever',
    description: `Sets whether the open scene's farthest HLOD stand-ins are drawn at any distance (on) or end at the last stage's range (off): spatiallyLoaded false on the last layer of the chain the engine builds (which ends at the first layer always loaded), or taken back to the default on every layer of the chain as stored, so none ends it again. Each layer file changed is saved at once, unless its tab holds unsaved changes (saved: false; save it with hlodLayer.save). A scene naming no layer takes the engine's default chain as its own (level.setDefaultHlodLayer): one hlodLayer.createChain wrote and nobody tuned since, which no other scene reaches (names, or builds farther from one it names) and no other layer names as its parent, else one made; off on such a scene changes nothing (layer: null). The layer file is shared: every scene naming that chain draws its last stand-ins so.`,
    input: z.object({ on: z.boolean() }),
    risk: 'files',
    unavailable: noScene,
    run: async ({ on }, source) => {
      const gesture = currentEditGesture()
      // The scene asked about: once another is opened while the files are read, nothing more is
      // written for it. A chain already made stays, free for the next call to take.
      const scene = useLevelStore.getState().path
      const opened = aimAtLevel()
      const stillOpen = () => requireAimed(opened, 'its HLOD chain was read')
      const step = async () => {
        stillOpen()
        const own = sceneLayerOf(partitionOf(requireLevel()))
        // Off on a scene naming no layer is the engine's chain as it stands: nothing to write.
        if (own === null && !on) return { layer: null, on, saved: true }
        let chain: string[]
        if (own === null) chain = await engineChainFor(scene, stillOpen)
        else {
          // As the panels read it: a path written otherwise than the project lists it names none.
          if (!isLayerPath(own))
            throw new Error(
              `The scene names its HLOD layer "${own}", no layer file's project path: set it again with level.setDefaultHlodLayer`,
            )
          // On, the chain the engine builds, ended where it ends; off, every layer stored, as one
          // always loaded farther would end the chain again once the nearer one lets go.
          const read = await readChain(own, { built: on, brokenEnds: !on })
          // Off lets go of what it reaches: past a broken link or a loop, nothing ends the chain.
          if (on && read.loop !== null)
            throw new Error(
              `The scene's HLOD chain comes back to ${read.loop}, so it has no far end: change a parent with hlodLayer.update`,
            )
          chain = read.chain
        }
        const end = chain.at(-1)
        if (!end) throw new Error('The scene has no HLOD chain to end')
        stillOpen()
        // The far end set and saved, then the chain taken: a refusal on the way leaves the scene
        // naming none, and a chain no scene reaches, which the next call takes again.
        const targets = on
          ? [end]
          : chain.filter(path => family.value(path).spatiallyLoaded === false)
        let saved = true
        for (const path of targets) {
          // Each save waits: another scene or project opened meanwhile is said as that.
          stillOpen()
          const dirty = family.held(path).dirty
          await inEditGesture(gesture, () =>
            family.edit(
              path,
              layer =>
                family.checked(withLayerFields(layer, { spatiallyLoaded: on ? false : null })),
              false,
            ),
          )
          // A tab's unsaved changes are saved there; one already so is left unwritten: a write
          // would send every reader of it to read again.
          if (dirty) saved = false
          else if (family.held(path).dirty) await family.save(path)
        }
        if (own === null) {
          stillOpen()
          // A layer the scene was given meanwhile is someone's choice, never replaced.
          if (sceneLayerOf(partitionOf(requireLevel())) !== null)
            throw new Error("The scene's HLOD layer was chosen meanwhile: call again")
          await inEditGesture(gesture, () =>
            runPart('level.setDefaultHlodLayer', { layer: chain[0] }, source),
          )
        }
        return { layer: end, on, saved }
      }
      return inTurn(CHAIN_TURN, step)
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
