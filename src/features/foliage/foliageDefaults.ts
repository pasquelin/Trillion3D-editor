import type { z } from 'zod'
import { GRASS_MODEL_DEFAULTS as MODEL } from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import {
  COPIES_DENSITY_MAX,
  FoliageInstanceSettings,
  FoliagePainting,
  FoliagePlacement,
  FoliageProcedural,
  GrassBladesVariety,
  NO_FALLOFF,
  type FoliageBlockingVolume,
  type GrassModelVariety,
  type GrassType,
  type FoliageType,
  type FoliageVolume,
} from '@/model/foliage'

/**
 * A new foliage type and volume with their defaults: AI Desktop Studio has no foliage, so these
 * are the usual foliage defaults, centimetres read as metres ÷ 100. Densities stay a count per
 * 10 m × 10 m. A field the schema gives a default (one added after the first scenes) takes it
 * from there.
 */

/** `Density = 100`, `Radius = 0`, `Scaling = Uniform`, scale ranges (1, 1), adjustment 1. */
export const DEFAULT_PAINTING: FoliagePainting = Object.freeze(
  FoliagePainting.parse({
    density: 100,
    radius: 0,
    scaling: 'uniform',
    scaleX: { min: 1, max: 1 },
    scaleY: { min: 1, max: 1 },
    scaleZ: { min: 1, max: 1 },
  }),
)

/**
 * Aligned to the ground, random yaw, slope (0, 45)°, height ±262 144 cm, layer weight 0.5, no world
 * collision, collision scale 0.9, no Average Normal (single component, 10 samples).
 */
export const DEFAULT_PLACEMENT: FoliagePlacement = Object.freeze(
  FoliagePlacement.parse({
    zOffset: { min: 0, max: 0 },
    alignToNormal: true,
    alignMaxAngle: 0,
    randomYaw: true,
    randomPitchAngle: 0,
    groundSlopeAngle: { min: 0, max: 45 },
    height: { min: -2621.44, max: 2621.44 },
    landscapeLayers: [],
    minimumLayerWeight: 0.5,
    exclusionLandscapeLayers: [],
  }),
)

/**
 * `CullDistance (0, 0)` = never culled, no density scaling. Shadows and collision are the model's
 * own: a placement's `castShadow` written on thousands cost a second an image, and
 * the compiler cooks the collision or not (« Un modèle compilé est un sol statique par défaut »).
 */
export const DEFAULT_INSTANCE: FoliageInstanceSettings = Object.freeze(
  FoliageInstanceSettings.parse({ cullDistance: { min: 0, max: 0 } }),
)

/**
 * The ecosystem settings, 100 cm radii, 3 steps, 3 seeds a step, scale (1, 3) along the curve
 * (0, 0)–(1, 1), no density falloff.
 */
export const DEFAULT_PROCEDURAL: FoliageProcedural = Object.freeze(
  FoliageProcedural.parse({
    collisionRadius: 1,
    shadeRadius: 1,
    numSteps: 3,
    initialSeedDensity: 1,
    averageSpreadDistance: 0.5,
    spreadVariance: 1.5,
    seedsPerStep: 3,
    distributionSeed: 0,
    maxInitialSeedOffset: 0,
    canGrowInShade: false,
    spawnsInShade: false,
    maxInitialAge: 0,
    maxAge: 10,
    overlapPriority: 0,
    proceduralScale: { min: 1, max: 3 },
  }),
)

const DEFAULT_FOLIAGE_NAME = 'Foliage'
const DEFAULT_VOLUME_NAME = 'Procedural Foliage Volume'

/** A new volume grows on every surface it may: terrains and the scene's meshes. */
export const DEFAULT_SURFACES: FoliageVolume['surfaces'] = Object.freeze({
  landscape: true,
  staticMesh: true,
})

type TypePatch = Partial<
  Omit<FoliageType, 'painting' | 'placement' | 'instance' | 'procedural'>
> & {
  id: string
  mesh: string
  painting?: Partial<FoliagePainting>
  placement?: Partial<FoliagePlacement>
  instance?: Partial<FoliageInstanceSettings>
  procedural?: Partial<FoliageProcedural>
}

export function foliageType(patch: TypePatch): FoliageType {
  return {
    id: patch.id,
    name: patch.name ?? DEFAULT_FOLIAGE_NAME,
    enabled: patch.enabled ?? true,
    locked: patch.locked ?? false,
    mesh: patch.mesh,
    ...(patch.asset ? { asset: patch.asset } : {}),
    painting: { ...DEFAULT_PAINTING, ...patch.painting },
    placement: { ...DEFAULT_PLACEMENT, ...patch.placement },
    instance: { ...DEFAULT_INSTANCE, ...patch.instance },
    procedural: { ...DEFAULT_PROCEDURAL, ...patch.procedural },
    instances: patch.instances ?? { chunks: [] },
  }
}

/** Seed 42, tiles of 10 000 cm, every surface but translucent and foliage. */
export function foliageVolume(
  patch: Partial<FoliageVolume> & { id: string; tag: number },
): FoliageVolume {
  return {
    id: patch.id,
    name: patch.name ?? DEFAULT_VOLUME_NAME,
    tag: patch.tag,
    origin: patch.origin ?? { x: -50, z: -50 },
    size: patch.size ?? { x: 100, z: 100 },
    seed: patch.seed ?? 42,
    tileSize: patch.tileSize ?? 100,
    types: patch.types ?? [],
    surfaces: patch.surfaces ?? DEFAULT_SURFACES,
  }
}

const DEFAULT_BLOCKING_NAME = 'Procedural Foliage Blocking Volume'

/**
 * A new blocking volume: a box 10 m a side rather than the usual 2 m brush cube, so it shows over
 * a forest; it blocks every procedural volume, without falloff.
 */
export function foliageBlockingVolume(
  patch: Partial<FoliageBlockingVolume> & { id: string },
): FoliageBlockingVolume {
  return {
    id: patch.id,
    name: patch.name ?? DEFAULT_BLOCKING_NAME,
    origin: patch.origin ?? { x: -5, z: -5 },
    size: patch.size ?? { x: 10, z: 10 },
    volume: patch.volume ?? null,
    densityFalloff: patch.densityFalloff ?? NO_FALLOFF,
  }
}

/** The brush: 250 cm, Paint Density 0.5, Erase Density 0. */
export const FOLIAGE_BRUSH = Object.freeze({
  radius: Object.freeze({ min: 0.1, max: 81.92, step: 0.1, value: 2.5 }),
  paintDensity: Object.freeze({ min: 0, max: 1, step: 0.01, value: 0.5 }),
  eraseDensity: Object.freeze({ min: 0, max: 1, step: 0.01, value: 0 }),
})

/** `[` and `]`: the brush grows or shrinks by 5 % a press. */
export const BRUSH_SIZE_STEP = 0.05
/** Ctrl+`[` `]` and Ctrl+Shift+`[` `]`: the Paint or Erase Density by 0.02 a press. */
export const DENSITY_STEP = 0.02

/**
 * A density field's bounds (`Density` ClampMax 10 000 per 10 m × 10 m). Tenths: a sparse tree's
 * density is under 1 (`foliageTemplates.ts`), and a step of 1 rounded it away once typed.
 */
export const DENSITY_RANGE = Object.freeze({ min: 0, max: 10_000, step: 0.1 })
/** A grass variety of copies' density field: up to the engine's most (`COPIES_DENSITY_MAX`). */
export const COPIES_DENSITY_RANGE = Object.freeze({ ...DENSITY_RANGE, max: COPIES_DENSITY_MAX })
/** Single Instance mode places at the cursor with a 20 cm brush. */
export const SINGLE_INSTANCE_RADIUS = 0.2
/** `foliage.OffGroundThreshold`: 5 cm off the ground makes an instance invalid. */
export const OFF_GROUND_THRESHOLD = 0.05

/** An engine range `[low, high]` as the editor's `{ min, max }`. */
export const interval = ([min, max]: readonly [number, number]) => ({ min, max })

/**
 * A grass variety's defaults, the engine's for a variety of copies (`terrain.grassModelDefaults`):
 * 400 per 10 m × 10 m, a grid fully jittered, shown to 100 m, uniform scale (1, 1), random yaw,
 * aligned to the ground, at every layer weight, casting shadows.
 */
export function grassVariety(
  patch: Partial<GrassModelVariety> & { mesh: string },
): GrassModelVariety {
  return {
    kind: 'model',
    mesh: patch.mesh,
    density: patch.density ?? MODEL.density,
    useGrid: patch.useGrid ?? MODEL.useGrid,
    placementJitter: patch.placementJitter ?? MODEL.placementJitter,
    cullDistance: patch.cullDistance ?? {
      min: MODEL.startCullDistance,
      max: MODEL.endCullDistance,
    },
    scaling: patch.scaling ?? MODEL.scaling,
    scaleX: patch.scaleX ?? interval(MODEL.scaleX),
    scaleY: patch.scaleY ?? interval(MODEL.scaleY),
    scaleZ: patch.scaleZ ?? interval(MODEL.scaleZ),
    randomRotation: patch.randomRotation ?? MODEL.randomRotation,
    alignToSurface: patch.alignToSurface ?? MODEL.alignToSurface,
    allowedDensityRange: patch.allowedDensityRange ?? [
      MODEL.allowedDensityRange[0],
      MODEL.allowedDensityRange[1],
    ],
    castShadow: patch.castShadow ?? MODEL.castShadow,
  }
}

/** What a variety of blades is written with: any of its fields, its blades' too. */
export type BladesPatch = Omit<z.input<typeof GrassBladesVariety>, 'kind'>

/** A variety of blades, each field left out at the engine's default (`GrassBladesVariety`). */
export const bladesVariety = (patch: BladesPatch = {}): GrassBladesVariety =>
  GrassBladesVariety.parse({ ...patch, kind: 'blades' })

const DEFAULT_GRASS_NAME = 'Grass'

export function grassType(patch: Partial<GrassType> & { id: string }): GrassType {
  return {
    id: patch.id,
    name: patch.name ?? DEFAULT_GRASS_NAME,
    enabled: patch.enabled ?? true,
    layer: patch.layer ?? 'r',
    varieties: patch.varieties ?? [],
    enableDensityScaling: patch.enableDensityScaling ?? true,
  }
}
