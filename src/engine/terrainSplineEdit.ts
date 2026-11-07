import { act, runAction } from '@/core/actions/registry'
import { isTyping } from '@/helpers/typing'
import { newId } from '@/model/factory'
import { splinesOn } from '@/model/landscapeEdits'
import { useLevelStore } from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { nearestOnSpline } from '@/features/landscape/sculptSpline'
import { moveSplinePoint } from '@/features/landscape/splineActions'
import { selectSpline, useSplineSelection } from '@/features/landscape/splineSelection'
import type { TerrainHit } from '@/runtime/terrainSurface'
import { messageOf } from '@shared/guards'

/**
 * The Spline tool's mouse and keys: a press on a control point picks it and drags it over the
 * terrain; a press on a road inserts a point there (Ctrl+click on a segment) and drags it; a press
 * elsewhere extends the picked spline from its nearer end, or starts a new one. Delete removes the
 * picked point, End puts it back on the ground, Escape picks nothing. Each press is one action; a
 * drag is one more undo step.
 */

/** The share of the eye's distance a press may miss a point or a road by: about 12 pixels. */
const PICK_SHARE = 0.02

/** How far from a handle, in metres, a press at `hit` still takes it. */
export const pickReach = (hit: { distance: number }): number =>
  Math.max(hit.distance * PICK_SHARE, 0.25)

/** The item `distanceOf` puts nearest, the first one on a tie, or null when none is in reach. */
export function nearestWithin<T>(
  items: Iterable<T>,
  distanceOf: (item: T) => number,
  reach: number,
): T | null {
  let best: T | null = null
  let nearest = reach
  for (const item of items) {
    const distance = distanceOf(item)
    if (best === null ? distance <= reach : distance < nearest) {
      best = item
      nearest = distance
    }
  }
  return best
}

type Drag = { splineId: string; index: number; gesture: string; ready: boolean }

export function createSplineEditing() {
  let drag: Drag | null = null

  const startDrag = (splineId: string, index: number, ready: boolean): Drag => {
    const made = {
      splineId,
      index,
      gesture: `terrain:spline:drag:${newId('drag')}`,
      ready,
    }
    drag = made
    return made
  }

  /** Runs an action that lays a point, then lets the drag move that point. */
  const lay = (pending: Drag, name: string, input: Record<string, unknown>) => {
    void runAction(name, input).then(result => {
      if (drag !== pending) return
      const picked = useSplineSelection.getState()
      if (!result.ok || !picked.splineId || picked.point === null) {
        drag = null
        return
      }
      pending.splineId = picked.splineId
      pending.index = picked.point
      pending.ready = true
    })
  }

  return {
    /** A press of the Spline tool on its terrain; true when it is taken. */
    press(hit: TerrainHit): boolean {
      const level = useLevelStore.getState().level
      if (!level) return false
      const splines = splinesOn(level, hit.terrainId)
      const reach = pickReach(hit)
      const point = nearestWithin(
        splines.flatMap(spline =>
          spline.points.map((at, index) => ({ splineId: spline.id, index, at })),
        ),
        ({ at }) => Math.hypot(at.x - hit.x, at.z - hit.z),
        reach,
      )
      if (point) {
        selectSpline(point.splineId, point.index)
        startDrag(point.splineId, point.index, true)
        return true
      }
      const at = { x: hit.x, z: hit.z, y: hit.y }
      const road = nearestWithin(
        splines.flatMap(spline => {
          const near = nearestOnSpline(spline.points, hit.x, hit.z)
          return near ? [{ splineId: spline.id, ...near }] : []
        }),
        near => near.distance,
        reach,
      )
      if (road) {
        const pending = startDrag(road.splineId, road.after + 1, false)
        lay(pending, 'terrain.insertSplinePoint', {
          splineId: road.splineId,
          index: road.after + 1,
          ...at,
        })
        return true
      }
      const picked = useSplineSelection.getState()
      const own = splines.find(spline => spline.id === picked.splineId)
      if (own) {
        // The new point joins the picked one: from the start, it goes before it.
        const index = picked.point === 0 && own.points.length > 1 ? 0 : own.points.length
        lay(startDrag(own.id, index, false), 'terrain.insertSplinePoint', {
          splineId: own.id,
          index,
          ...at,
        })
        return true
      }
      lay(startDrag('', 0, false), 'terrain.addSpline', { id: hit.terrainId, points: [at] })
      return true
    },
    /** The picked point follows the pointer over the terrain while the press lasts. */
    move(hit: TerrainHit | null): boolean {
      const held = drag
      if (!held) return false
      if (!held.ready || !hit) return true
      try {
        moveSplinePoint(held.splineId, held.index, { x: hit.x, z: hit.z, y: hit.y }, held.gesture)
      } catch (error) {
        drag = null
        writeLog('warning', 'terrain', messageOf(error))
      }
      return true
    },
    release(): void {
      drag = null
    },
    /** Delete, End and Escape on the picked point; true when the key was the tool's. */
    key(event: KeyboardEvent): boolean {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return false
      const { splineId, point } = useSplineSelection.getState()
      if (event.key === 'Escape' && splineId) {
        selectSpline(null)
        return true
      }
      if (!splineId || point === null) return false
      if (event.key === 'Delete' || event.key === 'Backspace') {
        act('terrain.removeSplinePoint', { splineId, index: point })
        return true
      }
      if (event.key === 'End') {
        act('terrain.setSplinePoint', { splineId, index: point, snapToGround: true })
        return true
      }
      return false
    },
  }
}
