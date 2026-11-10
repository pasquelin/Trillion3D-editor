// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import type { CanvasEngine } from './CanvasEngine'
import { DEFAULT_CANVAS, pixelLayer, type Rect } from './canvasState'
import { reframed } from './reframe'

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
  drag,
  flushMicrotasks,
  mounted,
  press,
  readsShowing,
  release,
  stacked,
  toldFrame,
} from './canvasEngineTest-fixtures'

/** The pixel half of a crop to `frame`, as the crop's command asks it of the engine. */
function cropped(engine: CanvasEngine, frame: Rect | null): void {
  if (!frame) throw new Error('No frame was placed')
  engine.cropSurfaces(frame, reframed(DEFAULT_CANVAS, frame).carries)
}

describe('the crop tool', () => {
  it('leaves a key typed into a prompt alone', async () => {
    const { host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)

    const field = document.createElement('input')
    document.body.appendChild(field)
    field.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }))
    field.remove()

    expect(await toldFrame(cropFrames)).toEqual({ x: 100, y: 100, width: 300, height: 200 })
  })

  it('carries the kept region into the new surface, not the document’s corner', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')
    canvasGpu().sprites.length = 0

    press(host, 900, 900)
    drag(host, 2000, 2000)
    release(2000, 2000)
    // What the crop's command asks of the engine once Apply hands it the frame.
    cropped(engine, await toldFrame(cropFrames))

    expect(canvasGpu().sprites[0]?.matrix).toMatchObject({ a: 1, d: 1, tx: -900, ty: -900 })
  })

  // Image size: the old picture drawn across the whole new surface, scaled rather than cut.
  it('stretches every surface over the new size when it resamples', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS)
    canvasGpu().sprites.length = 0

    engine.resampleSurfaces({ width: 512, height: 2048 })

    const carried = canvasGpu().sprites[0]?.matrix
    expect([carried?.a, carried?.d]).toEqual([0.5, 2])
    expect(canvasGpu().textures.at(-1)).toMatchObject({ width: 512, height: 2048 })
  })

  it('drops the frame when the document changes size under it', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 800, 100)
    drag(host, 1000, 400)
    release(1000, 400)
    engine.apply({ ...DEFAULT_CANVAS, width: 512, height: 2048 })

    expect(await toldFrame(cropFrames)).toBeNull()
  })

  it('moves the picture’s grips with the pixels when the document is cropped', async () => {
    const { engine, host, layers, cropFrames } = await mounted(
      stacked([{ ...pixelLayer('layer-1', 'Background'), source: 'take-1' }]),
      'crop',
    )
    // 200 × 100 centred in 1024²: the picture sits at 412,462.
    await flushMicrotasks()

    press(host, 400, 450)
    drag(host, 700, 600)
    release(700, 600)
    cropped(engine, await toldFrame(cropFrames))
    // Recut, its pixels are read for where they lie: the picture at 12,12 of a 300 × 150 surface.
    readsShowing({ width: 300, height: 150 }, [{ x: 12, y: 12, width: 200, height: 100 }])
    engine.setTool('move')

    // The picture now sits at 12,12 in a 300 × 150 document, so its south-east grip is at 212,112.
    press(host, 212, 112)
    drag(host, 412, 212)

    expect(layers.at(-1)).toBe('transform:layer-1:2.00:2.00:0.00')
  })

  it('gives the new surface the frame’s own size', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')
    const before = canvasGpu().texturesCreated

    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)
    cropped(engine, await toldFrame(cropFrames))

    expect(canvasGpu().texturesCreated).toBeGreaterThan(before)
    expect(canvasGpu().painted.length).toBeGreaterThan(0)
  })

  it('leaves the pixels alone', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)

    expect(patches).toEqual([])
  })
})
