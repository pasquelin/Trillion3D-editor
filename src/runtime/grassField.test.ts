import { describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import type { GrassVariety } from '@/model/foliage'
import { createCellEdit, instanceCount } from '@/model/foliageInstances'
import { withLayers } from '@/model/worldEdits'
import { reliefLayer } from '@shared/domain/world'
import type { FoliageGround } from './foliageGround'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import type { DrawnSet } from './foliageSurface'
import { createGrassField, grownCell } from './grassField'
import { createTerrainFiles } from './terrainFiles'

/** Flat ground painted all over, for the field: its terrain files are never read. */
const painted: FoliageGround = {
  trace: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'landscape' }),
  layerWeight: () => 1,
}

vi.mock('./foliageGround', () => ({
  loadFoliageGround: async () => {},
  foliageGroundOf: () => painted,
}))

/** Flat ground whose red layer is painted on x < 16 only. */
const ground: FoliageGround = {
  trace: () => ({ y: 2, normal: { x: 0, y: 1, z: 0 }, surface: 'landscape' }),
  layerWeight: (x, _z, channel) => (channel === 'r' && x < 16 ? 1 : 0),
}

const variety = grassVariety({ mesh: 'Models/Blade/native/full/manifest.json', density: 100 })
const meadow = grassType({ id: 'meadow', layer: 'r', varieties: [variety] })

describe('the grass of a paint layer', () => {
  it('grows where its layer is painted, at the variety’s density, on the ground', () => {
    const chunk = grownCell(meadow, variety, 0, 0, 0, ground)
    const grown = chunk
      ? createCellEdit({ chunks: [chunk] })
          .all()
          .map(({ instance }) => instance)
      : []
    // Half the 32 m cell is painted, one blade a square metre: about 512.
    expect(grown.length).toBeGreaterThan(450)
    expect(grown.length).toBeLessThan(560)
    expect(grown.every(instance => instance.x < 16 && instance.y === 2)).toBe(true)
  })

  it('grows the same cell the same way every time', () => {
    const first = grownCell(meadow, variety, 0, 3, 4, ground)
    const again = grownCell(meadow, variety, 0, 3, 4, ground)
    expect(again?.payload).toBe(first?.payload)
  })

  it('grows only at the layer weights its allowed range keeps: above the first, up to the second', () => {
    /** Flat ground whose red layer weighs 0.25 on x < 16 and 0.75 past it. */
    const graded: FoliageGround = {
      trace: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'landscape' }),
      layerWeight: (x, _z, channel) => (channel === 'r' ? (x < 16 ? 0.25 : 0.75) : 0),
    }
    const xsOf = (allowedDensityRange: [number, number]) => {
      const kept = { ...variety, allowedDensityRange }
      const chunk = grownCell(meadow, kept, 0, 0, 0, graded)
      return chunk
        ? createCellEdit({ chunks: [chunk] })
            .all()
            .map(({ instance }) => instance.x)
        : []
    }
    // The light paint alone, the heavy alone, neither: the first weight itself is left out.
    expect(xsOf([0, 0.5]).every(x => x < 16)).toBe(true)
    expect(xsOf([0.5, 1]).every(x => x >= 16)).toBe(true)
    expect(xsOf([0.5, 1]).length).toBeGreaterThan(0)
    expect(xsOf([0.25, 0.7])).toEqual([])
  })

  it('grows nothing on another layer', () => {
    const elsewhere = grassType({ ...meadow, layer: 'g' })
    expect(grownCell(elsewhere, variety, 0, 0, 0, ground)).toBeNull()
  })
})

describe('the grass grown denser than its density', () => {
  /** The middle of the terrain. */
  const EYE = { x: 32, z: 32 }

  const bladesOf = (sets: readonly DrawnSet[] | null) =>
    (sets ?? []).reduce((sum, set) => sum + instanceCount(set.instances), 0)

  /** A field of one grass type on a 64 m terrain, the nine cells its edges reach, at `scale()`. */
  async function fieldOf(
    enableDensityScaling: boolean,
    scale: () => number,
    varieties: readonly GrassVariety[] = [
      grassVariety({ mesh: 'Models/Blade/native/full/manifest.json', density: 100 }),
    ],
  ) {
    const blades = grassType({ id: 'blades', enableDensityScaling, varieties })
    const terrain = reliefLayer(
      { assetId: 'h.exr' },
      { id: 't', origin: { x: 0, z: 0 }, size: { x: 64, z: 64 } },
    )
    const level = withLayers(
      { ...emptyLevel('Meadow'), foliage: { types: [], volumes: [], grass: [blades] } },
      [terrain],
    )
    const field = createGrassField(
      createTerrainFiles(async () => new Uint8Array()),
      () => {},
      scale,
    )
    field.sync(level)
    // The ground is read once its files are: a turn of the loop.
    await new Promise(resolve => setTimeout(resolve, 0))
    return field
  }

  /** What is drawn once every cell the eye wants has grown, and how many updates it took. */
  function grownAll(field: Awaited<ReturnType<typeof fieldOf>>) {
    let sets: readonly DrawnSet[] = []
    let updates = 0
    do {
      sets = field.update(EYE) ?? sets
      updates += 1
    } while (field.growing())
    return { blades: bladesOf(sets), updates, sets }
  }

  it('grows a scalable type that many times denser over 1, a few cells a frame', async () => {
    let scale = 1
    const field = await fieldOf(true, () => scale)
    const base = grownAll(field)
    // 1 024 blades a 32 m cell at 100 per 10 m × 10 m, four cells a frame.
    expect([base.blades, base.updates]).toEqual([9 * 1024, 3])
    scale = 2
    const halfway = bladesOf(field.update(EYE))
    // Four cells grown again, the five others drawn as they were until their turn.
    expect(field.growing()).toBe(true)
    expect(halfway).toBeGreaterThan(base.blades)
    const denser = grownAll(field)
    expect(denser.blades).toBeGreaterThan(halfway)
    expect(denser.blades / base.blades).toBeCloseTo(2, 1)
    // Under 1, it grows as its density says: the surface thins it.
    scale = 0.5
    expect(grownAll(field).blades).toBe(base.blades)
  })

  it('tells the surface whether a variety’s copies cast shadows', async () => {
    const shadowless = grassVariety({
      mesh: 'Models/Blade/native/full/manifest.json',
      density: 100,
      castShadow: false,
    })
    const { sets } = grownAll(await fieldOf(true, () => 1, [variety, shadowless]))
    expect(sets.map(set => set.castShadow)).toEqual([true, false])
  })

  it('leaves a type without density scaling at its own density', async () => {
    let scale = 1
    const field = await fieldOf(false, () => scale)
    const before = grownAll(field).sets
    scale = 3
    const after = field.update(EYE) ?? before
    // The same cells, none grown again.
    const chunksOf = (sets: readonly DrawnSet[]) => sets.flatMap(set => set.instances.chunks)
    expect(chunksOf(after).every((chunk, at) => chunk === chunksOf(before)[at])).toBe(true)
    expect(chunksOf(after)).toHaveLength(9)
    expect(field.growing()).toBe(false)
  })

  it('leaves the blades to the engine: none grown here, the models beside them as before', async () => {
    const model = grassVariety({ mesh: 'Models/Blade/native/full/manifest.json', density: 100 })
    const alone = grownAll(await fieldOf(true, () => 1, [bladesVariety()]))
    expect([alone.blades, alone.sets]).toEqual([0, []])
    const mixed = grownAll(await fieldOf(true, () => 1, [bladesVariety(), model]))
    // The model's set alone, at its rank among both, which seeds its cells.
    expect(mixed.sets.map(set => set.id)).toEqual(['grass:blades:1'])
    expect(mixed.blades).toBe(9 * 1024)
  })
})
