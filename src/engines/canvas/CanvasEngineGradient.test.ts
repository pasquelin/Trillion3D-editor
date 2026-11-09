// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { greyOf } from './canvasEngineSupport1'
import type { GradientKind } from './gradient'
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
  type Placed,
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

describe('the other kinds of gradient', () => {
  /** The sprite a gradient Pixi has no fill for is laid as, and the picture it draws. */
  function pictureLaid(): { sheet: Placed; pixels: Uint8Array } {
    const sheet = canvasGpu().sprites.find(sprite => {
      const texture = sprite.texture
      return typeof texture === 'object' && texture !== null && 'source' in texture
    })
    // What the double's `Texture` keeps of its source: the `BufferImageSource` it was built on.
    const source = (sheet?.texture as { source?: { resource: Uint8Array } } | undefined)?.source
    if (!sheet || !source) throw new Error('no picture laid')
    return { sheet, pixels: source.resource }
  }

  it('lays a radial one as a picture of the document, at the brush’s opacity', async () => {
    const { engine, host, patches } = await armed()
    engine.setGradient({ kind: 'radial', reverse: false })
    canvasGpu().sprites = []

    press(host, 512, 512)
    drag(host, 612, 512)
    release(612, 512)

    expect(canvasGpu().gradients).toHaveLength(0)
    const { sheet, pixels } = pictureLaid()
    expect(sheet.position).toMatchObject({ x: 0, y: 0 })
    expect(sheet.alpha).toBe(0.5)
    // Red at the centre, blue a hundred pixels off and beyond.
    const at = (x: number, y: number) => [
      ...pixels.subarray((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4),
    ]
    // A pixel's centre is half a pixel off the press either way: all but red.
    expect(at(512, 512)[0]).toBeGreaterThan(250)
    expect(at(512, 512)[2]).toBeLessThan(5)
    expect(at(512, 700)).toEqual([0, 0, 255, 255])
    expect(patches).toHaveLength(1)
  })

  it('lays only over the selection’s box, its cut left to the selection', async () => {
    const { engine, host } = await armed()
    engine.setGradient({ kind: 'diamond', reverse: false })
    engine.setSelection({ kind: 'rect', rect: { x: 100, y: 200, width: 50, height: 40 } })
    canvasGpu().sprites = []

    press(host, 120, 220)
    drag(host, 140, 220)
    release(140, 220)

    const { sheet, pixels } = pictureLaid()
    expect(sheet.position).toMatchObject({ x: 100, y: 200 })
    expect(pixels).toHaveLength(50 * 40 * 4)
  })

  it('lays a reflected one as Pixi’s linear, mirrored about its start', async () => {
    const { engine, host } = await armed()
    engine.setGradient({ kind: 'reflected', reverse: false })

    press(host, 300, 200)
    drag(host, 400, 200)
    release(400, 200)

    expect(canvasGpu().gradients[0]?.options).toMatchObject({
      start: { x: 200, y: 200 },
      end: { x: 400, y: 200 },
      colorStops: [
        { offset: 0, color: BLUE },
        { offset: 0.5, color: RED },
        { offset: 1, color: BLUE },
      ],
    })
  })

  it('runs from the background to the foreground reversed', async () => {
    const { engine, host } = await armed()
    engine.setGradient({ kind: 'linear', reverse: true })

    press(host, 100, 200)
    drag(host, 300, 200)
    release(300, 200)

    expect(canvasGpu().gradients[0]?.options.colorStops).toEqual([
      { offset: 0, color: BLUE },
      { offset: 1, color: RED },
    ])
  })

  it('lays the kind a call names, whatever the tool holds', async () => {
    const { engine } = await armed()
    canvasGpu().sprites = []
    const kind: GradientKind = 'angle'
    const line = { from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, kind }

    expect(engine.gradientLayer(null, line, { from: RED, to: BLUE, opacity: 1 })).toBeNull()

    expect(canvasGpu().gradients).toHaveLength(0)
    expect(pictureLaid().sheet.alpha).toBe(1)
  })
})
