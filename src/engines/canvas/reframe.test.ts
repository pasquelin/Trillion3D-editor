import { describe, expect, it } from 'vitest'
import { emptyHistory, run, undo } from '@/core/history'
import {
  allLayers,
  groupLayer,
  IDENTITY,
  isGroup,
  pixelLayer,
  type CanvasState,
  type Layer,
  type Rect,
  type Transform,
} from './canvasState'
import { cropKeeping, resizeCanvasKeeping, type StructurePort } from './commandsSurfaces'
import { maskKey } from './compositor'
import { applyTo, invert, placementOf, shiftBy } from './layerSpace'
import { reframed, type Carries } from './reframe'

/**
 * A crop against a CPU model of the picture: Pixi is doubled here, so what the engine composes is
 * written out — every surface drawn through its placement (`placementOf`, groups included), its
 * mask cutting it, each pixel read at its centre. The surfaces are recut as the engine recuts them
 * (`resurface`), by the carries the command hands it. What the frame showed before the crop must
 * be, pixel for pixel, what the cropped picture shows.
 */

/** A surface as numbers: 0 is transparent, anything else is a colour. */
type Grid = { width: number; height: number; texels: number[] }

function grid(width: number, height: number, paint: (x: number, y: number) => number): Grid {
  const texels: number[] = []
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) texels.push(paint(x, y))
  return { width, height, texels }
}

const texel = (surface: Grid, x: number, y: number): number =>
  x < 0 || y < 0 || x >= surface.width || y >= surface.height
    ? 0
    : (surface.texels[y * surface.width + x] ?? 0)

/** The surface's value under a document pixel's centre, through the placement the engine draws. */
function sampled(
  state: CanvasState,
  surfaces: ReadonlyMap<string, Grid>,
  layer: Layer,
  mask: boolean,
  x: number,
  y: number,
): number {
  const surface = surfaces.get(mask ? maskKey(layer.id) : layer.id)
  const back = surface && invert(placementOf(state, layer, mask, surface))
  if (!surface || !back) return 0
  const at = applyTo(back, { x: x + 0.5, y: y + 0.5 })
  return texel(surface, Math.floor(at.x), Math.floor(at.y))
}

/** The picture as one grid of `state`'s size: the topmost colour wins, a mask's 0 hides. */
function flattened(state: CanvasState, surfaces: ReadonlyMap<string, Grid>): Grid {
  const drawn = allLayers(state.layers).filter(layer => !isGroup(layer))
  return grid(state.width, state.height, (x, y) => {
    let shown = 0
    for (const layer of drawn) {
      const value = sampled(state, surfaces, layer, false, x, y)
      if (value === 0) continue
      if (layer.mask?.enabled && sampled(state, surfaces, layer, true, x, y) === 0) continue
      shown = value
    }
    return shown
  })
}

const inside = (picture: Grid, rect: Rect): Grid =>
  grid(rect.width, rect.height, (x, y) => texel(picture, rect.x + x, rect.y + y))

/** What the engine does with the carries: each new texel reads the old one it came from. */
function recut(surfaces: Map<string, Grid>, frame: Rect, carries: Carries): void {
  for (const [key, old] of surfaces) {
    const back = invert(carries.get(key) ?? shiftBy(-frame.x, -frame.y))
    if (!back) continue
    surfaces.set(
      key,
      grid(frame.width, frame.height, (x, y) => {
        const at = applyTo(back, { x: x + 0.5, y: y + 0.5 })
        return texel(old, Math.floor(at.x), Math.floor(at.y))
      }),
    )
  }
}

/** The structural port, over the CPU surfaces: keeps them, recuts them, pours them back. */
function cpuPort(surfaces: Map<string, Grid>): StructurePort {
  const kept = new Map<string, Map<string, Grid>>()
  const nothing = (): void => undefined
  return {
    keep: () => {
      kept.set('token', new Map(surfaces))
      return 'token'
    },
    restore: token => {
      const copies = kept.get(token)
      if (!copies) return false
      for (const [key, copy] of copies) surfaces.set(key, copy)
      return true
    },
    cropSurfaces: (rect, carries) => recut(surfaces, rect, carries),
    recutSurfaces: (frame, carries) => recut(surfaces, frame, carries),
    lost: nothing,
    mergeInto: nothing,
    flattenInto: nothing,
    copyInto: nothing,
    resampleSurfaces: nothing,
    turn: nothing,
    fillMask: nothing,
    applyMask: nothing,
    invertMask: nothing,
  }
}

const SIZE = { width: 40, height: 30 }

/** A different colour at every texel, so a picture shifted by one pixel cannot pass. */
const PATTERN = grid(SIZE.width, SIZE.height, (x, y) => 100 + x + SIZE.width * y)

/** A square of 7 in the corner of its own pixels, transparent around it. */
const SQUARE = grid(SIZE.width, SIZE.height, (x, y) =>
  x >= 4 && x < 12 && y >= 3 && y < 9 ? 7 : 0,
)

/** Shows the left part of the square only — a mask that cuts where it lies. */
const HALF = grid(SIZE.width, SIZE.height, x => (x < 8 ? 1 : 0))

const placed = (transform: Partial<Transform>): Transform => ({ ...IDENTITY, ...transform })

const ink = (transform: Partial<Transform> = {}, mask?: { linked: boolean }): Layer => ({
  ...pixelLayer('ink', 'Ink'),
  transform: placed(transform),
  ...(mask ? { mask: { enabled: true, linked: mask.linked } } : {}),
})

const group = (transform: Partial<Transform>, children: Layer[]): Layer => ({
  ...groupLayer('g', 'Group', children),
  transform: placed(transform),
})

const documentOf = (layers: Layer[]): CanvasState => ({
  ...SIZE,
  layers: [pixelLayer('base', 'Base'), ...layers],
  activeLayerId: 'ink',
  guides: [],
  paths: [],
  slices: [],
})

function surfacesOf(state: CanvasState): Map<string, Grid> {
  const surfaces = new Map<string, Grid>([
    ['base', PATTERN],
    ['ink', SQUARE],
  ])
  if (allLayers(state.layers).some(layer => layer.mask)) surfaces.set(maskKey('ink'), HALF)
  return surfaces
}

/** The frame cropped through the real command, its pixels through the real carries. */
function cropped(state: CanvasState, rect: Rect) {
  const surfaces = surfacesOf(state)
  const before = flattened(state, surfaces)
  const [after, history] = run(state, emptyHistory(), cropKeeping(rect, cpuPort(surfaces)))
  return { before, after, history, surfaces, shown: flattened(after, surfaces) }
}

/** The square is in the frame before the crop: a case that shows none of it proves nothing. */
const holdsTheSquare = (picture: Grid): boolean => picture.texels.includes(7)

describe('cropping keeps what the frame showed', () => {
  const cases: { name: string; layers: Layer[]; rect: Rect }[] = [
    { name: 'a moved layer', layers: [ink({ x: 13, y: 9 })], rect: rectAt(15, 10, 12, 9) },
    {
      name: 'a layer in a moved group',
      layers: [group({ x: 20, y: 5 }, [ink()])],
      rect: rectAt(22, 6, 10, 8),
    },
    {
      name: 'a layer moved inside a moved group',
      layers: [group({ x: 20, y: 5 }, [ink({ x: -6, y: 4 })])],
      rect: rectAt(16, 10, 12, 9),
    },
    {
      name: 'a layer in a rotated group',
      layers: [group({ rotation: 0.5 }, [ink({ x: 10, y: 6 })])],
      rect: rectAt(8, 6, 20, 16),
    },
    {
      name: 'a layer in a group scaled down',
      layers: [group({ scaleX: 0.6, scaleY: 0.6 }, [ink({ x: 8, y: 6 })])],
      rect: rectAt(9, 7, 22, 16),
    },
    {
      name: 'a moved layer’s linked mask',
      layers: [ink({ x: 13, y: 9 }, { linked: true })],
      rect: rectAt(15, 10, 12, 9),
    },
    {
      name: 'a moved layer’s unlinked mask',
      layers: [ink({ x: -2 }, { linked: false })],
      rect: rectAt(3, 2, 4, 6),
    },
    {
      name: 'an unlinked mask in a moved group',
      layers: [group({ x: 6, y: 4 }, [ink({}, { linked: false })])],
      rect: rectAt(9, 5, 9, 9),
    },
    {
      name: 'an unlinked mask in a rotated group',
      layers: [group({ rotation: 0.4, x: 6, y: 5 }, [ink({}, { linked: false })])],
      rect: rectAt(10, 2, 16, 12),
    },
  ]

  for (const { name, layers, rect } of cases) {
    it(`for ${name}`, () => {
      const { before, after, shown } = cropped(documentOf(layers), rect)

      expect(holdsTheSquare(inside(before, rect))).toBe(true)
      expect(after).toMatchObject({ width: rect.width, height: rect.height })
      expect(shown.texels).toEqual(inside(before, rect).texels)
    })
  }

  it('gives back the frame, every place and every pixel on undo', () => {
    const state = documentOf([group({ rotation: 0.5 }, [ink({ x: 10, y: 6 })])])
    const { before, after, history, surfaces } = cropped(state, rectAt(8, 6, 20, 16))

    const [back] = undo(after, history)

    expect(back).toEqual(state)
    expect(flattened(back, surfaces).texels).toEqual(before.texels)
  })
})

describe('where each surface is recut', () => {
  it('at the frame’s corner for what was never moved, every field as it was', () => {
    const state = documentOf([ink({ rotation: 0, scaleX: 1 })])
    const rect = rectAt(5, 4, 20, 15)

    const { layers, carries } = reframed(state, rect)

    expect(layers).toEqual(state.layers)
    expect(carries.get('ink')).toMatchObject({ a: 1, d: 1, tx: -5, ty: -4 })
  })

  it('leaves a moved group where it was, and moves its layer to make up for it', () => {
    const state = documentOf([group({ x: 20, y: 5 }, [ink()])])

    const [, moved] = reframed(state, rectAt(22, 6, 10, 8)).layers

    expect(moved?.transform).toMatchObject({ x: 20, y: 5 })
    expect(moved && isGroup(moved) && moved.children[0]?.transform).toMatchObject({
      x: -20,
      y: -5,
    })
  })

  it('keeps a turned group turned, and turns its layer back by as much', () => {
    const state = documentOf([group({ rotation: 0.5 }, [ink({ x: 10, y: 6 })])])

    const [, turned] = reframed(state, rectAt(8, 6, 20, 16)).layers

    expect(turned?.transform.rotation).toBeCloseTo(0.5)
    expect(turned && isGroup(turned) && turned.children[0]?.transform.rotation).toBeCloseTo(-0.5)
  })
})

describe('a canvas resized keeps what it still shows', () => {
  it('for a layer moved past the left edge', () => {
    const state = documentOf([ink({ x: -10, y: 2 })])
    const surfaces = surfacesOf(state)
    const before = flattened(state, surfaces)
    const kept = rectAt(0, 0, 8, 12)

    const [after] = run(state, emptyHistory(), resizeCanvasKeeping(8, 12, cpuPort(surfaces)))

    expect(holdsTheSquare(inside(before, kept))).toBe(true)
    expect(flattened(after, surfaces).texels).toEqual(inside(before, kept).texels)
  })

  it('for a layer turned about its centre, whose pivot moves with the frame', () => {
    const state = documentOf([ink({ rotation: 0.3, x: 4 })])
    const surfaces = surfacesOf(state)
    const before = flattened(state, surfaces)
    const kept = rectAt(0, 0, 24, 18)

    const [after] = run(state, emptyHistory(), resizeCanvasKeeping(24, 18, cpuPort(surfaces)))

    expect(flattened(after, surfaces).texels).toEqual(inside(before, kept).texels)
  })
})

function rectAt(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height }
}
