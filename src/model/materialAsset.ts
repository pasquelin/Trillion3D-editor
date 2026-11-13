import { z } from 'zod'
import { defined } from '@shared/guards'
import { MaterialDesc } from './level'

/** How a texture node reads its image: colour (sRGB) or plain values. */
export const TextureColorSpace = z.enum(['srgb', 'linear'])
export type TextureColorSpace = z.infer<typeof TextureColorSpace>

/**
 * The Material and Material Instance assets, as one file of the project each: a `.mtlx`
 * (MaterialX 1.39, AI Desktop Studio's material format) whose standard part other applications
 * read, and whose editor state — this — rides verbatim in the studio's attribute
 * (`materialMtlx.ts`).
 *
 * - A **material** holds its domain, its material properties (blend mode, two sided, mask
 *   clip), its base attributes (`surface`, the inline material of an actor) and, optionally, a node
 *   graph the engine compiles (`graph`): its outputs then replace the attributes they stand for.
 * - An **instance** names a parent (a material or another instance) and overrides the parameters
 *   it exposes (`materialParameters.ts`), and some of its properties.
 */

export const MATERIAL_EXTENSION = '.mtlx'

export const isMaterialPath = (path: string): boolean =>
  path.toLowerCase().endsWith(MATERIAL_EXTENSION)

/**
 * The material domains the editor draws: a surface worn by a mesh, and a light function worn by a
 * light. The engine also has the volume and post-process domains, which nothing in a scene wears
 * yet (the materials audit in `docs/fr/`).
 */
export const MaterialDomain = z.enum(['surface', 'lightFunction', 'postProcess', 'volume'])
export const MATERIAL_DOMAINS = MaterialDomain.options
export type MaterialDomain = z.infer<typeof MaterialDomain>

/**
 * The blend modes as the engine draws them: opaque, masked (cut where the opacity mask is
 * under the clip value), translucent (mixed by opacity), additive, modulate (multiplies what is
 * behind), alphaComposite (a colour already multiplied by its opacity) and alphaHoldout (holds out
 * what lies behind, its opacity alone read).
 */
export const BlendMode = z.enum([
  'opaque',
  'masked',
  'translucent',
  'additive',
  'modulate',
  'alphaComposite',
  'alphaHoldout',
])
export const BLEND_MODES = BlendMode.options
export type BlendMode = z.infer<typeof BlendMode>

/** The default opacity mask clip value, the engine's own for a graph's mask. */
export const MASK_CLIP_DEFAULT = 0.3333

/**
 * The shading model of a material with a graph, by the engine's names: one model for every
 * pixel, or `fromMaterialExpression` — the graph's `shadingModel` output picks it, pixel by pixel.
 */
export const GraphShadingModel = z.enum([
  'defaultLit',
  'unlit',
  'subsurface',
  'preintegratedSkin',
  'clearCoat',
  'subsurfaceProfile',
  'twoSidedFoliage',
  'hair',
  'cloth',
  'eye',
  'singleLayerWater',
  'thinTranslucent',
  'fromMaterialExpression',
])
export const GRAPH_SHADING_MODELS = GraphShadingModel.options
export type GraphShadingModel = z.infer<typeof GraphShadingModel>

/**
 * Where a post-process material joins the image (its Location), in the engine's order: before or
 * after the depth of field, over the translucency after it, on the image the screen reflections
 * read, before the bloom, in the place of the tone mapping, after it.
 */
export const BlendableLocation = z.enum([
  'sceneColorBeforeDof',
  'sceneColorAfterDof',
  'translucencyAfterDof',
  'ssrInput',
  'sceneColorBeforeBloom',
  'replacingTonemapper',
  'sceneColorAfterTonemapping',
])
export const BLENDABLE_LOCATIONS = BlendableLocation.options

export const MaterialProperties = z.object({
  blendMode: BlendMode.default('opaque'),
  twoSided: z.boolean().default(false).describe('Draws both faces of each triangle'),
  opacityMaskClipValue: z
    .number()
    .min(0)
    .max(1)
    .default(MASK_CLIP_DEFAULT)
    .describe('Masked: the opacity under which a pixel is cut'),
  shadingModel: GraphShadingModel.default('defaultLit').describe(
    "With a graph: the model every pixel is lit by, or fromMaterialExpression (the graph's shadingModel output picks it)",
  ),
  blendableLocation: BlendableLocation.default('sceneColorAfterTonemapping').describe(
    'Post process: where the material joins the image',
  ),
  blendablePriority: z
    .number()
    .int()
    .default(0)
    .describe('Post process: materials of one location are drawn lowest priority first'),
  blendableOutputAlpha: z
    .boolean()
    .default(false)
    .describe('Post process: the opacity output mixes the material over the image'),
})
export type MaterialProperties = z.infer<typeof MaterialProperties>

/** An instance's property overrides: none set is none overridden, so no field has a default. */
export const PropertyOverrides = z.object({
  blendMode: BlendMode.optional(),
  twoSided: z.boolean().optional(),
  opacityMaskClipValue: z.number().min(0).max(1).optional(),
  shadingModel: GraphShadingModel.optional(),
  blendableLocation: BlendableLocation.optional(),
  blendablePriority: z.number().int().optional(),
  blendableOutputAlpha: z.boolean().optional(),
})

/** A value a node keeps beside its wires, as the engine's `NodeProp`. */
export const NodeProp = z.union([z.number(), z.boolean(), z.string(), z.array(z.number())])
export type NodeProp = z.infer<typeof NodeProp>

/** A wire's source: the output `output` (its rank in the node's outputs) of the node `node`. */
export const GraphPin = z.object({
  node: z.string().min(1),
  output: z.number().int().min(0).default(0),
})
export type GraphPin = z.infer<typeof GraphPin>

/**
 * The editor's own node kinds, resolved before the engine sees the graph: the Static Switch
 * Parameter picks one of its two inputs when the material is built, so an instance can switch a
 * whole branch off.
 */
export const STATIC_SWITCH = 'staticSwitch'

/** The reroute node: a bend in a wire, which hands on what its one input reads. */
export const REROUTE = 'reroute'

/**
 * The material functions, which the editor flattens into the graph that calls them before the
 * engine sees it (`materialFunctions.ts`): a function's inputs and outputs, and the node that calls
 * a function file.
 */
export const FUNCTION_INPUT = 'functionInput'
export const FUNCTION_OUTPUT = 'functionOutput'
export const FUNCTION_CALL = 'functionCall'

const ImagePath = z.string().describe('A project path to an image (`Images/...`)')

/** A vector parameter is this many numbers wide at least, and at most (its default). */
export const VECTOR_FEWEST = 2
export const VECTOR_MOST = 4
/** The widths a vector parameter may have: 2, 3 or 4. */
export const VECTOR_WIDTHS: readonly number[] = Array.from(
  { length: VECTOR_MOST - VECTOR_FEWEST + 1 },
  (_, at) => VECTOR_FEWEST + at,
)

export const GraphNodeDoc = z.object({
  id: z.string().min(1),
  /** An engine node kind (`public/engine/material-graph.json`) or `staticSwitch`. */
  kind: z.string().min(1),
  /** Where the node sits on the graph's canvas, in canvas pixels. */
  x: z.number(),
  y: z.number(),
  props: z.record(z.string(), NodeProp).default({}),
  inputs: z.record(z.string(), GraphPin).default({}),
  /** The image a texture node reads (`textureSample`, `textureObject`, `textureParameter`). */
  texture: ImagePath.optional(),
  /** How a texture node reads its image (Read as): colour (sRGB) or plain values. */
  colorSpace: TextureColorSpace.optional(),
  /** The parameter's Group: where the parameter is listed in Details and in an instance. */
  group: z.string().optional(),
  /**
   * A vector parameter's width when it is not four numbers (a vec2 or a vec3): absent means 4, as
   * every file written before it meant, whatever its value held. The value is fitted to it.
   */
  width: z.number().int().min(VECTOR_FEWEST).lt(VECTOR_MOST).optional(),
  /** A function call's function, a `.mtlx` project path. */
  function: z.string().optional(),
  /** A function call's pins as its function last named them, for the canvas to draw. */
  pins: z.object({ inputs: z.array(z.string()), outputs: z.array(z.string()) }).optional(),
})
export type GraphNodeDoc = z.infer<typeof GraphNodeDoc>

/** A comment box: a titled frame on the canvas; moving it moves the nodes inside. */
export const GraphComment = z.object({
  id: z.string().min(1),
  text: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  /** Its tint, `#rrggbb`. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
})
export type GraphComment = z.infer<typeof GraphComment>

export const MaterialGraphDoc = z.object({
  nodes: z.array(GraphNodeDoc),
  /** The canvas's comment boxes, drawn under the nodes. */
  comments: z.array(GraphComment).optional(),
  /** The graph's outputs (`baseColor`, `roughness`…), each wired to a node's output. */
  outputs: z.record(z.string(), GraphPin).default({}),
  /** Where the material's own node (its outputs) stands on the canvas; right of the graph unset. */
  result: z.object({ x: z.number(), y: z.number() }).optional(),
})
export type MaterialGraphDoc = z.infer<typeof MaterialGraphDoc>

/** ADS's preview shapes: a sphere reads lighting, a plane reads tiling. */
export const PreviewShape = z.enum(['sphere', 'box', 'cylinder', 'plane', 'torusKnot'])
export const PREVIEW_SHAPES = PreviewShape.options
export type PreviewShape = z.infer<typeof PreviewShape>

export const MaterialPreview = z.object({
  shape: PreviewShape.default('sphere'),
  /** ADS's `showBackground`: the sky drawn behind the subject, not only lighting it. */
  background: z.boolean().default(true),
  /** ADS's `autoSpin`. */
  spin: z.boolean().default(false),
})
export type MaterialPreview = z.infer<typeof MaterialPreview>

export const DEFAULT_PREVIEW: MaterialPreview = { shape: 'sphere', background: true, spin: false }

/** A parameter's value: a number, a colour (`#rrggbb`), a vector, an image path or a switch. */
export const ParameterValue = z.union([z.number(), z.boolean(), z.string(), z.array(z.number())])
export type ParameterValue = z.infer<typeof ParameterValue>

export const MaterialFile = z.object({
  type: z.literal('material'),
  version: z.literal(1),
  domain: MaterialDomain.default('surface'),
  properties: MaterialProperties.default(MaterialProperties.parse({})),
  /** The attributes the material is made of where no graph output replaces them. */
  surface: MaterialDesc,
  graph: MaterialGraphDoc.optional(),
  preview: MaterialPreview.default(DEFAULT_PREVIEW),
})
export type MaterialFile = z.infer<typeof MaterialFile>

export const MaterialInstanceFile = z.object({
  type: z.literal('instance'),
  version: z.literal(1),
  /** The material (or instance) whose parameters this one overrides, a `.mtlx` project path. */
  parent: z.string(),
  /** The parameters overridden, by name; the others keep the parent's value. */
  overrides: z.record(z.string(), ParameterValue).default({}),
  /** The base properties overridden, the others the parent's. */
  properties: PropertyOverrides.default({}),
  preview: MaterialPreview.default(DEFAULT_PREVIEW),
})
export type MaterialInstanceFile = z.infer<typeof MaterialInstanceFile>

/**
 * A material function: a graph whose `functionInput` nodes are the pins a call feeds and
 * whose `functionOutput` nodes the pins a call gives, used by a material's `functionCall` node.
 */
export const MaterialFunctionFile = z.object({
  type: z.literal('function'),
  version: z.literal(1),
  /** What the function computes, shown where it is picked. */
  description: z.string().default(''),
  graph: MaterialGraphDoc,
  preview: MaterialPreview.default(DEFAULT_PREVIEW),
})
export type MaterialFunctionFile = z.infer<typeof MaterialFunctionFile>

export const MaterialAsset = z.discriminatedUnion('type', [
  MaterialFile,
  MaterialInstanceFile,
  MaterialFunctionFile,
])
export type MaterialAsset = z.infer<typeof MaterialAsset>

/** The base attributes a new material starts on: the editor's default actor material. */
export const DEFAULT_SURFACE: MaterialDesc = {
  kind: 'standard',
  color: '#b4b4b4',
  roughness: 0.5,
  metalness: 0,
}

export function newMaterial(surface: MaterialDesc = DEFAULT_SURFACE): MaterialFile {
  return MaterialFile.parse({ type: 'material', version: 1, surface })
}

/** A new function's starting point: one input wired to one output. */
export function newFunction(): MaterialFunctionFile {
  return MaterialFunctionFile.parse({
    type: 'function',
    version: 1,
    graph: {
      nodes: [
        { id: 'n1', kind: FUNCTION_INPUT, x: 40, y: 40, props: { name: 'In', value: [0, 0, 0] } },
        {
          id: 'n2',
          kind: FUNCTION_OUTPUT,
          x: 320,
          y: 40,
          props: { name: 'Out' },
          inputs: { input: { node: 'n1', output: 0 } },
        },
      ],
      outputs: {},
    },
  })
}

export function newInstance(parent: string): MaterialInstanceFile {
  return MaterialInstanceFile.parse({ type: 'instance', version: 1, parent })
}

/** The properties an instance draws with: the parent's, under its own overrides. */
export function propertiesOver(
  parent: MaterialProperties,
  overrides: Partial<MaterialProperties>,
): MaterialProperties {
  return { ...parent, ...defined(overrides) }
}
