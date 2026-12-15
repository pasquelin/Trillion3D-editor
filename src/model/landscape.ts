import { z } from 'zod'
import type { Level } from './level'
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

/** How a layer is blended into the terrain's surface, in the engine's order. */
const LayerBlend = z.enum(['weight', 'height', 'alpha'])
export const LAYER_BLENDS = LayerBlend.options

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
  /** A mask: painted only for what names it — a grass's layer or height layer, a mown strip, a
   *  path —, never drawn, never the ground underfoot; its blend, physical material, minimum weight
   *  and hardness are kept but read by nothing while it is one. A scene saved before it opens as a
   *  drawn layer. */
  mask: z.boolean().default(false),
  /** How the engine's terrain mixes the layer's material in: by its weight, by its weight with the
   *  layers renormalised (`height`), or laid over the others by its weight. A scene saved before
   *  it opens as weight. */
  blend: LayerBlend.default('weight'),
  /** Friction of its physical material, 0 and up; the engine's default is 0.7. */
  friction: z.number().min(0).default(0.7),
  /** Restitution (bounciness) of its physical material, 0 to 1; the engine's default is 0. */
  restitution: z.number().min(0).max(1).default(0),
  /** The share of a sliding tyre's rubber its physical material keeps, 0 to 1 (the tyre marks):
   *  1 a road, near 0 a loose or soft ground; the engine's default is 1. */
  rubber: z.number().min(0).max(1).default(1),
  /** The share of print a loaded tyre or track presses into its physical material, 0 to 1: 0 a
   *  hard ground, 0.5 sand, 0.6 snow, 0.8 mud; the engine's default is 0. */
  print: z.number().min(0).max(1).default(0),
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

/** A layer with no Layer Info yet: no physical material, a hardness and a weight of 0, and what
 *  the schema defaults to (blended by weight, the engine's own friction, restitution, rubber and
 *  print). */
export const DEFAULT_LAYER_INFO = LayerInfo.omit({ terrainId: true, channel: true }).parse({
  physicalMaterial: '',
  hardness: 0,
  minimumWeight: 0,
})

/** One list for every level without Layer Infos: compared by identity. */
export const NO_INFOS: readonly LayerInfo[] = Object.freeze([])

/** The Layer Infos of a level: `NO_INFOS` for one without, so the list compares by identity. */
export const infosOf = (level: Pick<Level, 'landscape'>): readonly LayerInfo[] =>
  level.landscape?.layerInfos ?? NO_INFOS

/** The Layer Info of a paint layer among `infos`, its defaults when none was set. */
export const layerInfoIn = (
  infos: readonly LayerInfo[],
  terrainId: string,
  channel: GroundMaterialChannel,
): LayerInfo =>
  infos.find(info => info.terrainId === terrainId && info.channel === channel) ?? {
    terrainId,
    channel,
    ...DEFAULT_LAYER_INFO,
  }
