import { z } from 'zod'

/**
 * The level's world layers: terrains (`relief`) and prop scatters (`scatter`), in AI Desktop
 * Studio's own shape (`SceneWorld.layers`, `shared/domain/sceneModel.ts` and `scatter.ts` there),
 * so a terrain moves between the desktop studio and the web editor unchanged. Only one thing
 * differs, and it is the editor's way of naming every file: an `assetId` here is a project path
 * (`Terrain/…/height.exr`), where the studio names an asset of its library.
 *
 * A terrain is a heightmap file (OpenEXR float32, the base) plus edit layers that hold packed
 * deltas per chunk (base64 of float32, never JSON floats), an optional mask per edit, up to four
 * ground materials and the RGBA picture that weighs them. Units: metres.
 */

/** A file the layer reads: a project path, `Terrain/Hills/height.exr`. */
export const TextureRef = z.object({
  assetId: z.string().min(1).describe('A project path, e.g. Terrain/Hills/height.exr'),
})
export type TextureRef = z.infer<typeof TextureRef>

/** One chunk's deltas as the file holds them: base64 of sparse or dense float32. */
export const PackedReliefChunk = z.object({
  column: z.number().int(),
  row: z.number().int(),
  payload: z.string(),
})
export type PackedReliefChunk = z.infer<typeof PackedReliefChunk>

export const ReliefSculpt = z.object({ chunks: z.array(PackedReliefChunk).readonly() })
export type ReliefSculpt = z.infer<typeof ReliefSculpt>

/**
 * Per-texel weight on an overlay. Absent mask = 1 everywhere. Painted missing chunks = 0
 * (paint-in). Height and slope are procedural on the incoming unmasked combined of the others.
 */
export const ReliefMask = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('painted'), weights: ReliefSculpt }),
  z.object({ kind: z.literal('height'), min: z.number(), max: z.number() }),
  z.object({ kind: z.literal('slope'), min: z.number(), max: z.number() }),
])
export type ReliefMask = z.infer<typeof ReliefMask>

/** What a terrain padlock holds: the sculpt and the placement freeze apart. */
export const TerrainLocks = z.object({ sculpt: z.boolean(), placement: z.boolean() })
export type TerrainLocks = z.infer<typeof TerrainLocks>

/** One named overlay on a terrain (an edit layer). */
export const TerrainEditLayer = z.object({
  id: z.string().min(1),
  name: z.string(),
  enabled: z.boolean(),
  locked: z.boolean(),
  /** Signed blend weight. 1 = deltas as stored; 0 = none; negative subtracts. */
  alpha: z.number(),
  sculpt: ReliefSculpt.optional(),
  mask: ReliefMask.optional(),
})
export type TerrainEditLayer = z.infer<typeof TerrainEditLayer>

export const GroundMaterialChannel = z.enum(['r', 'g', 'b', 'a'])
export type GroundMaterialChannel = z.infer<typeof GroundMaterialChannel>
export const GROUND_MATERIAL_CHANNELS: readonly GroundMaterialChannel[] =
  GroundMaterialChannel.options

/** One appearance layer addressed by a channel of the terrain's shared weight picture. */
export const GroundMaterialLayer = z.object({
  albedo: TextureRef,
  normal: TextureRef.nullable(),
  channel: GroundMaterialChannel,
})
export type GroundMaterialLayer = z.infer<typeof GroundMaterialLayer>

export const XZ = z.object({ x: z.number(), z: z.number() })
export const Size = z.object({ x: z.number().positive(), z: z.number().positive() })
/** A spot on the ground as the brush actions take it. */
export const Point = z.tuple([z.number(), z.number()]).describe('World [x, z] in metres')
export const BrushPath = z
  .array(Point)
  .min(1)
  .max(5000)
  .describe('The path the brush follows; dabs are laid every quarter radius along it')

/**
 * A patch of the world's surface. Several reliefs are distinct spatial zones, never blended with
 * each other; the earlier one wins where two overlap.
 */
export const ReliefLayer = z.object({
  kind: z.literal('relief'),
  id: z.string().min(1),
  name: z.string(),
  enabled: z.boolean(),
  locked: TerrainLocks,
  /** OpenEXR float32, first channel. Texel size lives on the file. */
  heightmap: TextureRef,
  /** World position of the min corner (smallest x and z). */
  origin: XZ,
  /** Width (x) and depth (z) in metres. */
  size: Size,
  /** World Y that sample 0 and sample 1 map to. */
  elevation: z.object({ min: z.number(), max: z.number() }),
  /** Samples per chunk side (64 or 128). */
  grain: z.number().int().min(1),
  edits: z.array(TerrainEditLayer).readonly(),
  /** Up to four appearances, each addressed by one channel of `groundWeights`. */
  groundMaterials: z.array(GroundMaterialLayer).max(4).readonly(),
  /** Shared RGBA weights picture (PNG). Null keeps the single-material path. */
  groundWeights: TextureRef.nullable(),
})
export type ReliefLayer = z.infer<typeof ReliefLayer>

/** One prop a scatter layer may draw: a compiled model's `manifest.json`, and its draw chance. */
export const ScatterAsset = z.object({ assetId: z.string().min(1), weight: z.number().min(0) })
export type ScatterAsset = z.infer<typeof ScatterAsset>

export const ScatterFollowRelief = z.enum(['none', 'brush', 'layer'])
export type ScatterFollowRelief = z.infer<typeof ScatterFollowRelief>

export const ScatterCategory = z.enum(['props', 'grass'])
export type ScatterCategory = z.infer<typeof ScatterCategory>

/** Placement rules for one scatter layer (`DEFAULT_SCATTER_RULES` in `shared/domain/scatter`). */
export const ScatterRules = z.object({
  /** Accepted points per square metre, before spacing and the mask thin them. */
  density: z.number(),
  /** Grid step in metres. */
  spacing: z.number(),
  minScale: z.number(),
  maxScale: z.number(),
  randomRotation: z.boolean(),
  /** Extra tilt in degrees, on top of slope alignment. */
  randomTilt: z.number(),
  /** 0 = world-up, 100 = terrain normal. */
  slopeAlign: z.number(),
  altitudeMin: z.number(),
  altitudeMax: z.number(),
  slopeMin: z.number(),
  slopeMax: z.number(),
  waterDistance: z.number().optional(),
  roadDistance: z.number().optional(),
})
export type ScatterRules = z.infer<typeof ScatterRules>

const ScatterBase = z.object({
  kind: z.literal('scatter'),
  id: z.string().min(1),
  name: z.string(),
  enabled: z.boolean(),
  locked: z.boolean(),
  assets: z.array(ScatterAsset).readonly(),
  mask: ReliefMask.optional(),
  seed: z.number(),
  rules: ScatterRules,
  followRelief: ScatterFollowRelief,
  origin: XZ,
  size: Size,
  grain: z.number().int().min(1),
})

/** One category per scatter layer keeps collision and density unambiguous: grass never collides. */
export const ScatterLayer = z.union([
  ScatterBase.extend({ category: z.literal('props'), collision: z.boolean() }),
  ScatterBase.extend({ category: z.literal('grass'), collision: z.literal(false) }),
])
export type ScatterLayer = z.infer<typeof ScatterLayer>

export const WorldLayer = z.union([ReliefLayer, ScatterLayer])
export type WorldLayer = z.infer<typeof WorldLayer>

/** The half of a level that belongs to no actor: its surface layers, in drawing order. */
export const LevelWorld = z.object({ layers: z.array(WorldLayer).readonly() })
export type LevelWorld = z.infer<typeof LevelWorld>
