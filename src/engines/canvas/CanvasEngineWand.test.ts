// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { layerFixture } from './canvas-fixtures'
import { selectionHolds, type CanvasSelection } from './canvasSelection'
import {
  groupLayer,
  IDENTITY,
  layerAdjustment,
  pixelLayer,
  UNLOCKED,
  type CanvasState,
  type Layer,
} from './canvasState'
import {
  canvasGpu,
  cursorOn,
  mounted,
  nextFrame,
  release,
  stacked,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'
import { DEFAULT_WAND } from './wand'

/**
 * The magic wand against the Pixi double: which pixels it reads, what a click publishes and how
 * the keys combine it — the colours come from `gpu.pixels`, never from a real GPU.
 */

/** Rulers off, so a click in the picture's top left corner is not a pull on a guide. */
const BARE = { ...VIEW_1_1, rulers: false, guides: false, snap: false, grid: false }

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]

/** A 4 × 4 picture: its left half red, its right half blue — as the GPU hands it back. */
const HALVES = Array.from({ length: 16 }, (_, at) => (at % 4 < 2 ? RED : BLUE)).flat()

const small = (layers: Layer[]): CanvasState => ({ ...stacked(layers), width: 4, height: 4 })

/** The wand without its anti-aliasing, so what it takes is the pixels it took, whole. */
const HARD = { ...DEFAULT_WAND, antiAlias: false }

type Keys = { shiftKey?: boolean; altKey?: boolean }

/** The wand armed over the two halves, `selection` held, nothing published yet. */
async function wanding(
  selection: CanvasSelection = null,
  layers: Layer[] = [pixelLayer('base', 'Base')],
) {
  const harness = await mounted(small(layers), 'wand')
  harness.engine.setView(BARE)
  harness.engine.setWand(HARD)
  harness.engine.setSelection(selection)
  canvasGpu().pixels = HALVES
  canvasGpu().sampled = []
  return harness
}

/** A click with keys held, and the frame that tells React. */
async function click(host: HTMLElement, x: number, y: number, keys: Keys = {}): Promise<void> {
  host.dispatchEvent(
    new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, ...keys }),
  )
  release(x, y)
  await nextFrame()
}

const holds = (selection: CanvasSelection | undefined, x: number, y: number): boolean =>
  selectionHolds(selection ?? null, { x, y })

describe('the magic wand', () => {
  it('selects the colour under a click, read over the whole picture', async () => {
    const { host, selections } = await wanding()

    await click(host, 0.5, 2.5)

    expect(selections.at(-1)).toMatchObject({
      kind: 'raster',
      bounds: { x: 0, y: 0, width: 2, height: 4 },
    })
    expect(canvasGpu().sampled).toEqual([{ x: 0, y: 0, width: 4, height: 4 }])
  })

  it('reads back only what the layer covers, and finds the click there when it is moved', async () => {
    const moved = { ...pixelLayer('base', 'Base'), transform: { ...IDENTITY, x: 2, y: 2 } }
    const { host, selections } = await wanding(null, [moved])
    // What the read of its 2 × 2 corner hands back: red at its own top left, blue elsewhere.
    canvasGpu().pixels = [RED, BLUE, BLUE, BLUE].flat()

    await click(host, 2.5, 2.5)
    const onIt = selections.at(-1)
    await click(host, 0.5, 0.5)
    const around = selections.at(-1)

    expect(canvasGpu().sampled).toEqual([
      { x: 2, y: 2, width: 2, height: 2 },
      { x: 2, y: 2, width: 2, height: 2 },
    ])
    expect(onIt).toMatchObject({ kind: 'raster', bounds: { x: 2, y: 2, width: 1, height: 1 } })
    // Beyond the layer is transparent: the empty around it, never the layer's own pixels.
    expect(holds(around, 0.5, 3.5)).toBe(true)
    expect(holds(around, 3.5, 0.5)).toBe(true)
    expect(holds(around, 2.5, 2.5)).toBe(false)
  })

  // The largest picture read whole, a cell a pixel: the point found where it was pressed.
  it('reads the largest picture a cell a pixel, and finds the point where it was pressed', async () => {
    // 4 picture pixels a side about the picture's centre, so the read stays small: 4 × 4 cells.
    const tiny = {
      ...pixelLayer('base', 'Base'),
      transform: { ...IDENTITY, scaleX: 1 / 512, scaleY: 1 / 512 },
    }
    const { engine } = await mounted({ ...stacked([tiny]), width: 2048, height: 2048 }, 'wand')
    // What the read of its 4 × 4 cells hands back: columns red, blue, red, blue.
    canvasGpu().pixels = Array.from({ length: 4 }, () => [RED, BLUE, RED, BLUE].flat()).flat()
    canvasGpu().sampled = []

    const region = engine.wandRegion(null, { x: 1022.5, y: 1024 }, HARD)

    expect(canvasGpu().sampled).toEqual([{ x: 1022, y: 1022, width: 4, height: 4 }])
    expect(region).toMatchObject({
      kind: 'raster',
      bounds: { x: 1022, y: 1022, width: 1, height: 4 },
    })
  })

  it('adds with Shift held, as a marquee does', async () => {
    const corner: CanvasSelection = { kind: 'rect', rect: { x: 3, y: 3, width: 1, height: 1 } }
    const { host, selections } = await wanding(corner)

    await click(host, 0.5, 0.5, { shiftKey: true })

    const added = selections.at(-1)
    expect(holds(added, 1.5, 1.5)).toBe(true)
    expect(holds(added, 3.5, 3.5)).toBe(true)
    expect(holds(added, 2.5, 0.5)).toBe(false)
  })

  it('takes away with Option held', async () => {
    const whole: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 4, height: 4 } }
    const { host, selections } = await wanding(whole)

    await click(host, 3.5, 0.5, { altKey: true })

    expect(selections.at(-1)).toMatchObject({ bounds: { x: 0, y: 0, width: 2, height: 4 } })
  })

  it('keeps only what both share with Shift and Option held', async () => {
    const top: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 4, height: 1 } }
    const { host, selections } = await wanding(top)

    await click(host, 0.5, 3.5, { shiftKey: true, altKey: true })

    expect(selections.at(-1)).toMatchObject({ bounds: { x: 0, y: 0, width: 2, height: 1 } })
  })

  it('combines by the mode the bar holds when no key is', async () => {
    const corner: CanvasSelection = { kind: 'rect', rect: { x: 3, y: 3, width: 1, height: 1 } }
    const { engine, host, selections } = await wanding(corner)
    engine.setSelectionMode('add')

    await click(host, 0.5, 0.5)

    expect(holds(selections.at(-1), 3.5, 3.5)).toBe(true)
  })

  // A marquee's press inside the selection drags it; the wand is aimed at a colour.
  it('selects anew from inside the selection rather than dragging it', async () => {
    const left: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 2, height: 4 } }
    const { host, selections } = await wanding(left)

    await click(host, 0.5, 0.5)

    expect(selections.at(-1)).toMatchObject({ kind: 'raster' })
  })

  it('takes every like colour of the layer with its tolerance wide open', async () => {
    const { engine, host, selections } = await wanding()
    engine.setWand({ ...HARD, tolerance: 255, contiguous: false })

    await click(host, 0.5, 0.5)

    expect(selections.at(-1)).toMatchObject({ bounds: { x: 0, y: 0, width: 4, height: 4 } })
  })

  it('deselects on a click off the picture', async () => {
    const left: CanvasSelection = { kind: 'rect', rect: { x: 0, y: 0, width: 2, height: 4 } }
    const { host, selections } = await wanding(left)

    await click(host, 50, 50)

    expect(selections).toEqual([null])
  })

  // A padlock stops a write; the wand only reads.
  it('reads a padlocked layer', async () => {
    const locked = layerFixture({ locked: { ...UNLOCKED, pixels: true } })
    const { host, selections } = await wanding(null, [locked])

    await click(host, 0.5, 0.5)

    expect(selections.at(-1)).toMatchObject({ kind: 'raster' })
  })

  it('refuses a group, which has no pixels of its own, with the cursor saying so', async () => {
    const group = groupLayer('group', 'Group', [])
    const { engine, host, selections } = await wanding(null, [pixelLayer('base', 'Base'), group])
    engine.apply({ ...small([pixelLayer('base', 'Base'), group]), activeLayerId: 'group' })

    host.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 1 }))
    expect(cursorOn(host)).toBe('not-allowed')
    await click(host, 0.5, 0.5)

    expect(selections).toEqual([])
    expect(engine.wandRegion('group', { x: 0, y: 0 }, HARD)).toBe('readNoPixels')
  })

  // Read as it shows, through its adjustments' passes: GLSL ES 3.00, which WebGL 2 alone compiles.
  it('refuses a graded layer on a page without WebGL 2, and reads one that is not', async () => {
    canvasGpu().webGL2 = false
    const graded = {
      ...pixelLayer('base', 'Base'),
      adjustments: [layerAdjustment('inv', 'invert')],
    }
    const { engine } = await mounted(stacked([graded, pixelLayer('top', 'Top')]))

    expect(engine.gradesPixels()).toBe(false)
    expect(engine.wandRegion('base', { x: 0, y: 0 }, DEFAULT_WAND)).toBe('gradeNoWebGL')
    expect(engine.wandRegion('top', { x: 0, y: 0 }, DEFAULT_WAND)).not.toBe('gradeNoWebGL')
  })
})
