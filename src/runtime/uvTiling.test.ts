import { describe, expect, it } from 'vitest'
import { meshActor } from '@/model/factory'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { meshGeometry } from './build'
import { placeUvs, uvPlacement, type UvPlacement } from './uvTiling'

/** An engine vertex list's reading and writing, over plain numbers. */
function attribute(values: number[], size: number) {
  return {
    values,
    count: values.length / size,
    needsUpdate: false,
    getX: (i: number) => values[i * size] ?? 0,
    getY: (i: number) => values[i * size + 1] ?? 0,
    getZ: (i: number) => values[i * size + 2] ?? 0,
    setXY(i: number, x: number, y: number) {
      values[i * size] = x
      values[i * size + 1] = y
    },
  }
}

function geometry(lists: Record<string, ReturnType<typeof attribute>>) {
  const shape = {
    getAttribute: (name: string) => lists[name],
    toNonIndexed: () => shape,
    dispose: () => {},
  }
  return shape
}

const REST = { offsetU: 0, offsetV: 0, rotation: 0 }
const stretched = (more: Partial<UvPlacement> = {}): UvPlacement => ({
  mode: 'stretch',
  tiles: 1,
  ...REST,
  ...more,
})
const repeated = (tiles: number, more: Partial<UvPlacement> = {}): UvPlacement => ({
  mode: 'repeat',
  tiles,
  ...REST,
  ...more,
})
const onWorld = (tiles: number, more: Partial<UvPlacement> = {}): UvPlacement => ({
  mode: 'world',
  tiles,
  ...REST,
  ...more,
})

const sizes =
  (given: Record<string, number>) =>
  (name: string, fallback: number): number =>
    given[name] ?? fallback

describe('maps repeated per metre (ADS’s tilesPerMetre)', () => {
  it('reads a floor by x and z, the origin at the centre of a tile', () => {
    // Two corners of a 4 m floor, facing up.
    const uv = attribute([0, 0, 1, 1], 2)
    const shape = geometry({
      uv,
      position: attribute([-2, 0, -2, 2, 0, 2], 3),
      normal: attribute([0, 1, 0, 0, 1, 0], 3),
    })

    placeUvs(shape, 'box', sizes({}), repeated(1))

    expect(uv.values).toEqual([-1.5, -1.5, 2.5, 2.5])
    expect(uv.needsUpdate).toBe(true)
  })

  it('reads a wall facing X by z and y, so the pattern carries round the corner', () => {
    const uv = attribute([0, 0], 2)
    const shape = geometry({
      uv,
      position: attribute([0.5, 1, -0.25], 3),
      normal: attribute([1, 0, 0], 3),
    })

    placeUvs(shape, 'box', sizes({}), repeated(2))

    expect(uv.values).toEqual([0, 2.5])
  })

  it('keeps a round shape’s own UVs, scaled by the metres they cover', () => {
    const uv = attribute([1, 1], 2)
    const shape = geometry({ uv })

    placeUvs(shape, 'cylinder', sizes({ radiusTop: 1, radiusBottom: 1, height: 3 }), repeated(0.5))

    expect(uv.values[0]).toBeCloseTo(Math.PI)
    expect(uv.values[1]).toBeCloseTo(1.5)
  })

  it('leaves a geometry without UVs alone', () => {
    expect(() => placeUvs(geometry({}), 'sphere', sizes({}), repeated(1))).not.toThrow()
  })
})

describe('what a material says of where its maps go', () => {
  const plain = { color: '#ffffff', roughness: 0.5, metalness: 0 }

  it('reads a scene without the new fields as it always read', () => {
    expect(uvPlacement(plain)).toEqual(stretched())
    expect(uvPlacement({ ...plain, tilesPerMetre: 2 })).toEqual(repeated(2))
  })

  it('takes the mode it is told over the density it holds', () => {
    expect(uvPlacement({ ...plain, uvMode: 'stretch', tilesPerMetre: 2 }).mode).toBe('stretch')
    expect(uvPlacement({ ...plain, uvMode: 'world', tilesPerMetre: 3 })).toEqual(onWorld(3))
  })

  it('repeats once a metre when told to repeat without a density', () => {
    expect(uvPlacement({ ...plain, uvMode: 'repeat' })).toEqual(repeated(1))
  })

  it('reads the slide and the turn', () => {
    const slid = { ...plain, uvOffsetU: 0.25, uvOffsetV: -0.5, uvRotation: 90 }
    expect(uvPlacement(slid)).toEqual(stretched({ offsetU: 0.25, offsetV: -0.5, rotation: 90 }))
  })
})

describe('a map stretched over the shape', () => {
  it('leaves the shape’s UVs untouched without a slide or a turn', () => {
    const uv = attribute([0.25, 0.75], 2)

    placeUvs(geometry({ uv }), 'box', sizes({}), stretched())

    expect(uv.values).toEqual([0.25, 0.75])
    expect(uv.needsUpdate).toBe(false)
  })

  it('slides by a share of the picture', () => {
    const uv = attribute([0.25, 0.75], 2)

    placeUvs(geometry({ uv }), 'box', sizes({}), stretched({ offsetU: 0.5, offsetV: -0.25 }))

    expect(uv.values).toEqual([0.75, 0.5])
    expect(uv.needsUpdate).toBe(true)
  })

  it('turns about the middle of the picture, the way the engine turns a texture', () => {
    const uv = attribute([1, 0.5, 0.5, 0.5], 2)

    placeUvs(geometry({ uv }), 'box', sizes({}), stretched({ rotation: 90 }))

    expect(uv.values[0]).toBeCloseTo(0.5)
    expect(uv.values[1]).toBeCloseTo(0)
    // The middle stays where it is.
    expect(uv.values[2]).toBeCloseTo(0.5)
    expect(uv.values[3]).toBeCloseTo(0.5)
  })
})

describe('a map repeated by the metre', () => {
  it('turns and slides after it repeats, in repeats', () => {
    const uv = attribute([0, 0], 2)
    const shape = geometry({
      uv,
      position: attribute([1, 0, 0], 3),
      normal: attribute([0, 1, 0], 3),
    })

    placeUvs(shape, 'box', sizes({}), repeated(2, { offsetU: 0.25, rotation: 180 }))

    // x = 1 m is 2 repeats from the middle of a tile: turned half a turn, then slid a quarter.
    expect(uv.values[0]).toBeCloseTo(-2 + 0.5 + 0.25)
    expect(uv.values[1]).toBeCloseTo(0.5)
  })
})

/** Column-major: a pose at `(x, y, z)`, scaled by `(sx, sy, sz)`. */
const pose = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx) => [
  sx,
  0,
  0,
  0,
  0,
  sy,
  0,
  0,
  0,
  0,
  sz,
  0,
  x,
  y,
  z,
  1,
]

type Corner = { x: number; y: number; z: number; u: number; v: number; up: number }

/** Every corner of a real engine box as `matrix` places it, with its world position and its UV. */
function placedBox(placement: UvPlacement, matrix: number[], width = 1): Corner[] {
  const actor = meshActor('box', 'Crate')
  const sized = { ...actor, size: { width, height: 1, depth: 1 } }
  const placed = meshGeometry(engine, sized, placement, matrix)
  const position = placed.getAttribute('position')
  const uv = placed.getAttribute('uv')
  const normal = placed.getAttribute('normal')
  if (!position || !uv || !normal) throw new Error('a box without positions, normals or UVs')
  return Array.from({ length: position.count }, (_, at) => ({
    x: position.getX(at) * (matrix[0] ?? 1) + (matrix[12] ?? 0),
    y: position.getY(at) * (matrix[5] ?? 1) + (matrix[13] ?? 0),
    z: position.getZ(at) * (matrix[10] ?? 1) + (matrix[14] ?? 0),
    u: uv.getX(at),
    v: uv.getY(at),
    up: normal.getY(at),
  }))
}

/** The face of a box that looks up. */
const top = (corners: Corner[]) => corners.filter(corner => corner.up > 0.5)

const spanOf = (values: number[]) => Math.max(...values) - Math.min(...values)

/** What a box reads along the line x = 0.5, each world point once, by its z. */
const seam = (corners: Corner[]) =>
  [
    ...new Set(
      corners
        .filter(corner => Math.abs(corner.x - 0.5) < 1e-6)
        .map(corner => [corner.z, corner.u, corner.v].map(one => one.toFixed(5)).join(' ')),
    ),
  ].sort()

describe('a map aligned on the world', () => {
  it('carries the pattern from one box to its neighbour', () => {
    const left = top(placedBox(onWorld(1), pose(0, 0, 0)))
    const right = top(placedBox(onWorld(1), pose(1, 0, 0)))

    // Where they touch, at x = 0.5: the same world point reads the same place of the picture.
    expect(seam(left).length).toBeGreaterThan(0)
    expect(seam(right)).toEqual(seam(left))
  })

  it('still does once slid and turned, the same placement on both', () => {
    const placed = onWorld(2, { offsetU: 0.3, offsetV: 0.1, rotation: 30 })
    const left = top(placedBox(placed, pose(0, 0, 0)))
    const right = top(placedBox(placed, pose(1, 0, 0)))

    expect(seam(right)).toEqual(seam(left))
  })

  it('does not stretch when the object is scaled: the repeats follow the metres', () => {
    const scaled = top(placedBox(onWorld(1), pose(0, 0, 0, 3, 1, 1)))
    expect(spanOf(scaled.map(corner => corner.u))).toBeCloseTo(3)

    // Repeated by the metre of the shape, the same scale stretches the squares instead.
    const stretchedSquares = top(placedBox(repeated(1), pose(0, 0, 0, 3, 1, 1)))
    expect(spanOf(stretchedSquares.map(corner => corner.u))).toBeCloseTo(1)
  })

  it('moves the pattern under an object that moves', () => {
    const there = top(placedBox(onWorld(1), pose(0, 0, 0)))
    const moved = top(placedBox(onWorld(1), pose(0.25, 0, 0)))

    expect(Math.min(...moved.map(corner => corner.u))).toBeCloseTo(
      Math.min(...there.map(corner => corner.u)) + 0.25,
    )
  })

  it('reads a wall by the world, whichever way the object is turned', () => {
    const quarterTurn = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]
    const uv = attribute([0, 0, 0, 0, 0, 0], 2)
    // A triangle of the object's +X face: turned a quarter about Y, it faces world -Z, which is
    // read by world x and y.
    const shape = geometry({
      uv,
      position: attribute([0.5, 0, 0, 0.5, 1, 0, 0.5, 0, 1], 3),
      normal: attribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3),
    })

    placeUvs(shape, 'box', sizes({}), onWorld(1), quarterTurn)

    // Local (0.5, 1, 0) stands at world (0, 1, -0.5): x = 0, y = 1.
    expect(uv.values[2]).toBeCloseTo(0.5)
    expect(uv.values[3]).toBeCloseTo(1.5)
  })

  it('gives a round shape one projection per triangle: no smear where the axis changes', () => {
    const placed = meshGeometry(engine, meshActor('sphere', 'Ball'), onWorld(1), pose(0, 0, 0))
    const position = placed.getAttribute('position')
    const uv = placed.getAttribute('uv')
    if (!position || !uv) throw new Error('a sphere without positions or UVs')
    // Triangles of their own: a corner shared by two projections is what would smear.
    expect(placed.getIndex()).toBeNull()
    expect(position.count % 3).toBe(0)
    for (let at = 0; at < position.count; at += 3) {
      const us = [uv.getX(at), uv.getX(at + 1), uv.getX(at + 2)]
      const vs = [uv.getY(at), uv.getY(at + 1), uv.getY(at + 2)]
      // A radius of half a metre, one repeat a metre: a triangle of it spans far less than one.
      expect(spanOf(us)).toBeLessThan(0.25)
      expect(spanOf(vs)).toBeLessThan(0.25)
    }
  })

  it('stands at the world’s middle without a pose, as a preview does', () => {
    const uv = attribute([0, 0, 0, 0, 0, 0], 2)
    const shape = geometry({
      uv,
      position: attribute([1, 0, 0, 1, 0, 1, 2, 0, 0], 3),
      normal: attribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
    })

    placeUvs(shape, 'box', sizes({}), onWorld(1))

    expect(uv.values.slice(0, 2)).toEqual([1.5, 0.5])
  })
})
