import { describe, expect, it } from 'vitest'
import type { PathAnchor, Subpath } from './canvasState'
import {
  contoursOf,
  cornerAt,
  cubicAt,
  flattenSubpath,
  hitPath,
  insidePolygon,
  lettersAlong,
  mapSubpaths,
  movedAnchors,
  namesAnchors,
  nearestAlong,
  contourBounds,
  pathBounds,
  pulled,
  regionsOf,
  segmentsOf,
  splitAt,
  withHandle,
  withoutAnchor,
  withoutAnchors,
} from './vectorPath'

/** A run of corners, open unless said. */
const corners = (points: [number, number][], closed = false): Subpath => ({
  anchors: points.map(([x, y]) => cornerAt({ x, y })),
  closed,
})

const square = (x: number, y: number, side: number): Subpath =>
  corners(
    [
      [x, y],
      [x + side, y],
      [x + side, y + side],
      [x, y + side],
    ],
    true,
  )

/** A smooth anchor at x, y whose handles reach `reach` along the x axis either side. */
const smooth = (x: number, y: number, reach: number): PathAnchor => ({
  x,
  y,
  in: { x: x - reach, y },
  out: { x: x + reach, y },
  smooth: true,
})

/** An arch: from (0, 0) up through about (50, -37) down to (100, 0). */
const arch: Subpath = {
  anchors: [
    { x: 0, y: 0, in: null, out: { x: 0, y: -50 }, smooth: false },
    { x: 100, y: 0, in: { x: 100, y: -50 }, out: null, smooth: false },
  ],
  closed: false,
}

const near = (value: number, to: number, within = 1e-6) =>
  expect(Math.abs(value - to)).toBeLessThan(within)

describe('a path’s curves', () => {
  it('draws a segment between two bare anchors as one straight piece', () => {
    expect(
      flattenSubpath(
        corners([
          [0, 0],
          [10, 0],
        ]),
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ])
  })

  it('closes a closed subpath back to its first anchor without repeating it', () => {
    const points = flattenSubpath(square(0, 0, 10))
    expect(points).toHaveLength(4)
    expect(segmentsOf(square(0, 0, 10))).toHaveLength(4)
  })

  it('cuts a curve into pieces that end on its anchors and pass through the curve', () => {
    const points = flattenSubpath(arch)
    expect(points.length).toBeGreaterThan(4)
    expect(points[0]).toEqual({ x: 0, y: 0 })
    expect(points.at(-1)).toEqual({ x: 100, y: 0 })
    const top = Math.min(...points.map(point => point.y))
    // The middle of a cubic with both handles 50 up is three quarters of their height.
    near(top, -37.5, 0.5)
  })

  it('finer pieces where asked: the overlay draws a curve smooth at any zoom', () => {
    expect(flattenSubpath(arch, 0.5).length).toBeGreaterThan(flattenSubpath(arch, 4).length)
  })

  it('boxes what the curves fill, not where their handles reach', () => {
    const box = contourBounds(contoursOf([arch]))
    expect(box?.x).toBe(0)
    expect(box?.width).toBe(100)
    near(box?.y ?? 0, -37.5, 0.5)
    expect(contourBounds([])).toBeNull()
  })

  // Read off the curve's turning points, none flattened: exact, and past what a polyline reaches.
  it('boxes a path exactly from its anchors and where its curves turn, never its handles', () => {
    expect(pathBounds([arch])).toEqual({ x: 0, y: -37.5, width: 100, height: 37.5 })
    // An S: each half turns back along x past both its anchors.
    const wave: Subpath = {
      closed: false,
      anchors: [
        { x: 0, y: 0, in: null, out: { x: 40, y: 0 }, smooth: false },
        { x: 0, y: 40, in: { x: -40, y: 40 }, out: null, smooth: false },
      ],
    }
    const box = pathBounds([wave])
    const flat = contourBounds(contoursOf([wave], 0.01))
    near(box?.x ?? 0, flat?.x ?? 1, 1e-3)
    near(box?.width ?? 0, flat?.width ?? 0, 1e-3)
    expect(box).toMatchObject({ y: 0, height: 40 })
    expect(pathBounds([corners([[3, 4]])])).toEqual({ x: 3, y: 4, width: 0, height: 0 })
    expect(pathBounds([])).toBeNull()
  })

  it('carries anchors and handles through a map, a straight end staying straight', () => {
    const [moved] = mapSubpaths([arch], point => ({ x: point.x * 2, y: point.y + 1 }))
    expect(moved?.anchors[0]).toEqual({
      x: 0,
      y: 1,
      in: null,
      out: { x: 0, y: -49 },
      smooth: false,
    })
  })
})

describe('what a press near a path takes hold of', () => {
  const path = [{ anchors: [smooth(0, 0, 20), smooth(100, 0, 20)], closed: false }]

  it('takes a handle before the anchor it bends, and an anchor before its segments', () => {
    expect(hitPath(path, { x: 19, y: 0 }, 4)).toEqual({
      kind: 'handle',
      subpath: 0,
      index: 0,
      end: 'out',
    })
    expect(hitPath(path, { x: 1, y: 1 }, 4)).toEqual({ kind: 'anchor', subpath: 0, index: 0 })
  })

  it('takes a point of a segment, with where along it, and nothing out of reach', () => {
    const hit = hitPath(path, { x: 50, y: 2 }, 4)
    expect(hit?.kind).toBe('segment')
    if (hit?.kind === 'segment') near(hit.t, 0.5, 0.01)
    expect(hitPath(path, { x: 50, y: 30 }, 4)).toBeNull()
  })

  it('leaves the handles out when they are not on screen', () => {
    expect(hitPath(path, { x: 19, y: 0 }, 4, false)?.kind).toBe('segment')
  })
})

describe('the selected anchors, deleted and moved', () => {
  const square = corners(
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    true,
  )
  const tail = corners([
    [20, 0],
    [30, 0],
  ])

  // Delete in Photoshop: the neighbours joined, a subpath with no segment left gone with them.
  it('takes them out, a subpath left with fewer than two anchors going', () => {
    const left = withoutAnchors(
      [square, tail],
      [
        { subpath: 0, index: 1 },
        { subpath: 0, index: 2 },
        { subpath: 1, index: 0 },
      ],
    )
    expect(left).toEqual([
      corners(
        [
          [0, 0],
          [0, 10],
        ],
        true,
      ),
    ])
    expect(withoutAnchors([square], [])).toEqual([square])
  })

  it('moves them with their handles, and nothing else', () => {
    const moved = movedAnchors([square, tail], [{ subpath: 1, index: 1 }], 5, -5)
    expect(moved[0]).toBe(square)
    expect(moved[1]?.anchors.map(({ x, y }) => [x, y])).toEqual([
      [20, 0],
      [35, -5],
    ])
  })

  it('says whether each names an anchor there is', () => {
    expect(namesAnchors([square], [{ subpath: 0, index: 3 }])).toBe(true)
    expect(namesAnchors([square], [{ subpath: 0, index: 4 }])).toBe(false)
    expect(namesAnchors([square], [{ subpath: 1, index: 0 }])).toBe(false)
  })
})

describe('anchors added, deleted and pulled', () => {
  it('adds an anchor to a curve without changing the curve', () => {
    const [cubic] = segmentsOf(arch)
    const [split] = splitAt([arch], 0, 0, 0.3)
    expect(split?.anchors).toHaveLength(3)
    const [first, second] = split ? segmentsOf(split) : []
    if (!cubic || !first || !second) throw new Error('no segments')
    // The two halves trace the curve: a point of each, where the whole put it.
    const one = cubicAt(first, 0.5)
    const whole = cubicAt(cubic, 0.15)
    near(one.x, whole.x)
    near(one.y, whole.y)
    const two = cubicAt(second, 0.5)
    const far = cubicAt(cubic, 0.65)
    near(two.x, far.x)
    near(two.y, far.y)
    expect(split?.anchors[1]?.smooth).toBe(true)
  })

  it('adds a corner to a straight segment, its handles none', () => {
    const [split] = splitAt([square(0, 0, 10)], 0, 3, 0.5)
    expect(split?.anchors[4]).toEqual(cornerAt({ x: 0, y: 5 }))
    expect(split?.closed).toBe(true)
  })

  it('deletes an anchor, joining its neighbours; a closed run left with one opens', () => {
    expect(withoutAnchor([square(0, 0, 10)], 0, 1)[0]?.anchors).toHaveLength(3)
    const two = corners(
      [
        [0, 0],
        [10, 0],
      ],
      true,
    )
    expect(withoutAnchor([two], 0, 0)[0]).toEqual({
      anchors: [cornerAt({ x: 10, y: 0 })],
      closed: false,
    })
    expect(withoutAnchor([corners([[0, 0]])], 0, 0)).toEqual([])
  })

  it('pulls a smooth point’s handles, the other one mirroring the hand', () => {
    const anchor = pulled(cornerAt({ x: 10, y: 10 }), { x: 20, y: 15 })
    expect(anchor).toEqual({
      x: 10,
      y: 10,
      in: { x: 0, y: 5 },
      out: { x: 20, y: 15 },
      smooth: true,
    })
  })

  it('breaks them with ⌥, the other handle left where it was held', () => {
    const anchor = pulled(cornerAt({ x: 10, y: 10 }), { x: 20, y: 15 }, true, { x: 3, y: 3 })
    expect(anchor.in).toEqual({ x: 3, y: 3 })
    expect(anchor.smooth).toBe(false)
  })

  it('turns a smooth point’s other handle with the one pulled, keeping its length', () => {
    const anchor = withHandle(smooth(0, 0, 10), 'out', { x: 0, y: 30 })
    expect(anchor.out).toEqual({ x: 0, y: 30 })
    near(anchor.in?.x ?? 1, 0)
    near(anchor.in?.y ?? 0, -10)
  })

  it('leaves the other alone on a corner, or with ⌥, which makes a corner of it', () => {
    expect(withHandle(smooth(0, 0, 10), 'out', { x: 0, y: 30 }, true)).toMatchObject({
      in: { x: -10, y: 0 },
      smooth: false,
    })
  })
})

describe('what a path fills', () => {
  it('fills a closed subpath, and an open one closed back to its start', () => {
    expect(regionsOf(contoursOf([square(0, 0, 10)]))).toHaveLength(1)
    const open = corners([
      [0, 0],
      [10, 0],
      [10, 10],
    ])
    expect(regionsOf(contoursOf([open]))).toHaveLength(1)
    expect(
      regionsOf(
        contoursOf([
          corners([
            [0, 0],
            [10, 0],
          ]),
        ]),
      ),
    ).toEqual([])
  })

  it('cuts a subpath inside another out of it, and fills one inside that hole again', () => {
    const regions = regionsOf(
      contoursOf([square(0, 0, 100), square(10, 10, 80), square(40, 40, 20)]),
    )
    expect(regions).toHaveLength(2)
    expect(regions[0]?.holes).toHaveLength(1)
    expect(regions[1]?.holes).toEqual([])
  })

  it('fills two that only overlap both, neither a hole in the other', () => {
    const regions = regionsOf(contoursOf([square(0, 0, 20), square(10, 10, 20)]))
    expect(regions).toHaveLength(2)
    expect(regions.every(region => region.holes.length === 0)).toBe(true)
  })

  it('tells a point inside a polygon by the even-odd rule', () => {
    const points = flattenSubpath(square(0, 0, 10))
    expect(insidePolygon(points, { x: 5, y: 5 })).toBe(true)
    expect(insidePolygon(points, { x: 15, y: 5 })).toBe(false)
  })
})

describe('words along a path', () => {
  const line = corners([
    [0, 0],
    [100, 0],
  ])

  it('stands each letter on the path, the middle of its baseline where it reaches', () => {
    const placed = lettersAlong(line, [10, 10, 20], 5, 'above')
    expect(placed.map(one => one?.x)).toEqual([10, 20, 35])
    expect(placed.every(one => one?.y === 0 && one.angle === 0)).toBe(true)
  })

  it('hides what passes the end of an open path, as Photoshop does', () => {
    expect(lettersAlong(line, [40, 40, 40], 0, 'above')[2]).toBeNull()
  })

  it('flips to the other side, read the other way', () => {
    const [first] = lettersAlong(line, [10], 0, 'below')
    expect(first?.x).toBe(95)
    near(Math.abs(first?.angle ?? 0), Math.PI)
  })

  it('goes round a closed path from its offset, and stops once round', () => {
    const loop = square(0, 0, 10)
    const placed = lettersAlong(loop, [10, 10, 10, 10, 10], 35, 'above')
    // Its middle, 35 + 5 along, is the start again: past the seam, it goes on round.
    expect(placed[0]).toMatchObject({ x: 0, y: 0 })
    expect(placed[1]).toMatchObject({ x: 10, y: 0 })
    expect(placed[4]).toBeNull()
  })

  it('finds where a click lands along a path, and how far off it is', () => {
    const along = nearestAlong(
      [
        corners([
          [0, 0],
          [100, 0],
        ]),
        corners([
          [0, 50],
          [100, 50],
        ]),
      ],
      {
        x: 30,
        y: 46,
      },
    )
    expect(along).toEqual({ subpath: 1, offset: 30, gap: 4 })
  })
})
