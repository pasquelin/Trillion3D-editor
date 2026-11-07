import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { parseLevel } from '@/model/level'
import { splineEditOf, splinesOn } from '@/model/landscapeEdits'
import { terrainOf } from '@/model/worldEdits'
import { openLevel, redoLevel, requireLevel, undoLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { TERRAIN_ACTIONS } from './actions'
import { flatTerrain, heightAt } from './landscape-fixtures'
import { SCULPT_ACTIONS } from './sculptActions'
import { SPLINE_ACTIONS } from './splineActions'
import { useSplineSelection } from './splineSelection'
import { editorTerrainFiles } from './terrainProject'
import { SPLINE_EDIT_NAME } from './terrainOps'

async function road(id: string): Promise<string> {
  const made = await runAction('terrain.addSpline', {
    id,
    points: [
      { x: -12, z: 0, y: 3, width: 4, sideFalloff: 2 },
      { x: 12, z: 0, y: 3, width: 4, sideFalloff: 2 },
    ],
    endFalloff: 2,
  })
  if (!made.ok) throw new Error(made.error)
  return splinesOn(requireLevel(), id)[0]?.id ?? ''
}

beforeAll(() => {
  if (!actionNamed('terrain.create')) registerActions(TERRAIN_ACTIONS)
  if (!actionNamed('terrain.ramp')) registerActions(SCULPT_ACTIONS)
  if (!actionNamed('terrain.addSpline')) registerActions(SPLINE_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  useSplineSelection.setState({ splineId: null, point: null })
})

describe('Landscape splines saved in the scene', () => {
  it('opens a scene saved before splines, and keeps one saved with them', () => {
    const before = parseLevel(emptyLevel('Old'))
    expect(before.ok && before.level.landscape).toBeUndefined()
    const saved = parseLevel({ ...emptyLevel('New'), landscape: { splines: [] } })
    expect(saved.ok && saved.level.landscape).toEqual({
      splines: [],
      splineEdits: [],
      layerInfos: [],
    })
  })

  it('saves a spline with the ground’s height and default sizes where none is given', async () => {
    const id = await flatTerrain()
    const made = await runAction('terrain.addSpline', { id, points: [{ x: 2, z: 3 }] })
    expect(made.ok).toBe(true)
    const [spline] = splinesOn(requireLevel(), id)
    expect(spline?.points).toEqual([{ x: 2, z: 3, y: 0, width: 20, sideFalloff: 10 }])
    expect(spline).toMatchObject({ endFalloff: 20, raise: true, lower: true, paint: null })
    expect(useSplineSelection.getState()).toEqual({ splineId: spline?.id, point: 0 })
  })

  it('inserts, moves and removes control points, each one undo step', async () => {
    const id = await flatTerrain()
    const splineId = await road(id)
    await runAction('terrain.insertSplinePoint', { splineId, index: 1, x: 0, z: 4, width: 10 })
    expect(splinesOn(requireLevel(), id)[0]?.points.map(point => point.x)).toEqual([-12, 0, 12])
    expect(splinesOn(requireLevel(), id)[0]?.points[1]).toMatchObject({ width: 10, sideFalloff: 2 })
    await runAction('terrain.setSplinePoint', { splineId, index: 1, z: 6, sideFalloff: 5 })
    expect(splinesOn(requireLevel(), id)[0]?.points[1]).toMatchObject({ z: 6, sideFalloff: 5 })
    await runAction('terrain.removeSplinePoint', { splineId, index: 0 })
    expect(splinesOn(requireLevel(), id)[0]?.points).toHaveLength(2)
    undoLevel()
    expect(splinesOn(requireLevel(), id)[0]?.points).toHaveLength(3)
    undoLevel()
    expect(splinesOn(requireLevel(), id)[0]?.points[1]).toMatchObject({ z: 4, sideFalloff: 2 })
  })

  it('gives an inserted point the mean size of its neighbours', async () => {
    const id = await flatTerrain()
    const splineId = await road(id)
    await runAction('terrain.setSplinePoint', { splineId, index: 1, width: 12 })
    await runAction('terrain.insertSplinePoint', { splineId, index: 1, x: 0, z: 0 })
    expect(splinesOn(requireLevel(), id)[0]?.points[1]).toMatchObject({ width: 8, sideFalloff: 2 })
  })

  it('removes the spline with its last point', async () => {
    const id = await flatTerrain()
    await runAction('terrain.addSpline', { id, points: [{ x: 0, z: 0 }] })
    const splineId = splinesOn(requireLevel(), id)[0]?.id ?? ''
    await runAction('terrain.removeSplinePoint', { splineId, index: 0 })
    expect(splinesOn(requireLevel(), id)).toHaveLength(0)
    expect(useSplineSelection.getState().splineId).toBeNull()
  })

  it('applies the splines into a reserved « Splines » layer, redrawn whole each time', async () => {
    const id = await flatTerrain()
    const splineId = await road(id)
    const first = await runAction('terrain.applySplines', { id })
    expect(first.ok).toBe(true)
    const editId = splineEditOf(requireLevel(), id)
    expect(terrainOf(requireLevel(), id).edits.find(edit => edit.id === editId)?.name).toBe(
      SPLINE_EDIT_NAME,
    )
    expect(await heightAt(id, 0, 0)).toBeCloseTo(3, 3)
    // Moved 8 m aside: the old road goes with the redraw, the new one is laid.
    await runAction('terrain.updateSpline', {
      splineId,
      points: [
        { x: -12, z: 8, y: 3, width: 4, sideFalloff: 2 },
        { x: 12, z: 8, y: 3, width: 4, sideFalloff: 2 },
      ],
    })
    await runAction('terrain.applySplines', { id })
    expect(splineEditOf(requireLevel(), id)).toBe(editId)
    expect(terrainOf(requireLevel(), id).edits).toHaveLength(2)
    expect(await heightAt(id, 0, 0)).toBe(0)
    expect(await heightAt(id, 0, 8)).toBeCloseTo(3, 3)
    undoLevel()
    expect(await heightAt(id, 0, 0)).toBeCloseTo(3, 3)
    redoLevel()
    expect(await heightAt(id, 0, 8)).toBeCloseTo(3, 3)
  })

  it('wipes the road of a removed spline at the next apply', async () => {
    const id = await flatTerrain()
    const splineId = await road(id)
    await runAction('terrain.applySplines', { id })
    await runAction('terrain.removeSpline', { splineId })
    expect(await heightAt(id, 0, 0)).toBeCloseTo(3, 3)
    await runAction('terrain.applySplines', { id })
    expect(await heightAt(id, 0, 0)).toBe(0)
  })

  it('paints a spline’s layer along it as it is applied', async () => {
    const id = await flatTerrain()
    const splineId = await road(id)
    await runAction('terrain.updateSpline', { splineId, paint: 'g' })
    await runAction('terrain.applySplines', { id })
    expect(terrainOf(requireLevel(), id).groundWeights).not.toBeNull()
    undoLevel()
    expect(terrainOf(requireLevel(), id).groundWeights).toBeNull()
  })

  it('takes a removed terrain’s splines with it', async () => {
    const id = await flatTerrain()
    await road(id)
    await runAction('terrain.remove', { id })
    expect(requireLevel().landscape?.splines).toHaveLength(0)
  })
})
