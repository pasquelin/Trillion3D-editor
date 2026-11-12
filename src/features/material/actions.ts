import { z } from 'zod'
import { orElse } from '@shared/promises'
import { UNNAMED } from '@/features/library/templateWords'
import { withField } from '@shared/collections'
import { defined, messageOf } from '@shared/guards'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture } from '@/core/gesture'
import { costMaterial, inspectMaterial, releaseCheck } from '@/engine/materialCheck'
import { loadMaterialNodes } from '@/engine/materialNodes'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { mergedInto } from '@/model/engineFields'
import { Color, MaterialDesc, type ActorOf } from '@/model/level'
import {
  BlendableLocation,
  BlendMode,
  FUNCTION_CALL,
  FUNCTION_INPUT,
  FUNCTION_OUTPUT,
  GraphComment,
  GraphNodeDoc,
  GraphPin,
  GraphShadingModel,
  isMaterialPath,
  MATERIAL_EXTENSION,
  MaterialAsset,
  MaterialDomain,
  MaterialPreview,
  MaterialProperties,
  NodeProp,
  ParameterValue,
  PreviewShape,
  PropertyOverrides,
  VECTOR_MOST,
  VECTOR_WIDTHS,
  type MaterialFile,
  type MaterialInstanceFile,
} from '@/model/materialAsset'
import { functionAsMaterial, shownGraph } from '@/model/materialDrawn'
import { functionPins, type FunctionPins } from '@/model/materialFunctions'
import {
  addComment,
  addNode,
  callFunction,
  connect,
  copyNodes,
  insertReroute,
  pasteNodes,
  setComment,
  disconnect,
  disconnectFrom,
  moveNodes,
  removeNodes,
  setNode,
  withStarterGraph,
  type GraphClip,
  type WireEnd,
} from '@/model/materialGraphEdits'
import { categoryOf, paletteKinds, specOf } from '@/model/materialNodeTable'
import {
  refusedValue,
  parametersOf,
  withOverrides,
  type MaterialParameter,
} from '@/model/materialParameters'
import { resolveMaterial } from '@/runtime/materialFiles'
import { useLevelStore } from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { normalizePath } from '@/vfs/types'
import { createMaterialFile, extractMaterialFile } from './createMaterial'
import { useGraphClipboard } from './materialClipboard'
import { materialDocuments, materialHoldsMore } from './materialDocuments'
import { AlignHow, alignMoves, drawnBoxes } from './materialGraphAlign'
import { resultPlace } from './materialGraphLayout'
import { useMaterialFaults } from './materialLive'
import { MaterialTemplate, MATERIAL_TEMPLATES } from './materialTemplates'
import { graphViewOf, patchGraphView, useMaterialViews } from './materialView'

/**
 * The material editor as agents drive it — for materials and material instances alike: a
 * material's properties, base attributes and node graph, an instance's parent and the
 * parameters it overrides, each an undoable step of that file, saved by `material.save`, plus
 * wearing a file on a mesh and making one from a mesh's own material.
 */

const FORMAT_HINT = `A material is a ${MATERIAL_EXTENSION} file (MaterialX 1.39, AI Desktop Studio's format; the editor's state rides in its studio attribute). A material: { type: "material", version: 1, domain: "surface" | "lightFunction", properties: { blendMode: opaque | masked | translucent | additive | modulate | alphaComposite | alphaHoldout, twoSided, opacityMaskClipValue }, surface: the base attributes (as a mesh actor's material: kind, color, roughness, metalness, emissive, maps…), graph?: { nodes: [{ id, kind (material.nodes lists the engine's), x, y, props, inputs: { <input>: { node, output } }, texture? (image path of a texture node), colorSpace?: srgb | linear, group? }], outputs: { <baseColor | roughness | emissive | …>: { node, output } } }, preview: { shape, background, spin } }. With a graph, the outputs wired replace the base attributes they stand for. An instance: { type: "instance", version: 1, parent (a ${MATERIAL_EXTENSION} path), overrides: { <parameter>: value }, properties: (overridden ones only), preview }. A material function: { type: "function", version: 1, description, graph: { nodes (functionInput { name, value } and functionOutput { name } among them), outputs: {} }, preview } — a functionCall node of another graph ({ kind: "functionCall", function: <its path>, pins: { inputs, outputs } }) is replaced by its nodes when the material is built; its preview shows its first output as the glow of a black material. A material's parameters: with a graph, its scalarParameter, vectorParameter, textureParameter, named textureSample and staticSwitch nodes (by props.name); without one, every base attribute its kind reads, by field name (color, roughness, map…).`

const PATH = z
  .string()
  .optional()
  .describe(
    `The material, a ${MATERIAL_EXTENSION} project path such as "Materials/Rock.mtlx". Default: the material whose tab is in front.`,
  )

const family = fileFamily({
  kind: 'material',
  documents: materialDocuments,
  schema: MaterialAsset,
  extension: MATERIAL_EXTENSION,
  noun: 'material',
})

/**
 * The domain a material file draws in, read up its parents: an instance's is its root material's.
 * Null where a link is broken or loops, which Map Check reports, so nothing is refused for it.
 */
async function wornDomain(path: string): Promise<MaterialDomain | null> {
  const seen = new Set<string>()
  let at = path
  while (!seen.has(at)) {
    seen.add(at)
    const read = await orElse(
      family.target(at, false).then(() => family.value(at)),
      null,
    )
    if (read?.type === 'material') return read.domain
    if (read?.type !== 'instance' || !read.parent) return null
    at = normalizePath(read.parent)
  }
  return null
}

/**
 * One undoable step of the file, checked as a save checks it: the family's own edit, which carries
 * the field gesture under way when the action began across the read by its token — not by a
 * named slot another writer (an Auto Key) can take in between — so one slider drag stays one ⌘Z.
 */
const edit = (
  path: string | undefined,
  next: (held: MaterialAsset) => MaterialAsset,
): Promise<string> => family.edit(path, held => family.checked(next(held)))

function asMaterial(asset: MaterialAsset, at: string): MaterialFile {
  if (asset.type === 'instance')
    throw new Error(`${at} is a material instance: edit its parent material, or its overrides`)
  if (asset.type === 'function')
    throw new Error(`${at} is a material function: it has a graph, not a material's settings`)
  return asset
}

function asInstance(asset: MaterialAsset, at: string): MaterialInstanceFile {
  if (asset.type !== 'instance') throw new Error(`${at} is a material, not an instance`)
  return asset
}

async function editMaterial(path: string | undefined, next: (file: MaterialFile) => MaterialFile) {
  return edit(path, held => next(asMaterial(held, path ?? 'The material in front')))
}

/**
 * An edit of a graph: a material's, or a function's as if a material held it — a function gives
 * its values through its output nodes, so it is refused a wire into a graph output. It works on
 * the graph the editor draws (`shownGraph`): a material without one is first given its starting
 * graph, as `material.useGraph` gives it — its colour, roughness and metalness as parameters wired
 * into the outputs, so it draws as before — and the edit writes it, in the same undoable step. The
 * nodes the author sees and picks are then the ones every graph action finds.
 */
async function editGraph(path: string | undefined, next: (file: MaterialFile) => MaterialFile) {
  const table = await loadMaterialNodes()
  return edit(path, held => {
    if (held.type !== 'function')
      return next(
        withResultPinned(shownGraph(asMaterial(held, path ?? 'The material in front'), table)),
      )
    const graph = next(functionAsMaterial(held)).graph ?? held.graph
    if (Object.keys(graph.outputs).length > 0)
      throw new Error('A function gives its values through functionOutput nodes, not graph outputs')
    return { ...held, graph }
  })
}

/**
 * The material's own node written where it is drawn. Until it is moved its place is derived from
 * the nodes (right of the rightmost), so a node added to its right would push it away: an edit
 * first pins it.
 */
function withResultPinned(file: MaterialFile): MaterialFile {
  const { graph } = file
  return graph && !graph.result
    ? { ...file, graph: { ...graph, result: resultPlace(graph) } }
    : file
}

/**
 * A graph edit that makes something — a node, a reroute, a comment, pasted nodes — and hands back
 * what its step says beside the file (`{ id }`, `{ ids }`).
 */
async function graphStep<T extends { file: MaterialFile }>(
  path: string | undefined,
  step: (file: MaterialFile) => T,
): Promise<{ at: string; made: Omit<T, 'file'> }> {
  const out: { made?: Omit<T, 'file'> } = {}
  const at = await editGraph(path, file => {
    const { file: next, ...made } = step(file)
    out.made = made
    return next
  })
  // The step runs before the edit resolves, and a step that throws rejects it.
  if (!out.made) throw new Error(`${at}: the graph edit made nothing`)
  return { at, made: out.made }
}

const CALLS_ITSELF = 'A function cannot call itself'

/** The pins of the function file at `path`, refused when it is not one or is the file itself. */
async function calledFunction(
  caller: string,
  path: string,
): Promise<{ path: string; pins: FunctionPins }> {
  const chosen = normalizePath(path)
  if (chosen === caller) throw new Error(CALLS_ITSELF)
  if (!isMaterialPath(chosen))
    throw new Error(`A function is a ${MATERIAL_EXTENSION} file: ${chosen}`)
  await family.target(chosen, false)
  const fn = family.value(chosen)
  if (fn.type !== 'function') throw new Error(`${chosen} is a ${fn.type}, not a material function`)
  return { path: chosen, pins: functionPins(fn) }
}

/** An instance's parameters as it draws them: its parent's, each told whether it is overridden. */
async function instanceParameters(
  instance: MaterialInstanceFile,
): Promise<(MaterialParameter & { overridden: boolean })[]> {
  if (!instance.parent) return []
  const parent = await resolveMaterial(instance.parent, editorAssets)
  const drawn = withOverrides(parent.file, instance.overrides)
  return parametersOf(drawn).map(parameter => ({
    ...parameter,
    overridden: parameter.name in instance.overrides,
  }))
}

async function answer(path: string) {
  const asset = family.value(path)
  let parameters: unknown = []
  let parentProblem: string | undefined
  try {
    if (asset.type === 'material') parameters = parametersOf(asset)
    if (asset.type === 'instance') parameters = await instanceParameters(asset)
  } catch (error) {
    parentProblem = messageOf(error)
  }
  const holdsMore = materialHoldsMore(path)
  return {
    ...family.held(path),
    asset,
    parameters,
    faults: useMaterialFaults.getState()[path] ?? [],
    ...(parentProblem ? { parentProblem } : {}),
    ...(holdsMore ? { readOnlyBecause: holdsMore } : {}),
  }
}

/** A parent an instance may take: a material file that does not lead back to the instance. */
async function checkedParent(instance: string, parent: string): Promise<string> {
  const chosen = normalizePath(parent)
  if (!isMaterialPath(chosen))
    throw new Error(`A parent is a ${MATERIAL_EXTENSION} file: ${chosen}`)
  if (chosen === instance) throw new Error('An instance cannot be its own parent')
  if ((await projectFs().stat(chosen))?.kind !== 'file') throw new Error(`No material at ${chosen}`)
  await family.target(chosen, false)
  if (family.value(chosen).type === 'function')
    throw new Error(`${chosen} is a material function: a parent is a material or an instance`)
  const { chain } = await resolveMaterial(chosen, editorAssets)
  if (chain.includes(instance)) throw new Error(`${chosen} already derives from ${instance}`)
  return chosen
}

const WireEndInput = z.union([
  z.object({ node: z.string().min(1), input: z.string().min(1) }),
  z.object({
    output: z.string().min(1).describe('A graph output: baseColor, roughness, emissive…'),
  }),
])

const graphAnswer = async (at: string, extra: Record<string, unknown> = {}) => ({
  ...(await answer(at)),
  ...extra,
})

/** What a copy of `ids` takes of the graph the editor draws: a material without one, its starter. */
async function clipOf(path: string | undefined, ids: readonly string[]) {
  const at = await family.target(path, false)
  const held = family.value(at)
  if (held.type === 'instance') throw new Error(`${at} is an instance: it has no graph`)
  return { at, clip: copyNodes(shownGraph(held, await loadMaterialNodes()), ids) }
}

/**
 * A clip laid into the graph at `path`, `dx`, `dy` from where it was copied, and picked on a canvas
 * that has already drawn the graph — as the level's paste picks what it lays. A view asked of a
 * graph no canvas has opened would keep it from opening fitted.
 */
async function clipLaid(path: string | undefined, clip: GraphClip, dx: number, dy: number) {
  const target = await family.target(path)
  if (family.value(target).type !== 'function')
    for (const node of clip.nodes)
      if (node.kind === FUNCTION_INPUT || node.kind === FUNCTION_OUTPUT)
        throw new Error(`${node.kind} belongs to a material function's graph`)
  for (const node of clip.nodes)
    if (node.kind === FUNCTION_CALL && node.function && normalizePath(node.function) === target)
      throw new Error(CALLS_ITSELF)
  const { at, made } = await graphStep(target, file => pasteNodes(file, clip, { x: dx, y: dy }))
  if (at in useMaterialViews.getState()) patchGraphView(at, { selected: made.ids })
  return graphAnswer(at, made)
}

const MATERIAL_READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'material.list',
    title: 'actions.material.list',
    description: `Lists the material files (${MATERIAL_EXTENSION}) of the project: path, type (material or instance), domain, parent, whether it has a node graph, how many parameters it exposes, whether a tab holds unsaved changes. Also the templates material.create takes.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      materials: await family.list(asset => ({
        type: asset.type,
        ...(asset.type === 'material'
          ? {
              domain: asset.domain,
              graph: Boolean(asset.graph),
              parameters: parametersOf(asset).length,
            }
          : asset.type === 'instance'
            ? { parent: asset.parent, overrides: Object.keys(asset.overrides).length }
            : { pins: functionPins(asset), description: asset.description }),
      })),
      templates: MATERIAL_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'material.get',
    title: 'actions.material.get',
    description: `Reads a material file as the editor holds it (unsaved edits included): the asset, its parameters (an instance's: its parent's, each with its value and whether it is overridden), the faults of its last build (by node), whether it is dirty and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
  defineAction({
    name: 'material.nodes',
    title: 'actions.material.nodes',
    description:
      "The node kinds a material graph can hold, from the engine's own table: for each, its category, input wires (required ones must be wired), properties with their defaults (const* are the values of unwired inputs), outputs (by rank: '' is the whole value, rgb/r/g/b/a channels) and what it computes. Also the outputs each domain reads, and the property words (noise functions — a vectorNoise node takes its own, vectorNoiseFunctions —, shading model numbers).",
    input: z.object({
      domain: MaterialDomain.optional().describe('Only the kinds a graph of this domain can hold'),
    }),
    risk: 'read',
    run: async ({ domain }) => {
      const table = await loadMaterialNodes()
      return {
        nodes: Object.fromEntries(
          paletteKinds(table, domain ?? 'surface').map(kind => [
            kind,
            { category: categoryOf(kind), ...specOf(table, kind) },
          ]),
        ),
        outputs: domain ? table.domains[domain] : table.domains,
        shadingModels: table.shadingModels,
        noiseFunctions: table.noiseFunctions,
        vectorNoiseFunctions: table.vectorNoiseFunctions,
      }
    },
  }),
  defineAction({
    name: 'material.check',
    title: 'actions.material.check',
    description:
      "Compiles a material's node graph with the engine's own compiler, without drawing it: a missing input, a type error (float3 against float2), a node the domain has no value for, an output the domain does not read — each named on its node or output. An instance is checked as it draws (its parent with its overrides). Empty faults: it compiles, and cost then says what the engine counts of the compiled graph: instructions and texture reads of the vertex and pixel stages, samplers and textures against their maximum (null without a graph, or where the engine cannot count).",
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const at = await family.target(path, false)
      const resolved = await resolveMaterial(at, editorAssets)
      try {
        const faults = await inspectMaterial(resolved.file)
        // A file whose resolution found faults (a function or a parent piece) is not costed.
        const cost = resolved.faults.length === 0 ? await costMaterial(resolved.file) : null
        return { path: at, faults: [...resolved.faults, ...faults], cost }
      } finally {
        // No document held the build: the action lets it go.
        releaseCheck()
      }
    },
  }),
]

const MATERIAL_FILE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'material.create',
    title: 'actions.material.create',
    description: `Creates a material file from a template in <name>${MATERIAL_EXTENSION} of the folder of the materials role (Materials by default, found by its role marker, laid down if missing) or of folder, opens it in the material editor and returns its path and asset. Templates, every id in the input's enum and in material.list: the essentials — default (a plain lit surface), metal, glass (physical, translucent), emissive, graph (the starting graph: BaseColor, Roughness and Metallic parameters wired into the outputs, ready for instances), lightFunction, postProcess, volume, function (a material function: one functionInput wired to one functionOutput, for other graphs' functionCall nodes), instance (a material instance; give parent); then the library, all built on engine nodes with no image to supply, their graphs exposing parameters (Amount, Tint, Speed, Scale…) for instances: metals (gold, chrome, stainlessSteel…), aged metals (rustedSteel, brushedSteel, tarnishedCopper…), paints, plastics, car paints, minerals (concrete, marble, brickWall…), woods, organics (skinLight, wax, eyeball…), nature (grass, snow, windyLeaves…), fabrics, glasses, gems, liquids (ocean, honey…), glowing neons and LEDs, surface effects (lava, hologram, forceField, dissolve, portal…), stylized (toon, unlit, wireframe, shadowCatcher, prototypeGrid…); and, by what wears them, screen effects (rainOnLens, nightVision, crt, depthFog…: the postProcess domain, added to the scene's post-process materials), light functions (windowBlinds, cloudShadows, caustics…: a light's lightFunction) and volumes (smokeVolume, groundMist…: worn by a mesh whose box they fill, under a volumetric fog). With parent, the file is an instance of that material whatever the template. Wear it with material.assign. ${FORMAT_HINT}`,
    input: z.object({
      template: MaterialTemplate.default('default'),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without extension, e.g. "Rock". ${UNNAMED}`),
      folder: z
        .string()
        .optional()
        .describe('Project folder; default the materials role\'s, "Materials"'),
      parent: z.string().optional().describe('Makes an instance of this material file'),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, parent, open }) => {
      if (parent && (await projectFs().stat(normalizePath(parent)))?.kind !== 'file')
        throw new Error(`No material at ${parent}`)
      const { path, asset } = await createMaterialFile({ template, name, folder, parent })
      if (open) family.open(path)
      return { path, asset }
    },
  }),
  defineAction({
    name: 'material.set',
    title: 'actions.material.set',
    description: `Replaces a material file whole with the asset given, validated against the format (one undoable step; save with material.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), asset: MaterialAsset }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, asset }) => ({ ...(await family.replace(path, asset)), asset }),
  }),
  defineAction({
    name: 'material.assign',
    title: 'actions.material.assign',
    description: `Makes a mesh actor wear a material file (a material or an instance, ${MATERIAL_EXTENSION}, of the surface or volume domain: a post-process goes to material.setPostMaterials) in place of its own material, which it keeps for when the file is let go (path null). The mesh follows every edit of the file, saved or not, in the editor, in play and in the exported game. One undoable step of the level.`,
    input: z.object({
      actorId: z.string().min(1),
      path: z.string().min(1).nullable(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ actorId, path }, source) => {
      const actor = useLevelStore.getState().level?.actors.find(one => one.id === actorId)
      if (!actor) throw new Error(`No actor "${actorId}" in the open level`)
      if (actor.kind !== 'mesh')
        throw new Error(`${actor.name} is a ${actor.kind}: only a mesh wears a material file`)
      const chosen = path === null ? null : normalizePath(path)
      if (chosen !== null) {
        if (!isMaterialPath(chosen))
          throw new Error(`A material file is a ${MATERIAL_EXTENSION}: ${chosen}`)
        if ((await projectFs().stat(chosen))?.kind !== 'file')
          throw new Error(`No material at ${chosen}`)
        await family.target(chosen, false)
        if (family.value(chosen).type === 'function')
          throw new Error(
            `${chosen} is a material function: a mesh wears a material or an instance`,
          )
        // Drawn on the image or through a light: on a mesh, the engine would build it as a surface.
        const domain = await wornDomain(chosen)
        if (domain === 'postProcess' || domain === 'lightFunction')
          throw new Error(
            `${chosen} draws in the ${domain} domain: a mesh wears a surface or a volume material${domain === 'postProcess' ? ' (material.setPostMaterials takes it)' : ''}`,
          )
      }
      await runPart('level.updateActor', { id: actorId, patch: { materialFile: chosen } }, source)
      return { actorId, materialFile: chosen }
    },
  }),
  defineAction({
    name: 'material.setPostMaterials',
    title: 'actions.material.setPostMaterials',
    description: `Sets the post-process material files (${MATERIAL_EXTENSION} of the postProcess domain, or instances of one) the open level's image goes through — its Post Process Materials, weighted blendables: [{ path, weight (above 0, at most 1; 1 by default) }]; an empty list takes them all away. Each draws where its blendableLocation says, by its blendablePriority, in the editor's viewport, in play and in the exported game. One undoable step of the level.`,
    input: z.object({
      materials: z.array(
        z.object({ path: z.string().min(1), weight: z.number().gt(0).max(1).default(1) }),
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ materials }, source) => {
      const level = useLevelStore.getState().level
      if (!level) throw new Error('No level is open')
      const chosen = []
      for (const { path, weight } of materials) {
        const at = normalizePath(path)
        if (!isMaterialPath(at))
          throw new Error(`A material file is a ${MATERIAL_EXTENSION}: ${at}`)
        const { file } = await resolveMaterial(at, editorAssets)
        if (file.domain !== 'postProcess')
          throw new Error(
            `${at} draws in the ${file.domain} domain, not on the image (postProcess)`,
          )
        chosen.push({ path: at, weight })
      }
      await runPart(
        'level.updateSettings',
        { post: { ...level.settings.post, materials: chosen } },
        source,
      )
      return { materials: chosen }
    },
  }),
  defineAction({
    name: 'material.extract',
    title: 'actions.material.extract',
    description: `Makes a material file from a mesh: writes a mesh actor's own material to a new material file (translucent when its opacity is under 1) in the materials folder or folder, and makes the actor wear it — so other actors can wear it too, and instances can be made of it. Returns the path. The actor keeps its own material underneath.`,
    input: z.object({
      actorId: z.string().min(1),
      name: z
        .string()
        .min(1)
        .optional()
        .describe("File name without extension; default the actor's name"),
      folder: z.string().optional(),
      open: z.boolean().default(false),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ actorId, name, folder, open }, source) => {
      const actor = useLevelStore.getState().level?.actors.find(one => one.id === actorId)
      if (!actor || actor.kind !== 'mesh')
        throw new Error(`No mesh actor "${actorId}" in the open level`)
      const mesh: ActorOf<'mesh'> = actor
      const path = await extractMaterialFile(mesh.material, { name: name ?? mesh.name, folder })
      await runPart('level.updateActor', { id: actorId, patch: { materialFile: path } }, source)
      if (open) family.open(path)
      return { path, actorId }
    },
  }),
]

const MATERIAL_EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'material.setProperties',
    title: 'actions.material.setProperties',
    description:
      "Sets a material's domain (surface: worn by meshes; lightFunction: worn by a light's lightFunction; postProcess: joined to the image by the level's post.materials (level.updateSettings or material.setPostMaterials), its emissive output the pixel's colour, its sceneTexture nodes the image so far; volume: worn by a mesh, the mesh's box voxelised into the fog's volume, which needs the sky's heightFog.volumetric) and its material properties: blendMode (opaque, masked: cut where the opacity mask is under opacityMaskClipValue, translucent, additive, modulate, alphaComposite: a colour already multiplied by its opacity, alphaHoldout: holds out what lies behind it, reading its opacity alone), twoSided, opacityMaskClipValue, shadingModel (with a graph: defaultLit, unlit, subsurface, clearCoat, cloth… or fromMaterialExpression, where the graph's shadingModel output picks it), and for a post-process material blendableLocation (sceneColorBeforeDof, sceneColorAfterDof, translucencyAfterDof: over the translucency once drawn, ssrInput: on the image the next frame's screen reflections read, sceneColorBeforeBloom, replacingTonemapper: in the place of the tone mapper, reading the linear image and writing the display, sceneColorAfterTonemapping), blendablePriority (lowest drawn first), blendableOutputAlpha (its opacity output mixes it over the image). On an instance, sets its property overrides; null gives a property back to the parent. One undoable step.",
    input: z.object({
      path: PATH,
      domain: MaterialDomain.optional(),
      blendMode: BlendMode.nullable().optional(),
      twoSided: z.boolean().nullable().optional(),
      opacityMaskClipValue: z.number().min(0).max(1).nullable().optional(),
      shadingModel: GraphShadingModel.nullable().optional(),
      blendableLocation: BlendableLocation.nullable().optional(),
      blendablePriority: z.number().int().nullable().optional(),
      blendableOutputAlpha: z.boolean().nullable().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, domain, ...properties }) => {
      const at = await edit(path, held => {
        if (held.type === 'function')
          throw new Error('A function has no material properties: its callers have theirs')
        if (held.type === 'instance') {
          if (domain !== undefined) throw new Error("An instance draws in its parent's domain")
          const overrides: Record<string, unknown> = { ...held.properties }
          for (const [key, value] of Object.entries(properties)) {
            if (value === undefined) continue
            if (value === null) delete overrides[key]
            else overrides[key] = value
          }
          return { ...held, properties: PropertyOverrides.parse(overrides) }
        }
        const next: Record<string, unknown> = { ...held.properties }
        for (const [key, value] of Object.entries(properties))
          if (value !== undefined && value !== null) next[key] = value
        return {
          ...held,
          ...(domain ? { domain } : {}),
          properties: MaterialProperties.parse(next),
        }
      })
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.setSurface',
    title: 'actions.material.setSurface',
    description:
      "Changes a material's base attributes — what it draws with where no graph output replaces them, as a mesh actor's material: kind, shadingModel, color, roughness, metalness, emissive, emissiveIntensity, opacity, maps (map, normalMap, roughnessMap, metalnessMap, aoMap, emissiveMap: image paths), where those maps go on every mesh wearing it (uvMode: stretch, repeat by the metre of the shape, or world for a pattern that continues from one object to the next and keeps its size when one is scaled; tilesPerMetre; uvOffsetU and uvOffsetV, a slide in repeats; uvRotation in degrees), the physical fields… A field set to null is cleared. One undoable step.",
    input: z.object({ path: PATH, patch: z.record(z.string(), z.unknown()) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, patch }) => {
      const at = await editMaterial(path, file => ({
        ...file,
        // The base attributes are flat: `null` takes one away, any other value is written.
        surface: MaterialDesc.parse(mergedInto(file.surface, patch)),
      }))
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.setPreview',
    title: 'actions.material.setPreview',
    description:
      "How the material editor's preview shows the material: shape (sphere, box, cylinder, plane, torusKnot), background (the sky drawn behind it), spin (turns by itself). Stored in the file, as ADS stores its preview. One undoable step.",
    input: z.object({
      path: PATH,
      shape: PreviewShape.optional(),
      background: z.boolean().optional(),
      spin: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ...preview }) => {
      const at = await edit(path, held => ({
        ...held,
        preview: MaterialPreview.parse({ ...held.preview, ...preview }),
      }))
      return { path: at, preview: family.value(at).preview }
    },
  }),
  defineAction({
    name: 'material.setParameter',
    title: 'actions.material.setParameter',
    description:
      "Sets a parameter by name. On an instance, overrides its parent's value (null gives it back to the parent): a number for a scalar, #rrggbb for a colour, an array of exactly the vector's declared length (2 to 4 linear numbers; read the parameter with material.get: its value has the length to give, and changing the width is a graph edit) for a vector, an image path for a texture, true/false for a switch. On a material, sets the parameter's own value (the node's, or the base attribute's). material.get lists the parameters. One undoable step; the scene's meshes follow at once.",
    input: z.object({ path: PATH, name: z.string().min(1), value: ParameterValue.nullable() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, value }) => {
      // Its slider's gesture, kept across the reads before `edit` takes it.
      const gesture = currentEditGesture()
      const at = await family.target(path)
      const held = family.value(at)
      const parameters =
        held.type === 'material'
          ? parametersOf(held)
          : held.type === 'instance'
            ? await instanceParameters(held)
            : []
      const parameter = parameters.find(one => one.name === name)
      if (!parameter)
        throw new Error(
          `No parameter "${name}"; there are ${parameters.map(one => one.name).join(', ') || 'none'}`,
        )
      // A vector keeps the program's length: widening one is a graph edit, not a parameter edit.
      const refused = value === null ? null : refusedValue(parameter, value, parameter.value)
      if (refused) throw new Error(refused)
      const set = (asset: MaterialAsset): MaterialAsset => {
        if (asset.type === 'instance')
          return { ...asset, overrides: withField(asset.overrides, name, value) }
        if (value === null) throw new Error("A material's own parameter cannot be cleared")
        return withOverrides(asMaterial(asset, at), { [name]: value })
      }
      await inEditGesture(gesture, () => edit(at, set))
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.setParent',
    title: 'actions.material.setParent',
    description: `Gives an instance its parent material (a ${MATERIAL_EXTENSION} path; an instance of an instance is allowed, a loop is refused). Overrides the new parent has no parameter for are kept, and drawn once a parameter of that name comes. One undoable step.`,
    input: z.object({ path: PATH, parent: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, parent }) => {
      const at = await family.target(path)
      asInstance(family.value(at), at)
      const chosen = await checkedParent(at, parent)
      await edit(at, held => ({ ...asInstance(held, at), parent: chosen }))
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.describeFunction',
    title: 'actions.material.describeFunction',
    description:
      'Sets what a material function computes, in one sentence: shown where a call is picked. One undoable step.',
    input: z.object({ path: PATH, description: z.string() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, description }) => {
      const at = await edit(path, held => {
        if (held.type !== 'function') throw new Error('Only a material function has a description')
        return { ...held, description }
      })
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.useGraph',
    title: 'actions.material.useGraph',
    description:
      'Gives a material without a node graph a starting graph: its colour, roughness and metalness as three parameters (BaseColor, Roughness, Metallic) wired into the outputs, so it draws as before and its instances can change each one. One undoable step.',
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const table = await loadMaterialNodes()
      const at = await editMaterial(path, file => withStarterGraph(file, table))
      return answer(at)
    },
  }),
  defineAction({
    name: 'material.addNode',
    title: 'actions.material.addNode',
    description:
      "Adds a node of an engine kind (material.nodes lists them, with their properties and inputs) to a material's or a material function's graph at x, y (canvas pixels), on its defaults with props over them; a parameter is named so no other holds its name. texture: the image a texture node reads. functionCall calls the material function `function` (a .mtlx of type function): its pins are the function's functionInput and functionOutput names, wired by name and rank like any node's. functionInput / functionOutput belong to a function's own graph. A material without a graph is first given its starting graph, as material.useGraph gives it, so it draws as before. Returns the new node's id. One undoable step.",
    input: z.object({
      path: PATH,
      kind: z.string().min(1),
      x: z.number().default(0),
      y: z.number().default(0),
      props: z.record(z.string(), NodeProp).optional(),
      texture: z.string().optional(),
      function: z.string().optional().describe('The function a functionCall calls, a .mtlx path'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, kind, x, y, props, texture, function: called }) => {
      const table = await loadMaterialNodes()
      const at = await family.target(path)
      if (
        (kind === FUNCTION_INPUT || kind === FUNCTION_OUTPUT) &&
        family.value(at).type !== 'function'
      )
        throw new Error(`${kind} belongs to a material function's graph`)
      if (kind === FUNCTION_CALL && !called) throw new Error('A functionCall names its function')
      const call = kind === FUNCTION_CALL && called ? await calledFunction(at, called) : null
      const { made } = await graphStep(at, file => {
        const added = addNode(file, table, kind, { x, y }, props, texture)
        if (!call) return added
        return { ...added, file: callFunction(added.file, added.id, call.path, call.pins) }
      })
      return graphAnswer(at, made)
    },
  }),
  defineAction({
    name: 'material.removeNodes',
    title: 'actions.material.removeNodes',
    description:
      "Removes nodes and comment boxes from a material's graph, with every wire into the nodes and every output they fed. A material without a graph is edited as the starting graph the editor draws it as (material.useGraph’s: BaseColor, Roughness and Metallic parameters, ids n1 to n3), which the edit writes. One undoable step.",
    input: z.object({ path: PATH, ids: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ids }) =>
      graphAnswer(await editGraph(path, file => removeNodes(file, ids))),
  }),
  defineAction({
    name: 'material.connect',
    title: 'actions.material.connect',
    description:
      'Wires the output `from.output` (its rank, 0 the whole value) of node `from.node` into `to`: an input of a node ({ node, input }), which lets go of the wire it held, or an output of the graph ({ output: baseColor | metallic | specular | roughness | emissive | opacity | opacityMask | normal | ambientOcclusion | worldPositionOffset | … }, those the domain reads). A wire that would loop is refused. A material without a graph is edited as the starting graph the editor draws it as (material.useGraph’s: BaseColor, Roughness and Metallic parameters, ids n1 to n3), which the edit writes. One undoable step.',
    input: z.object({ path: PATH, from: GraphPin, to: WireEndInput }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, from, to }) => {
      const table = await loadMaterialNodes()
      const end: WireEnd = to
      return graphAnswer(await editGraph(path, file => connect(file, table, from, end)))
    },
  }),
  defineAction({
    name: 'material.disconnect',
    title: 'actions.material.disconnect',
    description:
      'Takes away the wire into `to` — an input of a node ({ node, input }), or an output of the graph ({ output }) — or, given `from` instead ({ node, output: its rank }), every wire leaving that output at once. A material without a graph is edited as the starting graph the editor draws it as (material.useGraph’s: BaseColor, Roughness and Metallic parameters, ids n1 to n3), which the edit writes. One undoable step.',
    input: z
      .object({ path: PATH, to: WireEndInput.optional(), from: GraphPin.optional() })
      .refine(({ to, from }) => (to === undefined) !== (from === undefined), {
        message: 'Give `to` (one wire) or `from` (every wire leaving an output), not both',
      }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, to, from }) => {
      const end: WireEnd | undefined = to
      return graphAnswer(
        await editGraph(path, file =>
          end ? disconnect(file, end) : from ? disconnectFrom(file, from) : file,
        ),
      )
    },
  }),
  defineAction({
    name: 'material.setNode',
    title: 'actions.material.setNode',
    description:
      "Changes a node of a material's or a function's graph: props written over its own (as material.nodes lists them for its kind: a constant's value, a parameter's name and value, a texture coordinate's tiling, a function input's name and value…), texture (the image a texture node reads; null clears it), colorSpace (srgb for colour images, linear for normals and masks), group (a parameter's group), width (a vectorParameter's width, 2, 3 or 4: it is 4 numbers unless set, and its value is fitted to it), function (the function a functionCall calls; given again, its pins are read again from the function). A material without a graph is edited as the starting graph the editor draws it as (material.useGraph’s: BaseColor, Roughness and Metallic parameters, ids n1 to n3), which the edit writes. One undoable step.",
    input: z.object({
      path: PATH,
      id: z.string().min(1),
      props: z.record(z.string(), NodeProp).optional(),
      texture: z.string().nullable().optional(),
      colorSpace: z.enum(['srgb', 'linear']).optional(),
      group: z.string().nullable().optional(),
      width: z
        .number()
        .int()
        .optional()
        .describe(
          `A vectorParameter width: ${VECTOR_WIDTHS.join(', ')} numbers (${VECTOR_MOST} when unset); applies to every vectorParameter of its name, its value is fitted`,
        ),
      function: z.string().optional().describe('The function a functionCall calls, a .mtlx path'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, id, props, texture, colorSpace, group, width, function: called }) => {
      const table = await loadMaterialNodes()
      const target = await family.target(path)
      const call = called ? await calledFunction(target, called) : null
      const at = await editGraph(target, file => {
        const set = setNode(file, table, id, { props, texture, group, width })
        const next = call ? callFunction(set, id, call.path, call.pins) : set
        if (!colorSpace || !next.graph) return next
        return {
          ...next,
          graph: {
            ...next.graph,
            nodes: next.graph.nodes.map(node => (node.id === id ? { ...node, colorSpace } : node)),
          },
        }
      })
      return graphAnswer(at)
    },
  }),
  defineAction({
    name: 'material.moveNodes',
    title: 'actions.material.moveNodes',
    description:
      "Moves nodes and comment boxes of a material's graph on its canvas: { <node or comment id>: { x, y } } in canvas pixels (@result: the material's own node; moving it on a material without a graph first gives it its starting graph, as material.useGraph). One undoable step.",
    input: z.object({
      path: PATH,
      moves: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, moves }) => {
      const at = await editGraph(path, file => moveNodes(file, moves))
      return { path: at, moved: Object.keys(moves) }
    },
  }),
  defineAction({
    name: 'material.alignNodes',
    title: 'actions.material.alignNodes',
    description:
      "Lines up nodes of a material's or a function's graph (@result: the material's own node), measured on the boxes the canvas draws (taller with the node previews shown). how: top, middle, bottom line up their top edges on the highest, their vertical middles on the average middle, their bottom edges on the lowest; left, center, right line up their left edges on the leftmost, their horizontal centres on the average centre, their right edges on the rightmost; distributeH, distributeV keep the first and the last across (down) and lay those between so the gaps between the nodes are equal; straighten moves nodes vertically so the wires joining two of the given nodes run level: the node with the most such wires stays, and from it each node reached moves once, by the average over its wires to the node it was reached from. Every how but distributeH and distributeV needs at least 2 nodes; those two need 3. Comment boxes in ids are left where they stand and count for none. A material without a graph is edited as the starter graph the editor draws it as (ids n1 to n3), which the edit writes. One undoable step, as material.moveNodes; returns the ids moved.",
    input: z.object({ path: PATH, ids: z.array(z.string().min(1)).min(1), how: AlignHow }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ids, how }) => {
      const table = await loadMaterialNodes()
      const at = await family.target(path)
      const held = family.value(at)
      if (held.type === 'instance') throw new Error(`${at} is an instance: it has no graph`)
      const { graph } = shownGraph(held, table)
      const outputs = held.type === 'function' ? null : (table.domains[held.domain] ?? [])
      const { previews } = graphViewOf(useMaterialViews.getState(), at)
      const moves = alignMoves(graph, drawnBoxes(graph, table, outputs, previews), ids, how)
      // Nothing to move writes nothing: no empty ⌘Z, no starter graph for a material without one.
      if (Object.keys(moves).length > 0) await editGraph(at, file => moveNodes(file, moves))
      return { path: at, moved: Object.keys(moves) }
    },
  }),
  defineAction({
    name: 'material.insertReroute',
    title: 'actions.material.insertReroute',
    description:
      "A reroute node: bends the wire into `to` (a node's input { node, input }, or a graph output { output }) through a reroute placed at x, y, which hands on what it reads and costs nothing once built. Returns the reroute's id. One undoable step.",
    input: z.object({ path: PATH, to: WireEndInput, x: z.number(), y: z.number() }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, to, x, y }) => {
      const table = await loadMaterialNodes()
      const end: WireEnd = to
      const { at, made } = await graphStep(path, file => insertReroute(file, table, end, { x, y }))
      return graphAnswer(at, made)
    },
  }),
  defineAction({
    name: 'material.addComment',
    title: 'actions.material.addComment',
    description:
      "A comment box: a titled frame on a material's or a function's canvas at x, y of width × height canvas pixels, drawn under the nodes; dragged on the canvas, it carries the nodes it frames (material.moveNodes moves it alone, by its id). A material without a graph is first given its starting graph, as material.useGraph. Returns its id (c1, c2…). One undoable step.",
    input: z.object({
      path: PATH,
      text: z.string().default(''),
      x: z.number(),
      y: z.number(),
      width: z.number().positive().default(400),
      height: z.number().positive().default(240),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, text, x, y, width, height }) => {
      const { at, made } = await graphStep(path, file =>
        addComment(file, { x, y, width, height }, text),
      )
      return graphAnswer(at, made)
    },
  }),
  defineAction({
    name: 'material.setComment',
    title: 'actions.material.setComment',
    description:
      'Changes a comment box: its text, its frame (x, y, width, height in canvas pixels) or its tint (#rrggbb). One undoable step.',
    input: z.object({
      path: PATH,
      id: z.string().min(1),
      text: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      color: Color.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, id, ...change }) =>
      graphAnswer(await editGraph(path, file => setComment(file, id, defined(change)))),
  }),
  defineAction({
    name: 'material.copyNodes',
    title: 'actions.material.copyNodes',
    description:
      "Copies nodes and comment boxes of a material's or a function's graph to the editor's own clipboard, the one ⌘C and ⌘V use (the system clipboard is left alone), for material.pasteNodes to lay into this graph or another. Returns the clip { nodes, comments }: the wires between the copied nodes kept, the others let go.",
    input: z.object({ path: PATH, ids: z.array(z.string().min(1)).min(1) }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, ids }) => {
      const { at, clip } = await clipOf(path, ids)
      useGraphClipboard.setState({ clip })
      return { path: at, clip }
    },
  }),
  defineAction({
    name: 'material.pasteNodes',
    title: 'actions.material.pasteNodes',
    description:
      "Lays a clip into a graph and picks it, offset by dx, dy canvas pixels from where it was copied, each node and comment under a new id with its own wires kept; a material without a graph is first given its starting graph, as material.useGraph. clip: the one to lay, by default what material.copyNodes or a person's ⌘C last kept. Returns the new ids. One undoable step.",
    input: z.object({
      path: PATH,
      clip: z
        .object({
          nodes: z.array(GraphNodeDoc),
          comments: z.array(GraphComment).default([]),
        })
        .optional(),
      dx: z.number().default(40),
      dy: z.number().default(40),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, clip, dx, dy }) => {
      const laid = clip ?? useGraphClipboard.getState().clip
      if (!laid) throw new Error('Nothing copied yet: material.copyNodes')
      return clipLaid(path, laid, dx, dy)
    },
  }),
  defineAction({
    name: 'material.duplicateNodes',
    title: 'actions.material.duplicateNodes',
    description:
      "Lays a copy of nodes and comment boxes of a material's or a function's graph beside them, dx, dy canvas pixels away, and picks it: material.copyNodes then material.pasteNodes in one step, the wires between them kept, the clipboard left as it is. Returns the new ids. One undoable step.",
    input: z.object({
      path: PATH,
      ids: z.array(z.string().min(1)).min(1),
      dx: z.number().default(40),
      dy: z.number().default(40),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ids, dx, dy }) => {
      const { at, clip } = await clipOf(path, ids)
      return clipLaid(at, clip, dx, dy)
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes a material to its ${MATERIAL_EXTENSION} (MaterialX: the standard part other applications read, the editor's state in its studio attribute). Refused, with the reason, when the file came from elsewhere holding more than the editor writes back.`,
    undo: 'Undoes the last edit of a material (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of a material.',
  }),
]

export const MATERIAL_ACTIONS: ActionDef[] = [
  ...MATERIAL_READ_ACTIONS,
  ...MATERIAL_FILE_ACTIONS,
  ...MATERIAL_EDIT_ACTIONS,
]
