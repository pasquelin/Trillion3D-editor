// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  dabBy,
  dabsPiled,
  mounted,
  stacked,
  texturesFromHere,
} from './canvasEngineTest-fixtures'

/**
 * The pencil against the Pixi double: it paints whole pixels, as Photoshop's does — the texels
 * whose centre lies inside its disc, the disc's centre on the surface's grid. Left to the GPU's
 * fill rule, a smooth disc of 1 centred between two rows paints neither: a 1 px line at a whole y
 * would draw nothing.
 */

/** The pencil at `size`, opaque. */
const PENCIL = { ...DEFAULT_BRUSH, size: 1, opacity: 1 }

/**
 * The texels the dabs painted since the last `texturesFromHere`, as `x,y` keys in the surface's
 * own: each tip's runs, traced when it was drawn, laid where each sprite stamping it stood.
 */
function texelsPainted(): Set<string> {
  const runsOf = new Map<number, { x: number; y: number; width: number }[]>()
  for (const pass of canvasGpu().passes) {
    const [disc] = pass.drawn
    if (pass.clear && disc && disc.rects.length > 0) runsOf.set(pass.target, disc.rects)
  }
  const painted = new Set<string>()
  for (const pass of canvasGpu().passes) {
    for (const sprite of pass.drawn.flatMap(node => node.inner)) {
      const runs = sprite.blendMode === 'max' && sprite.shows !== null && runsOf.get(sprite.shows)
      for (const run of runs || []) {
        for (let at = 0; at < run.width; at += 1) {
          painted.add(`${sprite.x + run.x + at},${sprite.y + run.y}`)
        }
      }
    }
  }
  return painted
}

/** `x,y` keys of the texels from `from` to `to` along one axis, the other held at `at`. */
const line = (axis: 'x' | 'y', at: number, from: number, to: number): Set<string> =>
  new Set(
    Array.from({ length: to - from + 1 }, (_, step) =>
      axis === 'x' ? `${from + step},${at}` : `${at},${from + step}`,
    ),
  )

describe('the pencil', () => {
  it.each([100, 100.5])('draws a 1 px column at x %d, one texel a row', async x => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong(
      [
        { x, y: 150 },
        { x, y: 250 },
      ],
      'pencil',
      PENCIL,
    )

    expect(texelsPainted()).toEqual(line('y', 100, 150, 250))
  })

  it.each([40, 40.5])('draws a 1 px row at y %d, one texel a column', async y => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong(
      [
        { x: 80, y },
        { x: 180, y },
      ],
      'pencil',
      PENCIL,
    )

    expect(texelsPainted()).toEqual(line('x', 40, 80, 180))
  })

  // The pixel under the point, wherever in it the point lies — its corner included.
  it.each([
    [30, 30],
    [40.5, 40],
    [80, 40.5],
    [120.5, 120.5],
  ])('paints the one pixel under a dab at %d, %d', async (x, y) => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong([{ x, y }], 'pencil', PENCIL)

    expect(texelsPainted()).toEqual(new Set([`${Math.floor(x)},${Math.floor(y)}`]))
  })

  it.each([
    [1, 1],
    [2, 4],
    [3, 9],
    [4, 12],
  ])('paints %i px as the %i texels inside its disc', async (size, count) => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong([{ x: 50.3, y: 50.7 }], 'pencil', { ...PENCIL, size })

    expect(texelsPainted().size).toBe(count)
  })

  it('paints by hand as it does by call', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'pencil')
    engine.setBrush(PENCIL)
    texturesFromHere()

    dabBy(host, 30, 30)

    expect(texelsPainted()).toEqual(new Set(['30,30']))
  })

  // Shown at half its size, the layer holds two texels a document pixel: the dab lands on them.
  it('snaps to the texels of a layer shown at another size', async () => {
    const halved = stacked([
      {
        ...pixelLayer('layer-1', 'Background'),
        transform: { ...IDENTITY, scaleX: 0.5, scaleY: 0.5 },
      },
    ])
    const { engine } = await mounted(halved, 'move')
    texturesFromHere()

    // On the layer, which shows from 256 to 768: document 500.3 is its texel 488.6.
    engine.strokeAlong([{ x: 500.3, y: 500.3 }], 'pencil', PENCIL)

    // Two texels across, so centred on their shared corner, the nearest: 489.
    expect(texelsPainted()).toEqual(new Set(['488,488', '489,488', '488,489', '489,489']))
  })

  // The eraser shares the pencil's row — no hardness — and takes back exactly what it laid.
  it('lays the eraser in whole pixels too', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong([{ x: 30, y: 30 }], 'eraser', PENCIL)

    expect(texelsPainted()).toEqual(new Set(['30,30']))
  })

  it('leaves the hard brush smooth, its dab where the point is, never snapped', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong([{ x: 30, y: 30 }], 'brush', { ...PENCIL, hardness: 1 })

    expect(texelsPainted()).toEqual(new Set())
    expect(dabsPiled().flatMap(({ centres }) => centres)).toEqual([{ x: 30, y: 30 }])
  })
})
