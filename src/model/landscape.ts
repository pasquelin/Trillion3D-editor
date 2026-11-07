import { z } from 'zod'
import { GroundMaterialChannel } from './world'

/**
 * What a level keeps of its terrains that AI Desktop Studio's `world.layers` has no room for:
 * its splines (roads and rivers, by control points) and the Layer Info of each paint layer.
 * Kept beside `world`, never in it: the studio reads `world.layers` only, so a scene with
 * splines still opens there, and a scene saved before this field opens here. A field added
 * later carries its default.
 *
 * Units are metres, never centimetres.
 */

/** One control point: where the road passes, and how wide it is there. */
export const SplinePoint = z.object({
  x: z.number(),
  z: z.number(),
  /** World height of the road at this point, metres. */
  y: z.number(),
  /** Metres across at full strength (twice the half-width). */
  width: z.number().min(0.1),
  /** Metres beyond each side over which the road blends into the ground. */
  sideFalloff: z.number().min(0),
})
export type SplinePoint = z.infer<typeof SplinePoint>

/** A road or a river on one terrain: its control points, in order, and what it does to the ground. */
export const LandscapeSpline = z.object({
  id: z.string().min(1),
  name: z.string(),
  terrainId: z.string().min(1),
  points: z.array(SplinePoint).readonly(),
  /** Metres beyond the first and the last point over which it blends into the ground. */
  endFalloff: z.number().min(0),
  /** Raise and Lower: whether it may fill, and cut. */
  raise: z.boolean(),
  lower: z.boolean(),
  /** The paint layer laid along it; null paints none. */
  paint: GroundMaterialChannel.nullable(),
})
export type LandscapeSpline = z.infer<typeof LandscapeSpline>

/** The edit layer a terrain's splines are drawn into, a layer reserved for them. */
export const SplineEdit = z.object({ terrainId: z.string().min(1), editId: z.string().min(1) })
export type SplineEdit = z.infer<typeof SplineEdit>

/**
 * A paint layer's Layer Info: what the game reads of the ground where this layer is the one most
 * painted, and how hard it is for the Erosion tool.
 */
export const LayerInfo = z.object({
  terrainId: z.string().min(1),
  channel: GroundMaterialChannel,
  /** The physical material, by name: what a script reads underfoot; empty for none. */
  physicalMaterial: z.string(),
  /** How much it resists the Erosion tool: 0 erodes fully, 1 never. */
  hardness: z.number().min(0).max(1),
  /** Minimum weight: the least weight it needs to count underfoot. */
  minimumWeight: z.number().min(0).max(1),
})
export type LayerInfo = z.infer<typeof LayerInfo>

export const LevelLandscape = z.object({
  splines: z.array(LandscapeSpline).readonly().default([]),
  splineEdits: z.array(SplineEdit).readonly().default([]),
  layerInfos: z.array(LayerInfo).readonly().default([]),
})
export type LevelLandscape = z.infer<typeof LevelLandscape>

/** A new control point: a half-width of 10 m, a side falloff of 10 m. */
export const DEFAULT_SPLINE_POINT = { width: 20, sideFalloff: 10 }

/** A new spline: an end falloff of 20 m, Raise and Lower both on. */
export const DEFAULT_SPLINE = { endFalloff: 20, raise: true, lower: true, paint: null }

/** A layer with no Layer Info yet: no physical material, a hardness and a weight of 0. */
export const DEFAULT_LAYER_INFO = { physicalMaterial: '', hardness: 0, minimumWeight: 0 }
