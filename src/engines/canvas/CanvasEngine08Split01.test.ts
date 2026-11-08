// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS } from './canvasState'

/**
 * jsdom has no WebGL context, so Pixi is doubled. What is tested here is what the engine
 * *decides* — which surfaces it builds, which gesture a click starts, what it publishes — never
 * what lands on the GPU, which only a real renderer could tell.
 *
 * It exists because the alternative was believed for a while: that this file could not be tested
 * at all. A guard added to `apply` then silently stopped a freshly opened document from ever
 * building a texture, and nothing caught it.
 */
import { drag, mounted, press, release, toldFrame } from './canvasEngineTest-fixtures'

const FRAME = { x: 100, y: 100, width: 300, height: 200 }

describe('the crop tool', () => {
  it('tells the frame placed on release, once a frame, without cropping anything', async () => {
    const { host, cropFrames, patches } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 100, 100)
    drag(host, 250, 200)
    drag(host, 400, 300)
    release(400, 300)

    expect(await toldFrame(cropFrames)).toEqual(FRAME)
    expect(cropFrames).toHaveLength(1)
    expect(patches).toEqual([])
  })

  it('says a grip of the placed frame pulls across its edge', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'crop')
    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)

    drag(host, 400, 200)

    expect(host.querySelector('canvas')?.style.cursor).toBe('ew-resize')
  })

  it('offers no rotation outside a corner of the frame', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'crop')
    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)

    drag(host, 412, 312)

    expect(host.querySelector('canvas')?.style.cursor).toBe('')
  })

  // An engine built afresh for a picture read again shows the frame its session kept.
  it('takes the frame the session holds, its grips live, telling nothing back', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    engine.setCropFrame(FRAME)
    drag(host, 400, 200)

    expect(host.querySelector('canvas')?.style.cursor).toBe('ew-resize')
    expect(await toldFrame(cropFrames)).toBeNull()
  })

  it('holds a frame handed in inside the picture, and tells the session what it holds', async () => {
    const { engine, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    engine.setCropFrame({ x: 900, y: 900, width: 400, height: 400 })

    expect(await toldFrame(cropFrames)).toEqual({ x: 900, y: 900, width: 124, height: 124 })
  })

  it('holds no frame handed in under another tool', async () => {
    const { engine, cropFrames } = await mounted(DEFAULT_CANVAS, 'brush')

    engine.setCropFrame(FRAME)

    expect(cropFrames).toEqual([])
    expect(await toldFrame(cropFrames)).toBeNull()
  })

  it('takes the frame off screen on ⎋, and tells the session', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)
    expect(await toldFrame(cropFrames)).toEqual(FRAME)

    engine.dropCrop()

    expect(await toldFrame(cropFrames)).toBeNull()
  })

  // Cancel by an agent: the session let it go first, and nothing is told back over it.
  it('lets go of the frame the session lets go of, and of a frame not told yet', async () => {
    const { engine, host, cropFrames } = await mounted(DEFAULT_CANVAS, 'crop')

    press(host, 100, 100)
    drag(host, 400, 300)
    release(400, 300)
    engine.setCropFrame(null)

    expect(await toldFrame(cropFrames)).toBeNull()
    expect(cropFrames).toEqual([])
    drag(host, 400, 200)
    expect(host.querySelector('canvas')?.style.cursor).toBe('')
  })
})
