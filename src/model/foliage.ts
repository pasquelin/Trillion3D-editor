import { z } from 'zod'
// The engine's published defaults (`terrain.grassBladeDefaults`), read from their own light file:
// a schema's defaults are known before the engine loads. Its types are the engine's declarations
// (`tsconfig.json`), so the type check reads none of the engine's code behind it.
import {
  GRASS_BLADE_DEFAULTS,
  GRASS_MODEL_DEFAULTS,
  GRASS_TRAMPLE_MOST_SECONDS,
} from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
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

/** The engine's frozen ranges and colours, copied into the tuples a scene holds. */
export const pair = ([low, high]: readonly [number, number]): [number, number] => [low, high]
const rgb = ([r, g, b]: readonly [number, number, number]): [number, number, number] => [r, g, b]

/** The engine's defaults of a variety of blades (`terrain.grassBladeDefaults`). */
const BLADE = GRASS_BLADE_DEFAULTS.blades

/** A share from 0 to 1. */
const Unit = z.number().min(0).max(1)
/** Seconds from 0 to the most a wake in the grass lasts, the engine's bound. */
const TrampleSeconds = z.number().min(0).max(GRASS_TRAMPLE_MOST_SECONDS)
/** Metres, a finite number 0 or more. */
const Metres = z.number().min(0)
/** Two numbers, the first not above the second, as the engine's grass takes a range. */
const Span = z
  .tuple([z.number(), z.number()])
  .refine(([low, high]) => low <= high, 'the first is not above the second')
/** Two numbers 0 or more, the first not above the second: a size drawn within. */
const SizeSpan = z
  .tuple([Metres, Metres])
  .refine(([low, high]) => low <= high, 'the first is not above the second')
/** A linear red, green and blue, each from 0 to 1. */
const LinearColor = z.tuple([Unit, Unit, Unit])

/** The most copies per 100 m² the engine grows (`terrain.grass`, a variety of copies). */
export const COPIES_DENSITY_MAX = 1000

/**
 * One mesh of a grass type: how dense it grows where its layer is
 * painted, how it is spread, sized and turned, and how far it shows. `kind` is `model`, which a
 * scene written before the blades leaves out.
 */
export const GrassModelVariety = z.object({
  kind: z.literal('model').default('model'),
  /** A compiled model's `manifest.json`. */
  mesh: z.string().min(1),
  /** Instances per 10 m × 10 m where the layer is fully painted, up to the engine's most. An older
   *  scene's above it is read at it, as the engine would grow it, rather than refused. */
  density: z
    .number()
    .min(0)
    .transform(density => Math.min(density, COPIES_DENSITY_MAX)),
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
  /** The layer weights a copy grows at: above the first, up to the second. */
  allowedDensityRange: Span.default(() => pair(GRASS_MODEL_DEFAULTS.allowedDensityRange)),
  /** Whether its copies cast shadows. */
  castShadow: z.boolean().default(GRASS_MODEL_DEFAULTS.castShadow),
})
export type GrassModelVariety = z.infer<typeof GrassModelVariety>

/**
 * The blades the engine's GPU draws where the layer is painted (`terrain.grass`, a variety's
 * `blades`): the engine's own fields, names and bounds (`grassBlades.test.ts` holds them to the
 * engine's), its defaults read from the engine.
 */
export const GrassBlades = z.object({
  /** The range a blade's height is drawn within, metres. */
  height: SizeSpan.default(() => pair(BLADE.height)),
  /** The range a blade's width at its root is drawn within, metres. */
  width: SizeSpan.default(() => pair(BLADE.width)),
  /** 0 a round tip to 1 a sharp point. */
  tipTaper: Unit.default(BLADE.tipTaper),
  /** How far a blade at rest bends over, 0 upright to 1 laid down. */
  bend: Unit.default(BLADE.bend),
  /** How far a blade at rest leans off upright from its root. */
  lean: Unit.default(BLADE.lean),
  /** How far a blade twists along its length. */
  twist: Unit.default(BLADE.twist),
  /** How hard a blade stands against the wind and what pushes it. */
  stiffness: Unit.default(BLADE.stiffness),
  /** Seconds a blade trodden down stays laid before it begins to stand back up. */
  trampleHold: TrampleSeconds.default(BLADE.trampleHold),
  /** Seconds after a step its wake is gone, the blades standing again; under the hold, read as
   *  it. */
  trampleDuration: TrampleSeconds.default(BLADE.trampleDuration),
  /** How far a blade trodden down lies over, 0 upright to 1 flat on the ground. */
  trampleDepth: Unit.default(BLADE.trampleDepth),
  /** How much the blades gather in clumps sharing their height, facing and colour. */
  clumping: Unit.default(BLADE.clumping),
  /** Slow swells of the height over wide stretches: their size, metres above 0, and the share
   *  taken. */
  heightVariation: z
    .object({ scale: z.number().positive(), amount: Unit })
    .default(() => ({ ...BLADE.heightVariation })),
  /** The paint layer whose weight multiplies the height: a mown strip, a path. None by default. */
  heightLayer: GroundMaterialChannel.optional(),
  rootColor: LinearColor.default(() => rgb(BLADE.rootColor)),
  tipColor: LinearColor.default(() => rgb(BLADE.tipColor)),
  /** The colour of a dry blade, straw. */
  dryColor: LinearColor.default(() => rgb(BLADE.dryColor)),
  dryness: Unit.default(BLADE.dryness),
  drynessVariation: Unit.default(BLADE.drynessVariation),
  colorVariation: Unit.default(BLADE.colorVariation),
  /** How much of the ground's colour under a blade's root tints it. */
  groundTint: Unit.default(BLADE.groundTint),
  roughness: Unit.default(BLADE.roughness),
  /** How much light passes through a blade to its other side. */
  transmission: Unit.default(BLADE.transmission),
  /** How much of the light behind a blade it stops. */
  opacity: Unit.default(BLADE.opacity),
  /** Metres from the eye past which the blades cast no shadow. */
  shadowDistance: Metres.default(BLADE.shadowDistance),
})
export type GrassBlades = z.infer<typeof GrassBlades>

/** The most blades per 100 m² the engine grows (`terrain.grass`). */
export const BLADES_DENSITY_MAX = 500_000

/**
 * Blades the engine's GPU draws where the layer is painted, with no model: the engine's own
 * variety of blades, field for field. Every field left out takes the engine's default.
 */
export const GrassBladesVariety = z
  .object({
    kind: z.literal('blades'),
    blades: GrassBlades.prefault({}),
    /** Blades per 100 m² where the layer weighs 1; the quality changes only this number. */
    density: z.number().min(0).max(BLADES_DENSITY_MAX).default(GRASS_BLADE_DEFAULTS.density),
    /** Metres from the eye where the blades begin to thin out: 60, or the end when only a nearer
     *  end is given. One past the end is kept as written and read by the engine as the end, a
     *  sharp cut there. */
    startCullDistance: Metres.optional(),
    /** Metres from the eye where the blades are gone, the fade's end; 0 draws none. */
    endCullDistance: Metres.default(GRASS_BLADE_DEFAULTS.endCullDistance),
    /** The layer weights a blade grows at: above the first, up to the second. */
    allowedDensityRange: Span.default(() => pair(GRASS_BLADE_DEFAULTS.allowedDensityRange)),
    castShadow: z.boolean().default(GRASS_BLADE_DEFAULTS.castShadow),
    /** Whether the fixed, opaque objects standing over the blades clear them (an object's own
     *  `grassUnder` overrides it). */
    clearUnderObjects: z.boolean().default(GRASS_BLADE_DEFAULTS.clearUnderObjects),
    /** How much of the canopy the ground under the blades shows, 0 to 1: at 1 it reads as the
     *  bottom of the grass, at 0 as the terrain's own material between the blades. */
    groundCover: Unit.default(GRASS_BLADE_DEFAULTS.groundCover),
    /** How much of the ground the blades hide near the eye, 0 to 1; 0 adds none. */
    nearCover: Unit.default(GRASS_BLADE_DEFAULTS.nearCover),
    /** Whether the farthest blades are drawn as tuft cards, one for four; by hand alone. */
    tuftCards: z.boolean().default(GRASS_BLADE_DEFAULTS.tuftCards),
    /** Whether its density follows the quality; left out, its grass type's. */
    enableDensityScaling: z.boolean().optional(),
  })
  .transform(({ startCullDistance, ...variety }) => ({
    ...variety,
    startCullDistance:
      startCullDistance ??
      Math.min(GRASS_BLADE_DEFAULTS.startCullDistance, variety.endCullDistance),
  }))
export type GrassBladesVariety = z.infer<typeof GrassBladesVariety>

/** One variety of a grass type: copies of a compiled model, or blades the GPU draws. */
export const GrassVariety = z.union([GrassBladesVariety, GrassModelVariety])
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

/** Whether `type` is on with a variety of blades that `holds` says yes to. */
const growsBladesThat = (type: GrassType, holds: (variety: GrassBladesVariety) => boolean) =>
  type.enabled && type.varieties.some(variety => variety.kind === 'blades' && holds(variety))

/** Whether `type` grows blades the engine draws (`bladesField.ts`): on, with a variety of them. */
export const growsBlades = (type: GrassType): boolean => growsBladesThat(type, () => true)

/** Whether `type` grows blades that clear under the fixed objects (`clearUnderObjects`): the ones
 *  an object's `auto` and its mobility change (`undersideObjects.ts`). */
export const growsClearingBlades = (type: GrassType): boolean =>
  growsBladesThat(type, variety => variety.clearUnderObjects)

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
