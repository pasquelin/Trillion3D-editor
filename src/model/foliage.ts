import { z } from 'zod'
import { CurvePoint } from './curve'
import { GroundMaterialChannel, PackedReliefChunk, Size, XZ } from './world'

/**
 * The level's foliage: the Foliage mode, which AI Desktop Studio does not have. A foliage type is
 * one compiled model and the rules a brush places it by; its instances are the ones painted,
 * packed per 32 m cell as base64 of float32 (never JSON floats), so a stroke rewrites only the
 * cells it touched. A procedural volume fills a box by an ecosystem simulation; what it placed is
 * kept with the types' instances, tagged with the volume, so Resimulate replaces only its own.
 *
 * Units are metres, not centimetres; a density stays the usual count per 10 m × 10 m, so a
 * familiar density number means the same here. Kept beside `world.layers`, never in it: AI
 * Desktop Studio reads `layers` only, so a scene with foliage still opens there.
 */

/** A closed range. */
export const Interval = z.object({ min: z.number(), max: z.number() })
export type Interval = z.infer<typeof Interval>

/** The two keys a new `scaleCurve` holds: (0, 0) and (1, 1). */
const RISING_CURVE: readonly CurvePoint[] = Object.freeze([
  Object.freeze({ t: 0, value: 0 }),
  Object.freeze({ t: 1, value: 1 }),
])

/** The two keys a new density falloff curve holds: (0, 1) and (1, 0). */
export const FALLING_CURVE: readonly CurvePoint[] = Object.freeze([
  Object.freeze({ t: 0, value: 1 }),
  Object.freeze({ t: 1, value: 0 }),
])

/**
 * The density falloff: with the curve on, an instance is kept with the probability the curve
 * gives at its distance from the volume's centre over the volume's largest half-extent.
 */
export const DensityFalloff = z.object({
  useCurve: z.boolean(),
  curve: z.array(CurvePoint).min(2).readonly(),
})
export type DensityFalloff = z.infer<typeof DensityFalloff>

export const NO_FALLOFF: DensityFalloff = Object.freeze({ useCurve: false, curve: FALLING_CURVE })

/** How the three scales are drawn: one for all axes, or some of them apart. */
export const FoliageScaling = z.enum(['uniform', 'free', 'lockXY', 'lockXZ', 'lockYZ'])
export type FoliageScaling = z.infer<typeof FoliageScaling>

/**
 * Painting: how densely the brush lays a type down. A field added after the first scenes were saved
 * carries its default, so those scenes still open.
 */
export const FoliagePainting = z.object({
  /** Instances per 10 m × 10 m. */
  density: z.number().min(0),
  /** Least distance between two instances of this type, in metres; 0 = none. */
  radius: z.number().min(0),
  scaling: FoliageScaling,
  scaleX: Interval,
  scaleY: Interval,
  scaleZ: Interval,
  /** What Reapply multiplies the instances under the brush by. */
  densityAdjustmentFactor: z.number().min(0).max(1000).default(1),
})
export type FoliagePainting = z.infer<typeof FoliagePainting>

/** Placement: where an instance may stand and how it is turned. Degrees, metres. */
export const FoliagePlacement = z.object({
  /** Along the instance's own up, after alignment. */
  zOffset: Interval,
  alignToNormal: z.boolean(),
  /** Most tilt from vertical the alignment gives; 0 = no limit. */
  alignMaxAngle: z.number().min(0).max(359),
  randomYaw: z.boolean(),
  randomPitchAngle: z.number().min(0).max(359),
  groundSlopeAngle: Interval,
  height: Interval,
  /** The allowed layers: only where one of them is painted. */
  landscapeLayers: z.array(GroundMaterialChannel).readonly(),
  minimumLayerWeight: z.number().min(0).max(1),
  /** The excluded layers: never where one of them is painted. */
  exclusionLandscapeLayers: z.array(GroundMaterialChannel).readonly(),
  /** Refuse a spot where the instance's box would sink into a scene mesh or hang over a ledge. */
  collisionWithWorld: z.boolean().default(false),
  /** The share of the model's box that test uses, per axis (x, y and z, z up). */
  collisionScale: z
    .object({ x: z.number().min(0), y: z.number().min(0), z: z.number().min(0) })
    .default({ x: 0.9, y: 0.9, z: 0.9 }),
  /** Average Normal: the ground's normal averaged over traces round the model's foot. */
  averageNormal: z.boolean().default(false),
  /** Only the traces that meet the surface first hit count. */
  averageNormalSingleComponent: z.boolean().default(true),
  /** The traces added to the first one. */
  averageNormalSampleCount: z.number().int().min(0).max(1000).default(10),
})
export type FoliagePlacement = z.infer<typeof FoliagePlacement>

/** Instance Settings: how far instances are drawn, and whether the quality thins them. */
export const FoliageInstanceSettings = z.object({
  /** Metres from the camera where instances start thinning and where none is drawn; 0 = never. */
  cullDistance: Interval,
  /** Density by Quality: thinned with the quality (`foliage.DensityScale`). */
  enableDensityScaling: z.boolean().default(false),
})
export type FoliageInstanceSettings = z.infer<typeof FoliageInstanceSettings>

/** Procedural: how a volume grows a type — collision, clustering, growth. Metres. */
export const FoliageProcedural = z.object({
  collisionRadius: z.number().min(0),
  shadeRadius: z.number().min(0),
  numSteps: z.number().int().min(0).max(100),
  /** Seeds per 10 m, squared per 10 m × 10 m. */
  initialSeedDensity: z.number().min(0),
  averageSpreadDistance: z.number().min(0),
  spreadVariance: z.number().min(0),
  seedsPerStep: z.number().int().min(0).max(100),
  distributionSeed: z.number().int(),
  maxInitialSeedOffset: z.number().min(0),
  canGrowInShade: z.boolean(),
  spawnsInShade: z.boolean(),
  maxInitialAge: z.number().min(0),
  maxAge: z.number().min(0),
  overlapPriority: z.number(),
  proceduralScale: Interval,
  /** The scale's share of `proceduralScale` by the plant's age over Max Age. */
  scaleCurve: z.array(CurvePoint).min(2).readonly().default(RISING_CURVE),
  /** `DensityFalloff`: fewer instances towards a volume's edge. */
  densityFalloff: DensityFalloff.default(NO_FALLOFF),
})
export type FoliageProcedural = z.infer<typeof FoliageProcedural>

/** One cell of instances: `FOLIAGE_STRIDE` floats each (see `foliageInstances.ts`). */
export const FoliageInstances = z.object({ chunks: z.array(PackedReliefChunk).readonly() })
export type FoliageInstances = z.infer<typeof FoliageInstances>

export const FoliageType = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** Drawn in the viewport and the game. */
  enabled: z.boolean(),
  /** Every tool leaves it alone. */
  locked: z.boolean(),
  /**
   * The compiled model each instance draws: its `manifest.json`; empty for none yet, which
   * nothing paints.
   */
  mesh: z.string(),
  /**
   * The FoliageType asset (`.foliage.json`) whose settings it shares with other scenes; absent, its
   * settings are the scene's own (`foliageAsset.ts`).
   */
  asset: z.string().optional(),
  painting: FoliagePainting,
  placement: FoliagePlacement,
  instance: FoliageInstanceSettings,
  procedural: FoliageProcedural,
  instances: FoliageInstances,
})
export type FoliageType = z.infer<typeof FoliageType>

/** What a procedural volume may grow on. */
export const ProceduralSurfaces = z.object({ landscape: z.boolean(), staticMesh: z.boolean() })

/** A procedural foliage volume and how it grows: a box on the ground, filled on demand. */
export const FoliageVolume = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** The number its instances are tagged with in the types' cells; unique in the level. */
  tag: z.number().int().min(1),
  /** Min corner and extent on the ground, metres. */
  origin: XZ,
  size: Size,
  /** What every simulation of the volume starts from: the same seed grows the same plants. */
  seed: z.number().int(),
  /** The side of one simulation tile, metres. */
  tileSize: z.number().positive(),
  /** The foliage types it simulates. */
  types: z.array(z.string()).readonly(),
  surfaces: ProceduralSurfaces,
})
export type FoliageVolume = z.infer<typeof FoliageVolume>

/**
 * A blocking volume: a box on the ground where a procedural volume grows nothing,
 * or, with its falloff curve on, keeps each plant with the curve's probability at its distance
 * from the box's centre.
 */
export const FoliageBlockingVolume = z.object({
  id: z.string().min(1),
  name: z.string(),
  origin: XZ,
  size: Size,
  /** The procedural volume it blocks; null (the field left empty) blocks every one. */
  volume: z.string().nullable(),
  densityFalloff: DensityFalloff,
})
export type FoliageBlockingVolume = z.infer<typeof FoliageBlockingVolume>

/**
 * One mesh of a grass type: how dense it grows where its layer is
 * painted, how it is spread, sized and turned, and how far it shows.
 */
export const GrassVariety = z.object({
  /** A compiled model's `manifest.json`. */
  mesh: z.string().min(1),
  /** Instances per 10 m × 10 m where the layer is fully painted. */
  density: z.number().min(0),
  /** A jittered grid rather than a random scatter. */
  useGrid: z.boolean(),
  /** How far a grid point may stray from its place, 0 to 1. */
  placementJitter: z.number().min(0).max(1),
  /** Metres from the eye where it thins out and where it ends. */
  cullDistance: Interval,
  scaling: FoliageScaling,
  scaleX: Interval,
  scaleY: Interval,
  scaleZ: Interval,
  randomRotation: z.boolean(),
  alignToSurface: z.boolean(),
})
export type GrassVariety = z.infer<typeof GrassVariety>

/**
 * A grass type wired to a paint layer: grown again near the eye wherever the terrains' layer is
 * painted, never stored.
 */
export const GrassType = z.object({
  id: z.string().min(1),
  name: z.string(),
  enabled: z.boolean(),
  /** The paint layer it grows on: a channel of the terrains' weights picture. */
  layer: GroundMaterialChannel,
  varieties: z.array(GrassVariety).readonly(),
  /** Density by Quality, on for grass: thinned with the quality (`grass.DensityScale`). */
  enableDensityScaling: z.boolean().default(true),
})
export type GrassType = z.infer<typeof GrassType>

/** What a level holds of foliage: its painted foliage types and its procedural volumes. */
export const LevelFoliage = z.object({
  types: z.array(FoliageType).readonly(),
  volumes: z.array(FoliageVolume).readonly(),
  /** The grass of the terrains' paint layers. */
  grass: z.array(GrassType).readonly().optional(),
  /** Where the procedural volumes grow nothing, or less. */
  blockingVolumes: z.array(FoliageBlockingVolume).readonly().optional(),
})
export type LevelFoliage = z.infer<typeof LevelFoliage>
