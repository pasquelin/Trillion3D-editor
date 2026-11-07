import { describe, expect, it } from 'vitest'
import type { FoliageBlockingVolume } from '@/model/foliage'
import { createCellEdit } from '@/model/foliageInstances'
import type { FoliageGround } from '@/runtime/foliageGround'
import { randomStream } from '@/runtime/foliageRandom'
import { foliageBlockingVolume, foliageType, foliageVolume } from './foliageDefaults'
import { curveAt } from '@/model/curve'
import {
  blockedAt,
  falloffFilters,
  resimulateVolume,
  scaleForAge,
  simulate,
} from './foliageSimulation'

const ground: FoliageGround = {
  trace: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'landscape' }),
  layerWeight: () => null,
}
const area = { minX: 0, minZ: 0, maxX: 60, maxZ: 60 }
const oak = foliageType({ id: 'oak', mesh: 'Models/Oak/native/full/manifest.json' })
const fern = foliageType({
  id: 'fern',
  mesh: 'Models/Fern/native/full/manifest.json',
  procedural: { canGrowInShade: true, spawnsInShade: true, collisionRadius: 0.3 },
})

describe('the procedural simulation', () => {
  it('grows the same forest from the same seed, another from another', () => {
    const first = simulate([oak], area, 42)
    expect(first.length).toBeGreaterThan(0)
    expect(simulate([oak], area, 42).map(plant => [plant.x, plant.z])).toEqual(
      first.map(plant => [plant.x, plant.z]),
    )
    expect(simulate([oak], area, 43).map(plant => plant.x)).not.toEqual(first.map(plant => plant.x))
  })

  it('leaves no two plants inside each other’s collision radius', () => {
    const plants = simulate([oak], area, 7)
    for (const one of plants)
      for (const other of plants) {
        if (one === other) continue
        const reach =
          one.type.procedural.collisionRadius * one.scale +
          other.type.procedural.collisionRadius * other.scale
        expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThanOrEqual(reach - 1e-6)
      }
  })

  it('grows shade plants among the others, in a second pass', () => {
    const plants = simulate([oak, fern], area, 5)
    expect(plants.some(plant => plant.type.id === 'fern')).toBe(true)
    expect(plants.some(plant => plant.type.id === 'oak')).toBe(true)
  })
})

describe('Resimulate', () => {
  it('replaces what the volume grew and leaves the painted instances', () => {
    const painted = createCellEdit({ chunks: [] })
    painted.add({ x: 1, y: 0, z: 1, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 })
    const type = { ...oak, instances: { chunks: painted.chunks() } }
    const volume = foliageVolume({
      id: 'v',
      tag: 3,
      origin: { x: 0, z: 0 },
      size: { x: 60, z: 60 },
      types: ['oak'],
    })
    const once = resimulateVolume(volume, [type], ground).get('oak')
    if (!once) throw new Error('no instances')
    const twice = resimulateVolume(volume, [{ ...type, instances: once }], ground).get('oak')
    if (!twice) throw new Error('no instances')
    const tags = (instances: typeof once) =>
      createCellEdit(instances)
        .all()
        .map(({ instance }) => instance.tag)
    expect(tags(once).filter(tag => tag === 0)).toHaveLength(1)
    expect(tags(twice).filter(tag => tag === 3)).toHaveLength(
      tags(once).filter(tag => tag === 3).length,
    )
    expect(tags(twice).filter(tag => tag === 0)).toHaveLength(1)
  })
})

describe('the forest’s dice', () => {
  it('draw what they always drew for a seed, so a saved volume grows the same forest', () => {
    const random = randomStream(42)
    expect([random(), random(), random(), random()].map(value => value.toFixed(9))).toEqual([
      '0.601103752',
      '0.448290559',
      '0.852465793',
      '0.669734041',
    ])
  })
})

describe('the Scale Curve', () => {
  it('reads straight between its keys and holds its ends', () => {
    const keys = [
      { t: 0, value: 0 },
      { t: 0.5, value: 1 },
      { t: 1, value: 0.5 },
    ]
    expect(curveAt(keys, 0.25)).toBeCloseTo(0.5)
    expect(curveAt(keys, 0.75)).toBeCloseTo(0.75)
    expect(curveAt(keys, -1)).toBe(0)
    expect(curveAt(keys, 2)).toBe(0.5)
  })

  it('sizes a plant by its age through the curve, at full size with no Max Age', () => {
    const early = foliageType({
      id: 'early',
      mesh: oak.mesh,
      procedural: {
        maxAge: 10,
        proceduralScale: { min: 1, max: 3 },
        scaleCurve: [
          { t: 0, value: 0 },
          { t: 0.2, value: 1 },
          { t: 1, value: 1 },
        ],
      },
    })
    // At a fifth of its life it is grown; the default linear (0, 0)–(1, 1) would give 1.4.
    expect(scaleForAge(early, 2)).toBeCloseTo(3)
    expect(scaleForAge(oak, 5)).toBeCloseTo(2)
    expect(scaleForAge({ ...oak, procedural: { ...oak.procedural, maxAge: 0 } }, 0)).toBe(3)
  })
})

describe('the density falloff and the blocking volumes', () => {
  const box = { origin: { x: 0, z: 0 }, size: { x: 60, z: 60 } }
  const falloff = {
    useCurve: true,
    curve: [
      { t: 0, value: 1 },
      { t: 1, value: 0 },
    ],
  }

  it('keeps every plant at the centre and none at the edge, the curve on', () => {
    expect(falloffFilters(falloff, box, 30, 30)).toBe(false)
    expect(falloffFilters(falloff, box, 60, 30)).toBe(true)
    expect(falloffFilters({ ...falloff, useCurve: false }, box, 60, 30)).toBe(false)
  })

  it('blocks a volume inside the box, every one when it names none, and through its curve', () => {
    const blocking = foliageBlockingVolume({
      id: 'b',
      origin: { x: 10, z: 10 },
      size: { x: 10, z: 10 },
      volume: 'v',
    })
    expect(blockedAt([blocking], 'v', 15, 15)).toBe(true)
    expect(blockedAt([blocking], 'other', 15, 15)).toBe(false)
    expect(blockedAt([{ ...blocking, volume: null }], 'other', 15, 15)).toBe(true)
    expect(blockedAt([blocking], 'v', 25, 15)).toBe(false)
    const soft = { ...blocking, densityFalloff: falloff }
    expect(blockedAt([soft], 'v', 15, 15)).toBe(false)
    expect(blockedAt([soft], 'v', 20, 15)).toBe(true)
  })

  it('grows nothing in a blocking volume, and fewer towards the edge with a falloff', () => {
    const volume = foliageVolume({ id: 'v', tag: 1, ...box, types: ['oak'] })
    const all = (types: typeof oak, blocking: FoliageBlockingVolume[] = []) =>
      createCellEdit(
        resimulateVolume(volume, [types], ground, blocking).get('oak') ?? { chunks: [] },
      )
        .all()
        .map(({ instance }) => instance)
    const free = all(oak)
    const blocked = all(oak, [
      foliageBlockingVolume({ id: 'b', origin: { x: 0, z: 0 }, size: { x: 30, z: 60 } }),
    ])
    expect(free.some(one => one.x < 30)).toBe(true)
    expect(blocked.some(one => one.x < 30)).toBe(false)
    expect(blocked.length).toBe(free.filter(one => one.x > 30).length)
    const faded = all({ ...oak, procedural: { ...oak.procedural, densityFalloff: falloff } })
    const rim = (list: typeof free) => list.filter(one => Math.hypot(one.x - 30, one.z - 30) > 24)
    expect(faded.length).toBeLessThan(free.length)
    expect(rim(faded).length).toBeLessThan(rim(free).length / 2)
  })
})
