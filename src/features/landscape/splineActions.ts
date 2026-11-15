import { z } from 'zod'
import { defineAction, editContext, ofModule, type ActionDef } from '@/core/actions/registry'
import { newId, uniqueName } from '@/model/factory'
import {
  DEFAULT_SPLINE,
  DEFAULT_SPLINE_POINT,
  type LandscapeSpline,
  type SplinePoint,
} from '@/model/landscape'
import {
  addSpline,
  insertSplinePoint,
  landscapeOf,
  patchSpline,
  patchSplinePoint,
  removeSpline,
  removeSplinePoint,
  splineOf,
  splinesOn,
} from '@/model/landscapeEdits'
import { GroundMaterialChannel } from '@/model/world'
import { terrainOf } from '@/model/worldEdits'
import { terrainHeightAt } from '@/runtime/scatterSurface'
import { editLevel, noLevel, noLevelOpen, requireLevel } from '@/stores/level'
import { splineLength } from './sculptSpline'
import { selectSpline, useSplineSelection } from './splineSelection'
import { editorTerrainFiles } from './terrainProject'

/**
 * Landscape splines kept in the scene (`level.landscape.splines`): roads and rivers made of
 * control points, each with its own width and side falloff, edited point by point with the mouse
 * or these actions, and drawn into the terrain by « Apply splines to the terrain »
 * (`terrain.applySplines`). Every edit is one undo step.
 */

const Point = z.object({
  x: z.number(),
  z: z.number(),
  y: z.number().optional().describe('World height in metres; absent, the terrain’s height there'),
  width: z
    .number()
    .min(0.1)
    .optional()
    .describe('Metres across at full strength; absent, 20 m or the neighbours’'),
  sideFalloff: z
    .number()
    .min(0)
    .optional()
    .describe('Metres over which each side blends into the ground; absent, 10 m'),
})
type PointInput = z.infer<typeof Point>

/** The height of `terrainId` at (x, z), its relief read first; its floor off its edge. */
async function groundOf(terrainId: string, x: number, z: number): Promise<number> {
  const terrain = terrainOf(requireLevel(), terrainId)
  await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  return terrainHeightAt([terrain], editorTerrainFiles, x, z) ?? terrain.elevation.min
}

/** A point as given, its height and size filled in: the ground's, then `size`. */
async function laid(
  terrainId: string,
  point: PointInput,
  size: { width: number; sideFalloff: number },
): Promise<SplinePoint> {
  return {
    x: point.x,
    z: point.z,
    y: point.y ?? (await groundOf(terrainId, point.x, point.z)),
    width: point.width ?? size.width,
    sideFalloff: point.sideFalloff ?? size.sideFalloff,
  }
}

/** What a new point between two others takes: their mean size. */
function sizeBetween(
  points: readonly SplinePoint[],
  index: number,
): { width: number; sideFalloff: number } {
  const before = points[index - 1]
  const after = points[index]
  const near = [before, after].filter((point): point is SplinePoint => point !== undefined)
  if (near.length === 0) return DEFAULT_SPLINE_POINT
  return {
    width: near.reduce((sum, point) => sum + point.width, 0) / near.length,
    sideFalloff: near.reduce((sum, point) => sum + point.sideFalloff, 0) / near.length,
  }
}

const summaryOf = (spline: LandscapeSpline) => ({ ...spline, length: splineLength(spline.points) })

/** Moves or resizes one control point inside `gesture`: a drag's moves are one undo step. */
export function moveSplinePoint(
  splineId: string,
  index: number,
  patch: Partial<SplinePoint>,
  gesture: string,
): void {
  editLevel(gesture, level => patchSplinePoint(level, splineId, index, patch))
}

/** Every one the terrain's (`ofModule`): refused while the project switches it off. */
export const SPLINE_ACTIONS: ActionDef[] = ofModule('terrain', [
  defineAction({
    name: 'terrain.listSplines',
    title: 'actions.terrain.listSplines',
    description:
      'The landscape splines saved in the scene (roads and rivers), of one terrain (id) or of all: each with its control points (x, z, y height, width across, sideFalloff), endFalloff, raise, lower, paint and length in metres; and the edit layer each terrain’s splines are drawn into (terrain.applySplines).',
    input: z.object({ id: z.string().optional() }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: ({ id }) => {
      const level = requireLevel()
      const held = landscapeOf(level)
      const splines = id ? splinesOn(level, id) : held.splines
      return {
        splines: splines.map(summaryOf),
        splineEdits: id ? held.splineEdits.filter(one => one.terrainId === id) : held.splineEdits,
        selected: useSplineSelection.getState(),
      }
    },
  }),
  defineAction({
    name: 'terrain.addSpline',
    title: 'actions.terrain.addSpline',
    description:
      'Saves a new landscape spline (a road or a river) on a terrain, through points (one or more; each one’s height is the terrain’s there unless y is given, its width and sideFalloff 20 m and 10 m unless given). endFalloff (20 m), raise and lower (both true: a river is raise false), paint (a ground material channel laid along it, or null). Nothing changes on the ground until terrain.applySplines. Selects it. One undo step.',
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      points: z.array(Point).min(1),
      endFalloff: z.number().min(0).optional(),
      raise: z.boolean().optional(),
      lower: z.boolean().optional(),
      paint: GroundMaterialChannel.nullable().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, name, points, endFalloff, raise, lower, paint }) => {
      const terrain = terrainOf(requireLevel(), id)
      const placed: SplinePoint[] = []
      for (const point of points) placed.push(await laid(id, point, DEFAULT_SPLINE_POINT))
      const taken = landscapeOf(requireLevel()).splines.map(spline => spline.name)
      const spline: LandscapeSpline = {
        id: newId('spline'),
        name: name ?? uniqueName(`${terrain.name} Spline`, taken),
        terrainId: id,
        points: placed,
        endFalloff: endFalloff ?? DEFAULT_SPLINE.endFalloff,
        raise: raise ?? DEFAULT_SPLINE.raise,
        lower: lower ?? DEFAULT_SPLINE.lower,
        paint: paint ?? DEFAULT_SPLINE.paint,
      }
      editLevel(`terrain:spline:add:${spline.id}`, level => addSpline(level, spline))
      selectSpline(spline.id, placed.length - 1)
      return summaryOf(spline)
    },
  }),
  defineAction({
    name: 'terrain.updateSpline',
    title: 'actions.terrain.updateSpline',
    description:
      'Changes a saved landscape spline: name, endFalloff, raise, lower, paint (a channel or null), or all its points at once (points, as terrain.addSpline takes them). Call terrain.applySplines to lay it into the ground again. One undo step.',
    input: z.object({
      splineId: z.string(),
      name: z.string().optional(),
      endFalloff: z.number().min(0).optional(),
      raise: z.boolean().optional(),
      lower: z.boolean().optional(),
      paint: GroundMaterialChannel.nullable().optional(),
      points: z.array(Point).min(1).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ splineId, points, ...patch }) => {
      const within = editContext()
      const held = splineOf(requireLevel(), splineId)
      const placed: SplinePoint[] | undefined = points ? [] : undefined
      for (const [index, point] of (points ?? []).entries())
        placed?.push(await laid(held.terrainId, point, held.points[index] ?? DEFAULT_SPLINE_POINT))
      const next = within(() =>
        editLevel(`terrain:spline:${splineId}:${Object.keys(patch).join(',')}`, level =>
          patchSpline(level, splineId, { ...patch, ...(placed ? { points: placed } : {}) }),
        ),
      )
      return summaryOf(splineOf(next, splineId))
    },
  }),
  defineAction({
    name: 'terrain.setSplinePoint',
    title: 'actions.terrain.setSplinePoint',
    description:
      'Moves or resizes one control point of a saved landscape spline (index from 0): x, z, y (height in metres), width across, sideFalloff; snapToGround puts it back on the terrain’s height, as End does with the Spline tool. Selects it. One undo step.',
    input: z.object({
      splineId: z.string(),
      index: z.number().int().min(0),
      x: z.number().optional(),
      z: z.number().optional(),
      y: z.number().optional(),
      width: z.number().min(0.1).optional(),
      sideFalloff: z.number().min(0).optional(),
      snapToGround: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ splineId, index, snapToGround, ...patch }) => {
      const held = splineOf(requireLevel(), splineId)
      const point = held.points[index]
      if (!point) throw new Error(`Spline ${held.name} has no point ${index}`)
      const x = patch.x ?? point.x
      const at = patch.z ?? point.z
      const ground = snapToGround ? { y: await groundOf(held.terrainId, x, at) } : {}
      // Named by the fields it sets, as `terrain.update` is: a slider's drag is one undo step.
      const fields = [...Object.keys(patch), ...(snapToGround ? ['ground'] : [])].join(',')
      const gesture = `terrain:spline:${splineId}:point:${index}:${fields}`
      moveSplinePoint(splineId, index, { ...patch, ...ground }, gesture)
      selectSpline(splineId, index)
      return summaryOf(splineOf(requireLevel(), splineId))
    },
  }),
  defineAction({
    name: 'terrain.insertSplinePoint',
    title: 'actions.terrain.insertSplinePoint',
    description:
      'Adds a control point to a saved landscape spline before point index (its number of points adds it at the end, 0 before the first), as the Spline tool’s Ctrl+click splits a segment or a press extends the spline: its height is the terrain’s unless y is given, its width and sideFalloff its neighbours’ mean unless given. Selects it. One undo step.',
    input: Point.extend({ splineId: z.string(), index: z.number().int().min(0) }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ splineId, index, ...point }) => {
      const held = splineOf(requireLevel(), splineId)
      const placed = await laid(held.terrainId, point, sizeBetween(held.points, index))
      const next = editLevel(`terrain:spline:${splineId}:insert:${newId('point')}`, level =>
        insertSplinePoint(level, splineId, index, placed),
      )
      selectSpline(splineId, index)
      return summaryOf(splineOf(next, splineId))
    },
  }),
  defineAction({
    name: 'terrain.removeSplinePoint',
    title: 'actions.terrain.removeSplinePoint',
    description:
      'Removes one control point of a saved landscape spline (Delete with the Spline tool); removing its last point removes the spline. One undo step.',
    input: z.object({ splineId: z.string(), index: z.number().int().min(0) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ splineId, index }) => {
      const next = editLevel(`terrain:spline:${splineId}:remove:${newId('point')}`, level =>
        removeSplinePoint(level, splineId, index),
      )
      const left = landscapeOf(next).splines.find(spline => spline.id === splineId)
      selectSpline(left ? splineId : null, left ? Math.min(index, left.points.length - 1) : null)
      return { splineId, removed: !left, points: left?.points.length ?? 0 }
    },
  }),
  defineAction({
    name: 'terrain.removeSpline',
    title: 'actions.terrain.removeSpline',
    description:
      'Removes a saved landscape spline. The ground keeps what the last terrain.applySplines laid until it runs again. One undo step.',
    input: z.object({ splineId: z.string() }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ splineId }) => {
      editLevel(`terrain:spline:remove:${splineId}`, level => removeSpline(level, splineId))
      if (useSplineSelection.getState().splineId === splineId) selectSpline(null)
      return { removed: splineId }
    },
  }),
  defineAction({
    name: 'terrain.selectSpline',
    title: 'actions.terrain.selectSpline',
    description:
      'Picks a saved landscape spline and one of its control points, as a click with the Spline tool does: the Landscape panel shows their settings, Delete removes the point, the next press on the terrain extends that spline. splineId null picks none. Changes no document.',
    input: z.object({
      splineId: z.string().nullable(),
      point: z.number().int().min(0).nullable().optional(),
    }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ splineId, point }) => {
      if (splineId) splineOf(requireLevel(), splineId)
      selectSpline(splineId, point ?? null)
      return useSplineSelection.getState()
    },
  }),
  defineAction({
    name: 'terrain.applySplines',
    title: 'actions.terrain.applySplines',
    description:
      '« Apply splines to the terrain »: every spline saved on a terrain laid into its ground, in order, levelled to each road across its width and blended over its side and end falloffs, its paint layer painted along it. They go into the edit layer reserved for splines (editId reserves another; absent and none reserved, a new « Splines » edit layer is made), whose sculpt is redrawn whole each time, so a moved point leaves no old road behind: sculpt by hand in another layer. One undo step.',
    input: z.object({ id: z.string(), editId: z.string().optional() }),
    risk: 'edit',
    unavailable: noLevel,
    // The terrain runners load on the first apply, out of the boot bundle.
    run: async ({ id, editId }) => (await import('./terrainOps')).applySplines(id, editId),
  }),
])
