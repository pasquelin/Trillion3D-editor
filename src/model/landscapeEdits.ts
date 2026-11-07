import type { GroundMaterialChannel } from './world'
import {
  DEFAULT_LAYER_INFO,
  type LandscapeSpline,
  type LayerInfo,
  type LevelLandscape,
  type SplinePoint,
} from './landscape'
import type { Level } from './level'

/**
 * The pure edits of a level's landscape field (`landscape.ts`), as `worldEdits.ts` holds the
 * terrains': each takes a level and gives the next one, sharing every part it did not change, and
 * refuses with a sentence an agent can act on.
 */

const NONE: LevelLandscape = Object.freeze({
  splines: Object.freeze([]),
  splineEdits: Object.freeze([]),
  layerInfos: Object.freeze([]),
})

export const landscapeOf = (level: Level): LevelLandscape => level.landscape ?? NONE

function withLandscape(level: Level, patch: Partial<LevelLandscape>): Level {
  return { ...level, landscape: { ...landscapeOf(level), ...patch } }
}

// --- Splines --------------------------------------------------------------------------------

/** The splines laid on one terrain, in the order they are drawn. */
export const splinesOn = (level: Level, terrainId: string): readonly LandscapeSpline[] =>
  landscapeOf(level).splines.filter(spline => spline.terrainId === terrainId)

export function splineOf(level: Level, id: string): LandscapeSpline {
  const found = landscapeOf(level).splines.find(spline => spline.id === id)
  if (!found) throw new Error(`No landscape spline with id ${id}; call terrain.listSplines`)
  return found
}

export function addSpline(level: Level, spline: LandscapeSpline): Level {
  return withLandscape(level, { splines: [...landscapeOf(level).splines, spline] })
}

export function patchSpline(
  level: Level,
  id: string,
  patch: Partial<Omit<LandscapeSpline, 'id' | 'terrainId'>>,
): Level {
  splineOf(level, id)
  return withLandscape(level, {
    splines: landscapeOf(level).splines.map(spline =>
      spline.id === id ? { ...spline, ...patch } : spline,
    ),
  })
}

export function removeSpline(level: Level, id: string): Level {
  splineOf(level, id)
  return withLandscape(level, {
    splines: landscapeOf(level).splines.filter(spline => spline.id !== id),
  })
}

function pointAt(spline: LandscapeSpline, index: number): SplinePoint {
  const point = spline.points[index]
  if (!point)
    throw new Error(
      `Spline ${spline.name} has no point ${index}; its points are 0 to ${spline.points.length - 1}`,
    )
  return point
}

/** One control point changed: moved, widened, its falloff set. */
export function patchSplinePoint(
  level: Level,
  id: string,
  index: number,
  patch: Partial<SplinePoint>,
): Level {
  const spline = splineOf(level, id)
  const point = pointAt(spline, index)
  const points = spline.points.map((held, at) => (at === index ? { ...point, ...patch } : held))
  return patchSpline(level, id, { points })
}

/** A control point put before point `index` (`points.length` adds it at the end). */
export function insertSplinePoint(
  level: Level,
  id: string,
  index: number,
  point: SplinePoint,
): Level {
  const spline = splineOf(level, id)
  if (index < 0 || index > spline.points.length)
    throw new Error(
      `Spline ${spline.name} takes a point at 0 to ${spline.points.length}, not ${index}`,
    )
  const points = [...spline.points.slice(0, index), point, ...spline.points.slice(index)]
  return patchSpline(level, id, { points })
}

/** A control point taken out; the last one going takes the spline with it. */
export function removeSplinePoint(level: Level, id: string, index: number): Level {
  const spline = splineOf(level, id)
  pointAt(spline, index)
  if (spline.points.length === 1) return removeSpline(level, id)
  return patchSpline(level, id, { points: spline.points.filter((_, at) => at !== index) })
}

/** The edit layer the splines of `terrainId` are drawn into, or null when none is reserved. */
export function splineEditOf(level: Level, terrainId: string): string | null {
  return landscapeOf(level).splineEdits.find(one => one.terrainId === terrainId)?.editId ?? null
}

export function reserveSplineEdit(level: Level, terrainId: string, editId: string): Level {
  const others = landscapeOf(level).splineEdits.filter(one => one.terrainId !== terrainId)
  return withLandscape(level, { splineEdits: [...others, { terrainId, editId }] })
}

// --- Layer infos ----------------------------------------------------------------------------

/** A paint layer's Layer Info, its defaults when none was set. */
export function layerInfoOf(
  level: Level,
  terrainId: string,
  channel: GroundMaterialChannel,
): LayerInfo {
  const held = landscapeOf(level).layerInfos.find(
    info => info.terrainId === terrainId && info.channel === channel,
  )
  return held ?? { terrainId, channel, ...DEFAULT_LAYER_INFO }
}

export function setLayerInfo(
  level: Level,
  terrainId: string,
  channel: GroundMaterialChannel,
  patch: Partial<Omit<LayerInfo, 'terrainId' | 'channel'>>,
): Level {
  const next = { ...layerInfoOf(level, terrainId, channel), ...patch }
  const others = landscapeOf(level).layerInfos.filter(
    info => info.terrainId !== terrainId || info.channel !== channel,
  )
  return withLandscape(level, { layerInfos: [...others, next] })
}

/** What a removed terrain leaves behind here goes with it: its splines and its layers' infos. */
export function dropTerrainLandscape(level: Level, terrainId: string): Level {
  if (!level.landscape) return level
  const held = landscapeOf(level)
  return withLandscape(level, {
    splines: held.splines.filter(spline => spline.terrainId !== terrainId),
    splineEdits: held.splineEdits.filter(one => one.terrainId !== terrainId),
    layerInfos: held.layerInfos.filter(info => info.terrainId !== terrainId),
  })
}
