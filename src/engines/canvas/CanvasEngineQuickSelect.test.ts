// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { isSoftSelection, type CanvasSelection } from './canvasSelection'
import { groupLayer, pixelLayer, type CanvasState, type Layer } from './canvasState'
import {
  canvasGpu,
  cursorOn,
  drag,
  mounted,
  nextFrame,
  release,
  stacked,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'
import { DEFAULT_WAND } from './wand'

/**
 * The quick selection brush and the wand's new options against the Pixi double: what a stroke
 * reads, how often, and what it publishes — the colours come from `gpu.pixels`.
 */

const BARE = { ...VIEW_1_1, rulers: false, guides: false, snap: false, grid: false }

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]

/** An 8 × 4 picture: its left half red, its right half blue — as the GPU hands it back. */
const HALVES = Array.from({ length: 32 }, (_, at) => (at % 8 < 4 ? RED : BLUE)).flat()

const small = (layers: Layer[]): CanvasState => ({ ...stacked(layers), width: 8, height: 4 })

async function brushing(
  selection: CanvasSelection = null,
  layers: Layer[] = [pixelLayer('base', 'Base')],
) {
  const harness = await mounted(small(layers), 'quickSelect')
  harness.engine.setView(BARE)
  harness.engine.setBrush({ ...DEFAULT_BRUSH, size: 2 })
  harness.engine.setSelection(selection)
  canvasGpu().pixels = HALVES
  canvasGpu().sampled = []
  return harness
}

/** A stroke from one point to the next, keys held at its press, and the frame that tells React. */
async function stroke(
  host: HTMLElement,
  points: [number, number][],
  keys: { altKey?: boolean } = {},
): Promise<void> {
  const [first, ...rest] = points
  if (!first) return
  host.dispatchEvent(
    new PointerEvent('pointerdown', { clientX: first[0], clientY: first[1], button: 0, ...keys }),
  )
  for (const [x, y] of rest) drag(host, x, y)
  const last = points.at(-1) ?? first
  release(...last)
  await nextFrame()
}

describe('the quick selection brush', () => {
  it('grows the selection to the region under the stroke, up to its edge', async () => {
    const { host, selections } = await brushing()

    await stroke(host, [
      [1, 2],
      [2, 2],
    ])

    expect(selections.at(-1)).toMatchObject({
      kind: 'raster',
      bounds: { x: 0, y: 0, width: 4, height: 4 },
    })
  })

  it('adds to the selection there, stroke after stroke', async () => {
    const right: CanvasSelection = { kind: 'rect', rect: { x: 4, y: 0, width: 4, height: 4 } }
    const { host, selections } = await brushing(right)

    await stroke(host, [[1, 1]])

    expect(selections.at(-1)).toMatchObject({ bounds: { x: 0, y: 0, width: 8, height: 4 } })
  })

  it('leaves the selection as it was after a stroke over what it already takes', async () => {
    const left: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 4, height: 4 } }
    const { host, selections, engine } = await brushing(left)

    await stroke(host, [[1, 1]])

    expect(selections).toEqual([])
    expect(
      engine.quickRegion(null, left, [{ x: 2, y: 2 }], { size: 2, mode: 'add', sampleAll: false }),
    ).toBe(left)
  })

  it('takes away with Option held', async () => {
    const whole: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 8, height: 4 } }
    const { host, selections } = await brushing(whole)

    await stroke(host, [[6, 1]], { altKey: true })

    expect(selections.at(-1)).toMatchObject({ bounds: { x: 0, y: 0, width: 4, height: 4 } })
  })

  it('reads the picture once a stroke, and not again while nothing changed', async () => {
    const { host, engine } = await brushing()

    await stroke(host, [
      [1, 1],
      [2, 1],
      [3, 2],
    ])
    await stroke(host, [[6, 2]])
    expect(canvasGpu().sampled).toHaveLength(1)

    engine.fillLayer(null, 0x00ff00)
    await stroke(host, [[6, 2]])
    expect(canvasGpu().sampled).toHaveLength(2)
  })

  it('wears the brush ring, and refuses a group as the wand does unless it reads every layer', async () => {
    const group = groupLayer('group', 'Group', [])
    const { engine, host, selections } = await brushing(null, [pixelLayer('base', 'Base'), group])
    engine.apply({ ...small([pixelLayer('base', 'Base'), group]), activeLayerId: 'group' })

    host.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 1 }))
    expect(cursorOn(host)).toBe('not-allowed')
    await stroke(host, [[1, 1]])
    expect(selections).toEqual([])

    engine.setWand({ ...DEFAULT_WAND, sampleAll: true })
    host.dispatchEvent(new PointerEvent('pointermove', { clientX: 2, clientY: 1 }))
    expect(cursorOn(host)).not.toBe('not-allowed')
  })

  it('selects along a stroke by call, from the selection it is given', async () => {
    const { engine } = await brushing()
    const right: CanvasSelection = { kind: 'rect', rect: { x: 4, y: 0, width: 4, height: 4 } }

    const grown = engine.quickRegion(null, right, [{ x: 1, y: 1 }], {
      size: 2,
      mode: 'add',
      sampleAll: false,
    })
    const taken = engine.quickRegion(
      null,
      typeof grown === 'string' ? null : grown,
      [{ x: 6, y: 3 }],
      {
        size: 2,
        mode: 'subtract',
        sampleAll: false,
      },
    )

    expect(grown).toMatchObject({ bounds: { x: 0, y: 0, width: 8, height: 4 } })
    expect(taken).toMatchObject({ bounds: { x: 0, y: 0, width: 4, height: 4 } })
  })
})

describe('the wand’s new options', () => {
  it('softens its edge a pixel wide with anti-aliasing', async () => {
    const { engine } = await brushing()

    const soft = engine.wandRegion(null, { x: 1, y: 1 }, { ...DEFAULT_WAND, tolerance: 0 })
    const hard = engine.wandRegion(
      null,
      { x: 1, y: 1 },
      {
        ...DEFAULT_WAND,
        tolerance: 0,
        antiAlias: false,
      },
    )

    expect(isSoftSelection(typeof soft === 'string' ? null : soft)).toBe(true)
    expect(soft).toMatchObject({ bounds: { x: 0, y: 0, width: 5, height: 4 } })
    expect(isSoftSelection(typeof hard === 'string' ? null : hard)).toBe(false)
    expect(hard).toMatchObject({ bounds: { x: 0, y: 0, width: 4, height: 4 } })
  })

  it('reads the picture as it is seen, drawn onto the cells, with sampleAll', async () => {
    const { engine } = await brushing()
    canvasGpu().passes = []

    engine.wandRegion(null, { x: 1, y: 1 }, { ...DEFAULT_WAND, sampleAll: true })

    // The world drawn into a texture the size of the cells, then that texture read whole.
    expect(canvasGpu().passes.at(-1)?.clear).toBe(true)
    expect(canvasGpu().sampled).toEqual([{ x: 0, y: 0, width: 8, height: 4 }])
  })

  it('grows a selection to its like neighbours, or every like pixel', async () => {
    const { engine } = await brushing()
    const corner: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 1, height: 1 } }
    const options = { ...DEFAULT_WAND, tolerance: 0 }

    const grown = engine.grownRegion(null, corner, { ...options, contiguous: true })

    expect(grown).toMatchObject({ bounds: { x: 0, y: 0, width: 4, height: 4 } })
  })
})
