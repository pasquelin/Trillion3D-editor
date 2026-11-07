import { describe, expect, it } from 'vitest'
import { addActors } from '@/model/edits'
import { emptyLevel, meshActor } from '@/model/factory'
import { createCellEdit } from '@/model/foliageInstances'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { createTerrainFiles } from '@/runtime/terrainFiles'
import {
  foliageGroundOf,
  loadFoliageGround,
  type FoliageGround,
  type GroundHit,
} from '@/runtime/foliageGround'
import { randomStream } from '@/runtime/foliageRandom'
import { actorSurface, staticColliders, traceStatic } from '@/runtime/foliageTrace'
import { averagedHit, clearOn, fillTriangles } from './foliageBrushOps'
import { foliageType } from './foliageDefaults'
import { FILTERS, UP } from './foliage-fixtures'

const MESH = 'Models/Tree/native/full/manifest.json'

/** A 10 m crate whose top is at y = 2, and a 6 m plane laid flat at y = 0, as the factory lays one. */
function scene() {
  const crate = meshActor('box', 'Crate', {
    position: [0, 1, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  })
  const plane = meshActor('plane', 'Plane', {
    position: [20, 0, 0],
    rotation: [-90, 0, 0],
    scale: [1, 1, 1],
  })
  const ball = meshActor('sphere', 'Ball')
  return addActors(emptyLevel('Main'), [
    { ...crate, id: 'crate', size: { width: 10, height: 2, depth: 10 } },
    { ...plane, id: 'plane', size: { width: 6, height: 6 } },
    { ...ball, id: 'ball' },
  ])
}

describe('Fill on an actor', () => {
  it('covers a box’s six faces and a plane’s front, and no other shape', () => {
    const colliders = staticColliders(scene())
    const box = actorSurface(colliders, 'crate')
    expect(box?.triangles).toHaveLength(12)
    const area = (box?.triangles ?? []).reduce((sum, one) => sum + one.area, 0)
    expect(area).toBeCloseTo(2 * (10 * 10) + 4 * (10 * 2))
    const top = (box?.triangles ?? []).filter(one => one.normal.y > 0.99)
    expect(top).toHaveLength(2)
    expect(top.every(one => one.a.y === 2 && one.b.y === 2 && one.c.y === 2)).toBe(true)
    const plane = actorSurface(colliders, 'plane')
    expect(plane?.triangles).toHaveLength(2)
    expect(plane?.triangles.every(one => one.normal.y > 0.99)).toBe(true)
    expect(actorSurface(colliders, 'ball')).toBeNull()
  })

  it('fills the faces the slope range allows, at the density over their area', () => {
    const colliders = staticColliders(scene())
    const surface = actorSurface(colliders, 'crate')
    if (!surface) throw new Error('no surface')
    const type = foliageType({ id: 'tree', mesh: MESH, painting: { density: 100 } })
    const cells = createCellEdit(type.instances)
    const ground: FoliageGround = { trace: () => null, layerWeight: () => null }
    const added = fillTriangles({
      type,
      cells,
      triangles: surface.triangles,
      paintDensity: 1,
      filters: FILTERS,
      ground,
      random: randomStream(4),
    })
    // The top's 100 m² at 100 per 10 m × 10 m; the sides are 90° and the bottom 180°, past 45°.
    expect(added).toBe(100)
    const placed = cells.all().map(({ instance }) => instance)
    expect(placed.every(one => Math.abs(one.y - 2) < 1e-9)).toBe(true)
    expect(placed.every(one => Math.abs(one.x) <= 5 && Math.abs(one.z) <= 5)).toBe(true)
  })

  it('clears what stands on the actor with Shift, and leaves what stands beside it', () => {
    const surface = actorSurface(staticColliders(scene()), 'crate')
    if (!surface) throw new Error('no surface')
    const cells = createCellEdit({ chunks: [] })
    const upright = { rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 }
    cells.add({ ...upright, x: 1, y: 2, z: 1 })
    cells.add({ ...upright, x: 8, y: 0, z: 0 })
    expect(clearOn(cells, point => surface.holds(point, 0.05))).toBe(1)
    expect(cells.all().map(({ instance }) => instance.x)).toEqual([8])
  })
})

describe('Average Normal', () => {
  /** A ground tilted one way at the centre and the other way round it, the crate beside it. */
  const ground: FoliageGround = {
    trace: (x, z) => {
      const tilted = Math.hypot(x, z) < 0.05
      const normal = tilted ? { x: 0.6, y: 0.8, z: 0 } : UP
      return { y: 0, normal, surface: 'landscape', component: x > 0.2 ? 'crate' : 'landscape' }
    },
    layerWeight: () => null,
  }
  const hit: GroundHit = {
    y: 0,
    normal: { x: 0.6, y: 0.8, z: 0 },
    surface: 'landscape',
    component: 'landscape',
  }

  it('leaves the hit as it is while off, its default', () => {
    const type = foliageType({ id: 'tree', mesh: MESH })
    expect(averagedHit(type, 0, 0, hit, ground, FILTERS, randomStream(1))).toBe(hit)
  })

  it('sums the normals of its samples round the foot, the first one counted, made unit', () => {
    const type = foliageType({
      id: 'tree',
      mesh: MESH,
      placement: { averageNormal: true, averageNormalSingleComponent: false },
    })
    const averaged = averagedHit(type, 0, 0, hit, ground, FILTERS, randomStream(2))
    expect(Math.hypot(averaged.normal.x, averaged.normal.y, averaged.normal.z)).toBeCloseTo(1)
    // Ten upright samples and the tilted hit: far nearer up than the hit was.
    expect(averaged.normal.y).toBeGreaterThan(0.99)
  })

  it('with Single Component, counts only the samples that meet what the first one met', () => {
    const type = foliageType({
      id: 'tree',
      mesh: MESH,
      placement: { averageNormal: true, averageNormalSampleCount: 40 },
    })
    // Every sample lands on the crate, the first hit on the terrain: none of them counts.
    const crateOnly: FoliageGround = {
      ...ground,
      trace: () => ({ y: 0, normal: UP, surface: 'staticMesh', component: 'crate' }),
    }
    const kept = averagedHit(type, 0, 0, hit, crateOnly, FILTERS, randomStream(3))
    expect(kept.normal.x).toBeCloseTo(0.6)
    const none = averagedHit(
      { ...type, placement: { ...type.placement, averageNormalSampleCount: 0 } },
      0,
      0,
      hit,
      ground,
      FILTERS,
      randomStream(3),
    )
    expect(none).toBe(hit)
  })
})

describe('the Translucent filter', () => {
  const glassy = () => {
    const glass = meshActor('box', 'Glass', {
      position: [0, 4, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const floor = meshActor('box', 'Floor', {
      position: [0, -0.5, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    return addActors(emptyLevel('Main'), [
      { ...floor, id: 'floor', size: { width: 20, height: 1, depth: 20 } },
      {
        ...glass,
        id: 'glass',
        size: { width: 2, height: 2, depth: 2 },
        material: { ...glass.material, opacity: 0.4 },
      },
    ])
  }

  it('goes through a see-through mesh to what lies below, unless it is on', () => {
    const colliders = staticColliders(glassy())
    expect(traceStatic(colliders, 0, 0)?.actorId).toBe('floor')
    expect(traceStatic(colliders, 0, 0, true)?.actorId).toBe('glass')
  })

  it('reads a material file’s blend, an instance’s override over its parent', async () => {
    const files: Record<string, string> = {
      'Materials/Glass.mtlx': materialText(
        { ...newMaterial(), properties: { ...newMaterial().properties, blendMode: 'translucent' } },
        'Materials/Glass.mtlx',
      ),
      'Materials/GlassTint.mtlx': materialText(
        newInstance('Materials/Glass.mtlx'),
        'Materials/GlassTint.mtlx',
      ),
      'Materials/Solid.mtlx': materialText(
        { ...newInstance('Materials/Glass.mtlx'), properties: { blendMode: 'opaque' } },
        'Materials/Solid.mtlx',
      ),
    }
    const level = glassy()
    const wearing = (path: string) => ({
      ...level,
      actors: level.actors.map(actor =>
        actor.id === 'glass' && actor.kind === 'mesh'
          ? { ...actor, material: { ...actor.material, opacity: 1 }, materialFile: path }
          : actor,
      ),
    })
    const read = async (path: string) => files[path] ?? ''
    // No terrain: nothing is read but the material files.
    const terrainFiles = createTerrainFiles(async () => new Uint8Array())
    for (const [path, through] of [
      ['Materials/GlassTint.mtlx', true],
      ['Materials/Solid.mtlx', false],
    ] satisfies [string, boolean][]) {
      const worn = wearing(path)
      await loadFoliageGround(worn, terrainFiles, read)
      const hit = foliageGroundOf(worn, terrainFiles).trace(0, 0, FILTERS)
      expect(hit?.component).toBe(through ? 'floor' : 'glass')
    }
  })
})
