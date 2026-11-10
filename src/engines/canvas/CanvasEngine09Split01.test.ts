// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer, textLayer, type PixelLayer } from './canvasState'

/**
 * jsdom has no WebGL context, so Pixi is doubled. What is tested here is what the engine
 * *decides* — which surfaces it builds, which gesture a click starts, what it publishes — never
 * what lands on the GPU, which only a real renderer could tell.
 *
 * It exists because the alternative was believed for a while: that this file could not be tested
 * at all. A guard added to `apply` then silently stopped a freshly opened document from ever
 * building a texture, and nothing caught it.
 */
import {
  canvasGpu,
  cursorOn,
  drag,
  flushMicrotasks,
  mounted,
  press,
  readsShowing,
  release,
  SAVED,
  stacked,
} from './canvasEngineTest-fixtures'
import { maskKey } from './compositor'

describe('the transform grips', () => {
  const armed = async () => {
    const harness = await mounted()
    harness.engine.setTool('move')
    return harness
  }

  const offset = (): Promise<Awaited<ReturnType<typeof mounted>>> =>
    mounted(
      stacked([
        { ...pixelLayer('layer-1', 'Background'), transform: { ...IDENTITY, x: 200, y: 200 } },
      ]),
    )

  it('takes a corner grip rather than moving the layer', async () => {
    const { host, layers } = await armed()

    press(host, 1024, 1024)
    drag(host, 1224, 1224)

    expect(layers.at(-1)).toMatch(/^transform:layer-1:/)
  })

  it('puts the grips on the picture the layer holds, not on the surface around it', async () => {
    // A picture of 200 × 100, centred in the 1024² document: at 412,462.
    const { host, engine, layers } = await mounted(
      stacked([{ ...pixelLayer('layer-1', 'Background'), source: 'take-1' }]),
    )
    engine.setTool('move')
    await flushMicrotasks()

    press(host, 612, 562)
    drag(host, 812, 662)

    expect(layers.at(-1)).toBe('transform:layer-1:2.00:2.00:0.00')
  })

  it('scales from the far corner, so the opposite one stays put', async () => {
    const { host, layers } = await armed()

    press(host, 1024, 1024)
    drag(host, 2048, 2048)

    expect(layers.at(-1)).toBe('transform:layer-1:2.00:2.00:0.00')
  })

  it('reports where the layer is, not how far the pointer went', async () => {
    const { host, layers } = await armed()

    press(host, 1024, 1024)
    drag(host, 2048, 2048)
    drag(host, 1536, 1536)

    expect(layers.at(-1)).toBe('transform:layer-1:1.50:1.50:0.00')
  })

  it('turns the layer by the zone just outside a corner', async () => {
    const { engine, host, layers } = await offset()
    engine.setTool('move')

    // Beyond the north-west corner (200, 200) — too far out for the grip, inside the rotation
    // ring — then a quarter turn about the middle at (712, 712).
    press(host, 190, 190)
    drag(host, 1234, 190)

    expect(layers.at(-1)).toMatch(/^transform:layer-1:1\.00:1\.00:1\.5/)
  })

  it('moves the layer for a drag that started just inside the same corner', async () => {
    const { engine, host, layers } = await offset()
    engine.setTool('move')

    press(host, 210, 210)
    drag(host, 240, 240)

    expect(layers.at(-1)).toBe('translate:layer-1:230:230')
  })

  it('says a grip pulls across the edge when the pointer rests on one', async () => {
    const { host } = await armed()

    drag(host, 1024, 512)

    expect(cursorOn(host)).toBe('ew-resize')
  })

  it('says a corner pulls along its diagonal', async () => {
    const { host } = await armed()

    drag(host, 1024, 1024)

    expect(cursorOn(host)).toBe('nwse-resize')
  })

  it('draws a turning cursor over the zone outside a corner', async () => {
    const { host } = await armed()

    drag(host, 1034, 1034)

    expect(cursorOn(host)).toContain('data:image/svg+xml')
  })
})

describe('the box of a pixel layer, read off its pixels', () => {
  const SIDE = 256
  const SURFACE = { width: SIDE, height: SIDE }
  /** Where Place laid a 200 × 100 picture in its surface, the layer moved back to its corner. */
  const PHOTO = { x: 28, y: 78, width: 200, height: 100 }
  const placed: PixelLayer = {
    ...pixelLayer('coin', 'Coin'),
    source: 'Sprites/Coin.png',
    fit: false,
    transform: { ...IDENTITY, x: -28, y: -78 },
  }
  const picture = (layers: PixelLayer[]) => ({ ...stacked(layers), width: SIDE, height: SIDE })

  /** The placed layer as a reopened picture holds it: its saved pixels, not its source. */
  async function reopened() {
    // Set first: the box may be drawn, and read, at any frame from the first write on.
    readsShowing(SURFACE, [PHOTO])
    const harness = await mounted({ ...DEFAULT_CANVAS, ...SURFACE })
    await harness.engine.restoreSnapshot({ layerId: 'coin', mask: false, data: SAVED })
    harness.engine.apply(picture([placed]))
    await flushMicrotasks()
    harness.engine.setTool('move')
    return harness
  }

  /** What the move box offers at `x`, `y`: a grip's cursor, or nothing. */
  const over = (host: HTMLElement, x: number, y: number) => {
    drag(host, x, y)
    return cursorOn(host)
  }

  // Its saved pixels laid whole said nothing of where its picture lay: the box framed its 256²
  // surface, offset by the layer's own move.
  it('frames a placed layer reopened by what its saved pixels show', async () => {
    const { host } = await reopened()

    expect([over(host, 0, 0), over(host, 200, 100), over(host, 100, 100)]).toEqual([
      'nwse-resize',
      'nwse-resize',
      'ns-resize',
    ])
    expect(over(host, 228, 178)).toBe('')
    expect(canvasGpu().decoded).toEqual([])
  })

  // Read once and kept, the box never followed what was painted on the layer since.
  it('reads it again once the layer is written, painted outside its picture', async () => {
    const { engine, host } = await reopened()
    expect(over(host, 200, 100)).toBe('nwse-resize')

    readsShowing(SURFACE, [PHOTO, { x: 178, y: 228, width: 70, height: 20 }])
    engine.fillLayer('coin', 0x00ff00)

    expect([over(host, 0, 0), over(host, 220, 170)]).toEqual(['nwse-resize', 'nwse-resize'])
  })

  // Duplicated before its box was ever shown, the copy framed the whole document.
  it('frames a duplicate made straight away on the copied picture', async () => {
    const { engine, host } = await reopened()

    engine.copyInto('coin', 'copy')
    engine.apply(picture([placed, { ...placed, id: 'copy', name: 'Copy' }]))
    await flushMicrotasks()

    expect([over(host, 0, 0), over(host, 200, 100)]).toEqual(['nwse-resize', 'nwse-resize'])
    expect(canvasGpu().decoded).toEqual([])
  })

  // Written into while the stack the engine held still called it a caption, the merged layer kept
  // its words' box, and the stroke merged into it lay outside it.
  it('frames a caption merged into by what the merge laid, not its words alone', async () => {
    readsShowing(SURFACE, [
      { x: 10, y: 10, width: 50, height: 20 },
      { x: 150, y: 150, width: 70, height: 20 },
    ])
    const caption = textLayer('caption', 'Hello', { x: 10, y: 10 })
    const { engine, host } = await mounted({
      ...stacked([caption, pixelLayer('ink', 'Ink')]),
      width: SIDE,
      height: SIDE,
    })
    await flushMicrotasks()

    expect(engine.mergeInto('caption', ['ink'])).toBeNull()
    engine.apply(picture([pixelLayer('caption', 'Caption')]))
    engine.setTool('move')

    expect([over(host, 10, 10), over(host, 220, 170)]).toEqual(['nwse-resize', 'nwse-resize'])
  })

  // Its copy poured back let its words' box go, and its drawing, unchanged, was never redrawn to
  // set it again: the caption stood for the whole picture, and a click anywhere opened it.
  it('frames a caption brought back by undoing a merge into it by its words again', async () => {
    const caption = textLayer('caption', 'Hello', { x: 10, y: 10 })
    const before = { ...stacked([caption, pixelLayer('ink', 'Ink')]), width: SIDE, height: SIDE }
    const { engine, host, captions } = await mounted(before)
    await flushMicrotasks()
    const merge = engine.holdStep()
    const token = engine.keepSurfaces(['caption', maskKey('caption')], 'layer:merge', ['ink'])
    expect(engine.mergeInto('caption', ['ink'])).toBeNull()
    merge()
    engine.apply(picture([pixelLayer('caption', 'Caption')]))

    const undo = engine.holdStep()
    expect(token && engine.restoreSurfaces(token)).toBe(true)
    undo()
    engine.apply(before)
    engine.setTool('text')
    press(host, 200, 200)
    release()

    expect(captions).toEqual([{ at: { x: 200, y: 200 }, box: null }])
  })

  // Nothing shown was read again at every frame asked for — at every move of a drag of its box.
  it('reads an empty layer once, and nothing while its box is dragged', async () => {
    const { engine, host, layers } = await mounted(picture([pixelLayer('empty', 'Empty')]))
    engine.setTool('move')
    canvasGpu().reads = 0

    // Showing nothing, it is framed whole: its south-east grip at the picture's corner.
    expect(over(host, 256, 256)).toBe('nwse-resize')
    press(host, 256, 256)
    drag(host, 300, 300)
    drag(host, 340, 340)

    expect(layers.at(-1)).toMatch(/^transform:empty:/)
    expect(canvasGpu().reads).toBe(1)
  })
})
