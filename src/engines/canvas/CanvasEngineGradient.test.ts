// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { greyOf } from './canvasEngineSupport1'
import { DEFAULT_CANVAS, pixelLayer, type CanvasState } from './canvasState'
import {
  canvasGpu,
  drag,
  mounted,
  nextFrame,
  overlayRecorder,
  padlocked,
  press,
  release,
  stacked,
} from './canvasEngineTest-fixtures'

/**
 * The gradient tool against the Pixi double: what a drag lays and when, what it is cut to, and
 * where it is refused — never what lands on a real GPU.
 */

const RED = 0xff0000
const BLUE = 0x0000ff

/** A gradient armed with red in front, blue behind and a half-opaque brush. */
async function armed(state: CanvasState = DEFAULT_CANVAS) {
  const harness = await mounted(state, 'gradient')
  harness.engine.setBrush({ ...DEFAULT_BRUSH, color: RED, opacity: 0.5 })
  harness.engine.setBackground(BLUE)
  canvasGpu().painted = []
  canvasGpu().stamps = []
  canvasGpu().containers = []
  return harness
}

describe('the gradient tool', () => {
  it('writes nothing while the hand drags, then one history entry on the release', async () => {
    const { host, patches } = await armed()

    press(host, 100, 200)
    drag(host, 300, 200)
    expect(canvasGpu().painted).toEqual([])
    expect(patches).toHaveLength(0)

    release(300, 200)

    expect(patches).toHaveLength(1)
    // The base layer's surface, built first; the rest are the tiles kept for the undo.
    expect(canvasGpu().painted).toContain(0)
  })

  it('runs from the foreground where it was pressed to the background where it was let go', async () => {
    const { host } = await armed()

    press(host, 100, 200)
    drag(host, 300, 200)
    release(300, 200)

    const [gradient] = canvasGpu().gradients
    expect(gradient?.options).toMatchObject({
      type: 'linear',
      start: { x: 100, y: 200 },
      end: { x: 300, y: 200 },
      colorStops: [
        { offset: 0, color: RED },
        { offset: 1, color: BLUE },
      ],
      textureSpace: 'global',
    })
    // At the brush's opacity, over the whole document, and let go once laid.
    expect(canvasGpu().fills).toContainEqual({ fill: expect.anything(), alpha: 0.5 })
    expect(canvasGpu().stamps.at(-1)).toEqual({ x: 0, y: 0, width: 1024, height: 1024 })
    expect(gradient?.destroyed).toBe(true)
  })

  // Pixi turns a line climbing to the right about its other diagonal: see `gradientSheet`.
  it('lays a line climbing to the right on a sheet drawn upside down', async () => {
    const { host } = await armed()

    press(host, 100, 300)
    drag(host, 300, 100)
    release(300, 100)

    expect(canvasGpu().gradients[0]?.options).toMatchObject({
      start: { x: 100, y: -300 },
      end: { x: 300, y: -100 },
    })
    expect(canvasGpu().stamps.at(-1)).toEqual({ x: 0, y: -1024, width: 1024, height: 1024 })
    const sheet = canvasGpu().containers.find(container => container.scale.y === -1)
    expect(sheet).toBeDefined()
  })

  it('cuts it to the selection, as the bucket is', async () => {
    const { engine, host } = await armed()
    engine.setSelection({ kind: 'ellipse', rect: { x: 0, y: 0, width: 100, height: 100 } })
    canvasGpu().containers = []

    press(host, 30, 30)
    drag(host, 90, 90)
    release(90, 90)

    expect(canvasGpu().containers.some(container => container.mask !== null)).toBe(true)
  })

  it('lays nothing for a click, which gives the gradient no direction', async () => {
    const { host, patches } = await armed()

    press(host, 100, 100)
    release(100, 100)

    expect(patches).toHaveLength(0)
    expect(canvasGpu().gradients).toHaveLength(0)
  })

  it('holds the line to 45° steps while Shift is down', async () => {
    const { host } = await armed()

    press(host, 100, 100)
    drag(host, 300, 110, true)
    release(300, 110)

    const end = canvasGpu().gradients[0]?.options.end
    expect(end).toMatchObject({ y: 100 })
  })

  it('lays nothing on a padlocked layer, by hand or by call', async () => {
    const { engine, host, patches } = await armed(padlocked())

    press(host, 100, 100)
    drag(host, 200, 200)
    release(200, 200)
    const line = { from: { x: 0, y: 0 }, to: { x: 10, y: 0 } }
    const refusal = engine.gradientLayer(null, line, { from: RED, to: BLUE, opacity: 1 })

    expect(refusal).toBe('paintLocked')
    expect(patches).toHaveLength(0)
    expect(canvasGpu().gradients).toHaveLength(0)
  })

  it('paints the mask in greys once the brush is aimed at it', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine, host } = await armed(masked)
    engine.setPaintTarget('mask')
    canvasGpu().painted = []

    press(host, 100, 100)
    drag(host, 200, 100)
    release(200, 100)

    // The layer's texture is built first, its mask second.
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
    expect(canvasGpu().gradients[0]?.options.colorStops).toEqual([
      { offset: 0, color: greyOf(RED) },
      { offset: 1, color: greyOf(BLUE) },
    ])
  })

  it('greys the colours of one laid by call on a mask it names', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine } = await armed(masked)
    const line = { from: { x: 0, y: 0 }, to: { x: 10, y: 0 } }

    engine.gradientLayer('layer-1', line, { from: RED, to: BLUE, opacity: 1 }, 'mask')

    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().gradients[0]?.options.colorStops).toEqual([
      { offset: 0, color: greyOf(RED) },
      { offset: 1, color: greyOf(BLUE) },
    ])
  })

  // Laid at the release, it would land under the tool armed meanwhile.
  it('drops its line when another tool is armed mid-drag', async () => {
    const { engine, host, patches } = await armed()
    press(host, 100, 200)
    drag(host, 300, 200)
    const free = engine.handsFree(1000)

    engine.setTool('brush')
    const letGo = await free
    release(300, 200)

    expect(letGo).toBe(true)
    expect(patches).toHaveLength(0)
    expect(canvasGpu().gradients).toHaveLength(0)
  })

  it('shows its line, ringed at both ends, only while the hand drags', async () => {
    const { rings } = overlayRecorder()
    const { host } = await armed()

    press(host, 100, 100)
    drag(host, 200, 150)
    await nextFrame()
    const dragging = rings.map(ring => ring.slice(0, 2))
    rings.length = 0
    release(200, 150)
    await nextFrame()

    expect(dragging).toEqual(
      expect.arrayContaining([
        [100, 100],
        [200, 150],
      ]),
    )
    expect(rings).toEqual([])
  })
})
