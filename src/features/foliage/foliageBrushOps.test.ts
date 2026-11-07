import { describe, expect, it } from 'vitest'
import type { FoliageType } from '@/model/foliage'
import { createCellEdit } from '@/model/foliageInstances'
import {
  discTarget,
  eraseDab,
  fillArea,
  instanceOn,
  invalidRefs,
  paintDab,
  placeSingle,
  posedInstance,
  reapplyDab,
  snapRefs,
  transformRefs,
  worldAllows,
} from './foliageBrushOps'
import { foliageType } from './foliageDefaults'
import type { FoliageGround, GroundHit } from '@/runtime/foliageGround'
import { tiltOf, upOf, type WorldBox } from '@/runtime/foliageMath'
import { randomScale, randomStream } from '@/runtime/foliageRandom'
import { boxBlocked } from '@/runtime/foliageTrace'
import { FILTERS, UP } from './foliage-fixtures'

/** Flat ground at `height`, every layer weighed by `weight`. */
function flat(height = 0, weight: (x: number, z: number) => number = () => 1): FoliageGround {
  return {
    trace: (): GroundHit => ({ y: height, normal: UP, surface: 'landscape' }),
    layerWeight: (x, z) => weight(x, z),
  }
}

const tree = (patch: Omit<Parameters<typeof foliageType>[0], 'id' | 'mesh'> = {}) =>
  foliageType({ id: 'tree', mesh: 'Models/Tree/native/full/manifest.json', ...patch })

const brush = { x: 0, z: 0, radius: 5 }

describe('Paint', () => {
  it('fills a brush up to the density times the Paint Density, then adds nothing more', () => {
    const type = tree({ painting: { density: 100 } })
    const cells = createCellEdit(type.instances)
    const random = randomStream(1)
    const input = { type, cells, brush, paintDensity: 1, filters: FILTERS, ground: flat(), random }
    const added = paintDab(input)
    expect(added).toBe(Math.round(discTarget(5, 100)))
    expect(paintDab(input)).toBe(0)
  })

  it('keeps instances of a type at least its Radius apart', () => {
    const type = tree({ painting: { density: 400, radius: 1.5 } })
    const cells = createCellEdit(type.instances)
    paintDab({
      type,
      cells,
      brush,
      paintDensity: 1,
      filters: FILTERS,
      ground: flat(),
      random: randomStream(2),
    })
    const placed = cells.all().map(({ instance }) => instance)
    for (const one of placed)
      for (const other of placed)
        if (one !== other)
          expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThanOrEqual(1.5)
  })

  it('places nothing out of the height range, nor on too steep a slope', () => {
    const high = tree({ placement: { height: { min: 10, max: 20 } } })
    const cells = createCellEdit(high.instances)
    const input = { cells, brush, paintDensity: 1, filters: FILTERS, random: randomStream(3) }
    expect(paintDab({ ...input, type: high, ground: flat(0) })).toBe(0)
    const steep: FoliageGround = {
      trace: () => ({
        y: 0,
        normal: { x: Math.sin(1), y: Math.cos(1), z: 0 },
        surface: 'landscape',
      }),
      layerWeight: () => null,
    }
    expect(paintDab({ ...input, type: tree(), ground: steep })).toBe(0)
  })

  it('grows only on an included layer, and never on an excluded one', () => {
    const half = (x: number) => (x < 0 ? 1 : 0)
    const included = tree({ placement: { landscapeLayers: ['r'] } })
    const cells = createCellEdit(included.instances)
    const input = { cells, brush, paintDensity: 1, filters: FILTERS, random: randomStream(4) }
    paintDab({ ...input, type: included, ground: flat(0, half) })
    expect(cells.all().every(({ instance }) => instance.x < 0)).toBe(true)

    const excluded = tree({ placement: { exclusionLandscapeLayers: ['g'] } })
    const kept = createCellEdit(excluded.instances)
    paintDab({ ...input, cells: kept, type: excluded, ground: flat(0, half) })
    expect(kept.all().length).toBeGreaterThan(0)
    expect(kept.all().every(({ instance }) => instance.x >= 0)).toBe(true)
  })

  it('lands on nothing the filters leave out', () => {
    const cells = createCellEdit({ chunks: [] })
    const nothing: FoliageGround = { trace: () => null, layerWeight: () => null }
    expect(
      paintDab({
        type: tree(),
        cells,
        brush,
        paintDensity: 1,
        filters: FILTERS,
        ground: nothing,
        random: randomStream(5),
      }),
    ).toBe(0)
  })
})

describe('Erase', () => {
  it('thins the brush down to the Erase Density, 0 taking everything', () => {
    const type = tree()
    const cells = createCellEdit(type.instances)
    paintDab({
      type,
      cells,
      brush,
      paintDensity: 1,
      filters: FILTERS,
      ground: flat(),
      random: randomStream(6),
    })
    eraseDab({ type, cells, brush, eraseDensity: 0.5, random: randomStream(7) })
    expect(cells.inside(brush)).toHaveLength(Math.round(discTarget(5, 50)))
    eraseDab({ type, cells, brush, eraseDensity: 0, random: randomStream(8) })
    expect(cells.inside(brush)).toHaveLength(0)
  })
})

describe('the instance a placement makes', () => {
  it('stands on the ground, lifted by its Z offset along its own up', () => {
    const type = tree({ placement: { zOffset: { min: 2, max: 2 }, alignToNormal: false } })
    const hit: GroundHit = { y: 3, normal: UP, surface: 'landscape' }
    const made = instanceOn(type, 1, 1, hit, randomStream(9))
    expect(made.y).toBeCloseTo(5)
    expect(made.offset).toBe(2)
  })

  it('tilts with the ground, but never past the align max angle', () => {
    const slope = { x: Math.sin(0.8), y: Math.cos(0.8), z: 0 }
    const hit: GroundHit = { y: 0, normal: slope, surface: 'landscape' }
    const free = instanceOn(tree({ placement: { randomYaw: false } }), 0, 0, hit, randomStream(10))
    expect(tiltOf(upOf({ x: free.rx, y: free.ry, z: free.rz }))).toBeCloseTo(
      0.8 * (180 / Math.PI),
      3,
    )
    const capped = instanceOn(
      tree({ placement: { randomYaw: false, alignMaxAngle: 20 } }),
      0,
      0,
      hit,
      randomStream(10),
    )
    expect(tiltOf(upOf({ x: capped.rx, y: capped.ry, z: capped.rz }))).toBeCloseTo(20, 3)
  })

  it('draws the scales by the scaling mode, Scale Z being the height', () => {
    const scaled = (scaling: FoliageType['painting']['scaling']) =>
      randomScale(
        {
          scaling,
          scaleX: { min: 1, max: 2 },
          scaleY: { min: 3, max: 4 },
          scaleZ: { min: 5, max: 6 },
        },
        randomStream(11),
      )
    const uniform = scaled('uniform')
    expect(uniform.sx).toBe(uniform.sy)
    expect(uniform.sx).toBe(uniform.sz)
    const lockXZ = scaled('lockXZ')
    // X and Z drawn by one number: the same place in their ranges.
    expect(lockXZ.sx - 1).toBeCloseTo(lockXZ.sy - 5)
  })
})

describe('Reapply', () => {
  it('draws the flagged settings again and removes what the rules now refuse', () => {
    const type = tree()
    const cells = createCellEdit(type.instances)
    paintDab({
      type,
      cells,
      brush,
      paintDensity: 1,
      filters: FILTERS,
      ground: flat(),
      random: randomStream(12),
    })
    const big = tree({ painting: { scaleX: { min: 3, max: 3 } } })
    reapplyDab({
      type: big,
      cells,
      brush,
      flags: new Set(['scale']),
      filters: FILTERS,
      ground: flat(),
      random: randomStream(13),
      done: new Set(),
    })
    expect(cells.all().every(({ instance }) => instance.sx === 3)).toBe(true)
    const result = reapplyDab({
      type: tree({ placement: { height: { min: 5, max: 10 } } }),
      cells,
      brush,
      flags: new Set(['height']),
      filters: FILTERS,
      ground: flat(),
      random: randomStream(14),
      done: new Set(),
    })
    expect(result.removed).toBeGreaterThan(0)
    expect(cells.inside(brush)).toHaveLength(0)
  })
})

describe('Single and Fill', () => {
  it('places one instance where it is asked, not within the radius of another', () => {
    const type = tree({ painting: { radius: 2 } })
    const cells = createCellEdit(type.instances)
    const input = { type, cells, filters: FILTERS, ground: flat(), random: randomStream(15) }
    expect(placeSingle({ ...input, x: 0, z: 0 })).toBe(true)
    expect(placeSingle({ ...input, x: 1, z: 0 })).toBe(false)
    expect(placeSingle({ ...input, x: 3, z: 0 })).toBe(true)
  })

  it('covers an area at the density times the Paint Density', () => {
    const type = tree({ painting: { density: 10 } })
    const cells = createCellEdit(type.instances)
    const area = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }
    const added = fillArea({
      type,
      cells,
      area,
      paintDensity: 0.5,
      filters: FILTERS,
      ground: flat(),
      random: randomStream(16),
    })
    expect(added).toBe(500)
  })
})

describe('the selection’s edits', () => {
  it('finds the instances the ground left floating, and drops them back onto it', () => {
    const type = tree()
    const cells = createCellEdit(type.instances)
    placeSingle({
      type,
      cells,
      x: 0,
      z: 0,
      filters: FILTERS,
      ground: flat(0),
      random: randomStream(17),
    })
    expect(invalidRefs(cells, flat(0), FILTERS)).toHaveLength(0)
    const lowered = flat(-2)
    const invalid = invalidRefs(cells, lowered, FILTERS)
    expect(invalid).toHaveLength(1)
    const [snapped] = snapRefs(type, cells, invalid, lowered, FILTERS)
    expect(snapped && cells.get(snapped)?.y).toBeCloseTo(-2)
  })

  it('moves, turns and scales the selection', () => {
    const type = tree({ placement: { randomYaw: false } })
    const cells = createCellEdit(type.instances)
    placeSingle({
      type,
      cells,
      x: 0,
      z: 0,
      filters: FILTERS,
      ground: flat(0),
      random: randomStream(18),
    })
    const refs = cells.all().map(({ ref }) => ref)
    const moved = transformRefs(cells, refs, { offset: { x: 40, y: 1, z: 0 }, scale: 2, yaw: 90 })
    const [ref] = moved
    const instance = ref ? cells.get(ref) : undefined
    expect(instance?.x).toBeCloseTo(40)
    expect(instance?.y).toBeCloseTo(1)
    expect(instance?.sx).toBeCloseTo(2)
    expect(Math.abs(instance?.ry ?? 0)).toBeCloseTo(Math.PI / 2)
  })
})

describe('the gizmo on the selection', () => {
  it('turns and scales an instance about the pivot, then moves it, from where the drag found it', () => {
    const from = { x: 2, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 }
    const quarter = Math.PI / 2
    const posed = posedInstance(from, {
      pivot: { x: 0, y: 0, z: 0 },
      offset: { x: 0, y: 1, z: 0 },
      rotation: [
        Math.cos(quarter),
        0,
        Math.sin(quarter),
        0,
        1,
        0,
        -Math.sin(quarter),
        0,
        Math.cos(quarter),
      ],
      scale: { x: 2, y: 2, z: 2 },
    })
    expect(posed.x).toBeCloseTo(0)
    expect(posed.z).toBeCloseTo(-4)
    expect(posed.y).toBeCloseTo(1)
    expect(posed.ry).toBeCloseTo(quarter)
    expect(posed.sx).toBe(2)
  })
})

describe('Collision With World', () => {
  /** Flat ground with a 2 m crate standing from x 1 to 3, as `boxBlocked` reads the scene. */
  const crate: WorldBox = { min: { x: 1, y: 0, z: -1 }, max: { x: 3, y: 2, z: 1 } }
  const withCrate: FoliageGround = {
    ...flat(),
    blocked: box => boxBlocked([{ bounds: crate }], box),
  }
  const at = (x: number) => ({
    x,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    offset: 0,
    tag: 0,
  })

  it('refuses an instance whose box sinks into a scene mesh, only when the type asks', () => {
    const careful = tree({ placement: { collisionWithWorld: true } })
    expect(worldAllows(careful, at(1.2), withCrate, FILTERS)).toBe(false)
    expect(worldAllows(careful, at(-3), withCrate, FILTERS)).toBe(true)
    expect(worldAllows(tree(), at(1.2), withCrate, FILTERS)).toBe(true)
  })

  it('shrinks the box by the Collision Scale, so a near miss passes', () => {
    // The stand-in box is a metre wide: at 0.4 its edge reaches 0.9, at 0.5 it reaches 1.
    const tight = tree({
      placement: { collisionWithWorld: true, collisionScale: { x: 0.1, y: 0.1, z: 1 } },
    })
    expect(worldAllows(tight, at(0.8), withCrate, FILTERS)).toBe(true)
    const wide = tree({ placement: { collisionWithWorld: true } })
    expect(worldAllows(wide, at(0.8), withCrate, FILTERS)).toBe(false)
  })

  it('refuses a foot that overhangs a ledge', () => {
    // A 3 m step down past x = 0: an instance at the edge has nothing under one side.
    const ledge: FoliageGround = {
      ...flat(),
      trace: x => ({ y: x > 0 ? -3 : 0, normal: UP, surface: 'landscape' }),
    }
    const careful = tree({ placement: { collisionWithWorld: true } })
    expect(worldAllows(careful, at(-0.1), ledge, FILTERS)).toBe(false)
    expect(worldAllows(careful, at(-2), ledge, FILTERS)).toBe(true)
  })

  it('keeps Paint, Single and Fill off the scene meshes', () => {
    const type = tree({ placement: { collisionWithWorld: true } })
    const cells = createCellEdit(type.instances)
    const random = randomStream(40)
    paintDab({
      type,
      cells,
      brush: { x: 2, z: 0, radius: 4 },
      paintDensity: 1,
      filters: FILTERS,
      ground: withCrate,
      random,
    })
    fillArea({
      type,
      cells,
      area: { minX: -4, minZ: -4, maxX: 6, maxZ: 4 },
      paintDensity: 1,
      filters: FILTERS,
      ground: withCrate,
      random,
    })
    expect(
      placeSingle({ type, cells, x: 2, z: 0, filters: FILTERS, ground: withCrate, random }),
    ).toBe(false)
    expect(cells.all().length).toBeGreaterThan(0)
    for (const { instance } of cells.all())
      expect(
        instance.x + 0.45 <= crate.min.x ||
          instance.x - 0.45 >= crate.max.x ||
          Math.abs(instance.z) >= 1.45,
      ).toBe(true)
  })

  it('takes away, with Reapply, what now sinks into a mesh', () => {
    const type = tree()
    const cells = createCellEdit(type.instances)
    cells.add(at(2))
    cells.add(at(-3))
    const result = reapplyDab({
      type: tree({ placement: { collisionWithWorld: true } }),
      cells,
      brush,
      flags: new Set(['collisionWithWorld']),
      filters: FILTERS,
      ground: withCrate,
      random: randomStream(41),
      done: new Set(),
    })
    expect(result.removed).toBe(1)
    expect(cells.all().map(({ instance }) => instance.x)).toEqual([-3])
  })
})

describe('Reapply’s density', () => {
  const painted = () => {
    const type = tree({ painting: { density: 100 } })
    const cells = createCellEdit(type.instances)
    paintDab({
      type,
      cells,
      brush,
      paintDensity: 1,
      filters: FILTERS,
      ground: flat(),
      random: randomStream(50),
    })
    return { cells, count: cells.inside(brush).length }
  }
  const reapply = (
    factor: number,
    cells: ReturnType<typeof createCellEdit>,
    snapshot: ReturnType<typeof createCellEdit>,
    done = new Set<string>(),
  ) =>
    reapplyDab({
      type: tree({ painting: { density: 100, densityAdjustmentFactor: factor } }),
      cells,
      brush,
      flags: new Set(['density']),
      filters: FILTERS,
      ground: flat(),
      random: randomStream(51),
      done,
      snapshot,
    })

  it('halves the brush at a factor of 0.5, and a second pass of the stroke takes no more', () => {
    const { cells, count } = painted()
    const snapshot = createCellEdit({ chunks: cells.chunks() })
    const done = new Set<string>()
    expect(reapply(0.5, cells, snapshot, done).removed).toBe(count - Math.round(count * 0.5))
    expect(reapply(0.5, cells, snapshot, done).removed).toBe(0)
    expect(cells.inside(brush).length).toBe(Math.round(count * 0.5))
  })

  it('adds towards the factor above 1, up to what the stroke found times the factor', () => {
    const { cells, count } = painted()
    const snapshot = createCellEdit({ chunks: cells.chunks() })
    const result = reapply(2, cells, snapshot)
    expect(result.added).toBeGreaterThan(0)
    expect(cells.inside(brush).length).toBeLessThanOrEqual(count * 2)
  })

  it('leaves the brush be at a factor of 1', () => {
    const { cells, count } = painted()
    const snapshot = createCellEdit({ chunks: cells.chunks() })
    expect(reapply(1, cells, snapshot)).toMatchObject({ added: 0, removed: 0 })
    expect(cells.inside(brush).length).toBe(count)
  })
})

describe('the pen’s pressure', () => {
  it('paints and erases less under a lighter hand', () => {
    const type = tree({ painting: { density: 400 } })
    const full = createCellEdit(type.instances)
    const light = createCellEdit(type.instances)
    const input = { type, brush, paintDensity: 1, filters: FILTERS, ground: flat() }
    const heavy = paintDab({ ...input, cells: full, random: randomStream(60) })
    const soft = paintDab({ ...input, cells: light, random: randomStream(60), pressure: 0.5 })
    expect(soft).toBeLessThan(heavy)
    expect(soft).toBeGreaterThan(0)
    const before = light.inside(brush).length
    const taken = eraseDab({
      type,
      cells: light,
      brush,
      eraseDensity: 0,
      random: randomStream(61),
      pressure: 0.5,
    })
    expect(taken).toBe(Math.round(before * 0.5))
  })
})
