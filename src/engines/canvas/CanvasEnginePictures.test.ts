// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_CANVAS,
  groupLayer,
  IDENTITY,
  pixelLayer,
  type CanvasState,
  type Layer,
} from './canvasState'
import type { LayerThumbnails } from './canvasEngineSupport1'
import {
  CanvasEngine,
  canvasGpu,
  mounted,
  nextFrame,
  press,
  release,
  SAVED,
  silentOptions,
  stacked,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'

/** A group moved by (200, 50), holding the layer `ink` — the case its groups' place decides. */
const movedGroup = (ink: Layer = pixelLayer('ink', 'Ink')): CanvasState => ({
  ...stacked([
    pixelLayer('layer-1', 'Background'),
    { ...groupLayer('g', 'Group', [ink]), transform: { ...IDENTITY, x: 200, y: 50 } },
  ]),
  activeLayerId: 'ink',
})

/** What `layerPictures` hands, taken whole: none before the engine is up. */
const readAll = (pictures: ReturnType<InstanceType<typeof CanvasEngine>['layerPictures']>) =>
  pictures ? [...pictures] : []

// `withThumbnails` fakes the timers: left on, they would stall every test after it.
afterEach(() => {
  vi.useRealTimers()
})

describe('a layer under a moved group', () => {
  /** The one node the engine puts a matrix on, besides a picture's own, is the paint space. */
  const paintSpace = () => canvasGpu().containers.find(container => container.matrix)

  it('takes the group’s move back out before the brush writes', async () => {
    const { host } = await mounted(movedGroup())

    press(host, 300, 300)
    release(300, 300)

    expect(paintSpace()?.matrix?.tx).toBeCloseTo(-200, 10)
    expect(paintSpace()?.matrix?.ty).toBeCloseTo(-50, 10)
  })

  // What a `.psd` writes: a group moved 200 px used to export its layers where they were before.
  it('is read for a .psd where the group shows it, over the part it covers', async () => {
    const { engine } = await mounted(movedGroup())
    canvasGpu().sampled = []

    const pictures = readAll(engine.layerPictures())

    expect(pictures.map(picture => [picture.layerId, picture.left, picture.top])).toEqual([
      ['layer-1', 0, 0],
      ['ink', 200, 50],
    ])
    expect(canvasGpu().sampled.at(-1)).toMatchObject({ x: 200, y: 50, width: 824, height: 974 })
  })

  it('reads a layer moved out of the picture as no pixels at all', async () => {
    const gone = { ...pixelLayer('ink', 'Ink'), transform: { ...IDENTITY, x: 2000 } }
    const { engine } = await mounted(movedGroup(gone))
    canvasGpu().sampled = []

    const [, ink] = readAll(engine.layerPictures())

    expect(ink?.image.width).toBe(0)
    expect(canvasGpu().sampled).toHaveLength(1)
  })

  it('reads each layer only as it is taken', async () => {
    const { engine } = await mounted(movedGroup())
    canvasGpu().sampled = []

    const read = engine.layerPictures()
    const pictures = read && typeof read !== 'string' ? read[Symbol.iterator]() : null
    pictures?.next()

    expect(canvasGpu().sampled).toHaveLength(1)
  })
})

/** An engine that publishes its thumbnails, mounted on `state`, timers faked from then on. */
async function withThumbnails(state: CanvasState) {
  const published: Readonly<Record<string, LayerThumbnails>>[] = []
  const engine = new CanvasEngine({
    ...silentOptions(),
    onThumbnails: thumbnails => published.push(thumbnails),
  })
  const host = document.body.appendChild(document.createElement('div'))
  engine.setTool('brush')
  engine.apply(state)
  await engine.mount(host)
  await nextFrame()
  // The first ones, drawn once the opening has settled, on the page's own clock.
  await new Promise(resolve => setTimeout(resolve, 250))
  vi.useFakeTimers()
  return { engine, host, published }
}

describe('the thumbnails of the Layers rows', () => {
  const two = (): CanvasState => ({
    ...stacked([pixelLayer('layer-1', 'Background'), pixelLayer('ink', 'Ink')]),
    activeLayerId: 'ink',
  })

  it('draws again only the layer a stroke wrote on, and hands the others back as they were', async () => {
    const { engine, host, published } = await withThumbnails(two())
    const before = published.at(-1)
    expect(before && Object.keys(before)).toEqual(['layer-1', 'ink'])
    const drawn = canvasGpu().extracted.length

    press(host, 300, 300)
    release(300, 300)
    vi.advanceTimersByTime(1000)

    const after = published.at(-1)
    expect(after).not.toBe(before)
    expect(canvasGpu().extracted.length - drawn).toBe(1)
    expect(after?.['layer-1']).toBe(before?.['layer-1'])
    expect(after?.ink).not.toBe(before?.ink)
    engine.dispose()
  })

  it('draws nothing for a change that writes no pixel', async () => {
    const { engine, published } = await withThumbnails(two())
    const count = published.length
    const drawn = canvasGpu().extracted.length

    const state = two()
    engine.apply({
      ...state,
      layers: state.layers.map(layer => ({ ...layer, name: 'Renamed', visible: false })),
    })
    vi.advanceTimersByTime(1000)

    expect(published).toHaveLength(count)
    expect(canvasGpu().extracted.length).toBe(drawn)
    engine.dispose()
  })

  it('draws every layer of a float picture again under a new exposure, as its screen shows it', async () => {
    const { engine, published } = await withThumbnails({ ...two(), depth: 'float' })
    const before = published.at(-1)
    const drawn = canvasGpu().extracted.length

    engine.setView({ ...VIEW_1_1, exposure: -2 })
    vi.advanceTimersByTime(1000)

    expect(canvasGpu().extracted.length - drawn).toBe(2)
    expect(published.at(-1)?.ink).not.toBe(before?.ink)
    engine.dispose()
  })
})

describe('the pixels a save writes', () => {
  it('encodes again only the surfaces written since the last save', async () => {
    const { engine, host } = await mounted(
      stacked([pixelLayer('layer-1', 'Background'), pixelLayer('ink', 'Ink')]),
    )
    await engine.pixelSnapshots()
    canvasGpu().extracted = []

    await engine.pixelSnapshots()
    expect(canvasGpu().extracted).toHaveLength(0)

    press(host, 300, 300)
    release(300, 300)
    await engine.pixelSnapshots()
    expect(canvasGpu().extracted).toHaveLength(1)
  })

  // Taken after the flatten's encoding, the layers mixed two moments: the stack a save wrote, and
  // pixels a stroke had painted since.
  it('takes the surfaces painted since in the call’s own turn, a stroke landing after for the next save', async () => {
    const { engine, host } = await mounted(
      stacked([pixelLayer('layer-1', 'Background'), pixelLayer('ink', 'Ink')]),
    )
    await engine.pixelSnapshots()
    press(host, 300, 300)
    release(300, 300)
    const made = canvasGpu().texturesCreated
    canvasGpu().extracted = []

    const saving = engine.pixelSnapshots()
    const copy = canvasGpu().textures.at(-1)
    expect(canvasGpu().texturesCreated - made).toBe(1)
    press(host, 320, 320)
    release(320, 320)
    await saving

    expect(canvasGpu().extracted).toEqual([expect.objectContaining({ target: copy })])
    canvasGpu().extracted = []
    await engine.pixelSnapshots()
    expect(canvasGpu().extracted).toHaveLength(1)
  })

  // Flatten then ⌘Z gave every layer back as written: ⌘S encoded each again, a second per 2048².
  it('keeps the bytes of a layer an undo brings back, and draws its row again', async () => {
    const two = stacked([pixelLayer('layer-1', 'Background'), pixelLayer('ink', 'Ink')])
    const { engine, published } = await withThumbnails(two)
    await engine.pixelSnapshots()
    const [background] = two.layers
    if (!background) throw new Error('no layer')

    engine.apply({ ...two, layers: [background], activeLayerId: background.id })
    vi.advanceTimersByTime(1000)
    engine.apply(two)
    vi.advanceTimersByTime(1000)
    canvasGpu().extracted = []
    await engine.pixelSnapshots()

    expect(canvasGpu().extracted).toHaveLength(0)
    expect(Object.keys(published.at(-1) ?? {})).toEqual(['layer-1', 'ink'])
    engine.dispose()
  })

  // The loader hands back 200 × 100: a document of that size reads its saved layer pixel for pixel.
  it('writes a saved layer read back as the very bytes it was read from', async () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...SAVED])
    const { engine } = await mounted({ ...DEFAULT_CANVAS, width: 200, height: 100 })
    await engine.restoreSnapshot({ layerId: 'layer-1', mask: false, data: png })
    canvasGpu().extracted = []

    await expect(engine.pixelSnapshots()).resolves.toEqual([
      { layerId: 'layer-1', mask: false, data: png },
    ])
    expect(canvasGpu().extracted).toHaveLength(0)
  })
})
