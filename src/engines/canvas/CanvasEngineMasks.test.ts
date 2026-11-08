// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { groupLayer, IDENTITY, pixelLayer, textLayer, type CanvasState } from './canvasState'
import { placementOf } from './layerSpace'
import { LUMA_WEIGHTS } from '@shared/domain/color'
import { LUMA } from './adjustFilter'
import { greyOf } from './canvasEngineSupport1'
import { DEFAULT_VIEW } from './viewport'
import { canvasGpu, drag, mounted, press, release, stacked } from './canvasEngineTest-fixtures'

/** One pixel layer, masked; the mask is the second texture the engine builds (id 1). */
const masked = (): CanvasState =>
  stacked([{ ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } }])

const MASK = 1

describe('a mask given to a layer', () => {
  it('is filled whole as asked, once its surface exists', async () => {
    const { engine } = await mounted()

    engine.fillMask('layer-1', 'hide')
    canvasGpu().painted = []
    engine.apply(masked())

    expect(canvasGpu().painted).toContain(MASK)
  })

  it('is filled at once when it already exists', async () => {
    const { engine } = await mounted(masked())
    canvasGpu().painted = []

    engine.fillMask('layer-1', 'reveal')

    expect(canvasGpu().painted).toEqual([MASK])
  })
})

describe('a mask inverted', () => {
  // Its own undo: the history runs it again, so nothing is recorded — no tiles, no copies kept.
  it('rewrites the mask in place, recording nothing', async () => {
    const { engine, patches } = await mounted(masked())
    canvasGpu().painted = []

    expect(engine.invertMask('layer-1')).toBe(true)

    expect(canvasGpu().painted).toContain(MASK)
    expect(patches).toEqual([])
  })

  it('is refused to a layer without a mask, recording nothing', async () => {
    const { engine, patches } = await mounted(stacked([pixelLayer('layer-1', 'Background')]))

    expect(engine.invertMask('layer-1')).toBe(false)
    expect(patches).toEqual([])
  })
})

describe('a mask applied', () => {
  it('cuts the layer through its mask and writes the result back into the layer', async () => {
    const { engine } = await mounted(masked())
    canvasGpu().painted = []

    engine.applyMask('layer-1')

    // A scratch texture first, then the layer's own (id 0); the mask itself is only read.
    const [scratch, layer] = canvasGpu().painted
    expect(scratch).not.toBe(0)
    expect(layer).toBe(0)
    expect(canvasGpu().painted).not.toContain(MASK)
  })

  // A merge draws what was seen of the upper layer: its pixels with the mask cut in.
  it('is cut into the upper layer before a merge draws it into the one below', async () => {
    const two = stacked([
      pixelLayer('below', 'Below'),
      { ...pixelLayer('above', 'Above'), mask: { enabled: true, linked: true } },
    ])
    const { engine } = await mounted(two)
    canvasGpu().painted = []

    engine.mergeInto('below', 'above')

    // A scratch texture with the cut first, then the layer below (id 0).
    const [scratch, below] = canvasGpu().painted
    expect(scratch).toBeGreaterThan(2)
    expect(below).toBe(0)
  })
})

describe('a mask shown alone', () => {
  it('lays the mask in greys over the picture while the view asks, and takes it away after', async () => {
    const { engine } = await mounted(masked())
    const sprites = canvasGpu().sprites.length

    engine.setView({ ...DEFAULT_VIEW, maskAlone: true })
    expect(canvasGpu().sprites.length).toBe(sprites + 1)

    engine.setView({ ...DEFAULT_VIEW, maskAlone: false })
    engine.setView({ ...DEFAULT_VIEW, maskAlone: true })
    expect(canvasGpu().sprites.length).toBe(sprites + 2)
  })

  // Placed by the layer's own transform alone, it sat off the layer as soon as its group moved.
  it('lays it where the layer wears it, under a moved and turned group', async () => {
    const [layer] = masked().layers
    if (!layer) throw new Error('the fixture has no layer')
    const group = {
      ...groupLayer('g', 'Group', [{ ...layer, transform: { ...IDENTITY, x: 5 } }]),
      transform: { ...IDENTITY, x: 30, y: 10, rotation: Math.PI / 2 },
    }
    const { engine } = await mounted(stacked([group]))

    engine.setView({ ...DEFAULT_VIEW, maskAlone: true })

    const placed = placementOf(stacked([group]), group.children[0] ?? layer, true)
    // Turned with its group, not lying as its own transform has it.
    expect(placed.b).toBeCloseTo(1)
    expect(canvasGpu().sprites.at(-1)?.matrix).toEqual(placed)
  })
})

describe('painting a mask', () => {
  it('lays the brush’s grey, as a mask reads one channel', () => {
    expect(greyOf(0xff0000)).toBe(0x363636)
    expect(greyOf(0xffffff)).toBe(0xffffff)
    expect(greyOf(0x000000)).toBe(0)
  })

  // A colour brushed on a mask and the same colour under a Threshold come to one grey.
  it('weighs a colour into grey as the grading passes do', () => {
    const [red, green, blue] = LUMA_WEIGHTS
    const shaded = (color: number) => greyOf(color) & 0xff

    expect(LUMA).toBe(`const vec3 LUMA = vec3(${red}, ${green}, ${blue});`)
    expect(shaded(0x00ff00)).toBe(Math.round(green * 255))
    expect(shaded(0x336699)).toBe(Math.round(red * 0x33 + green * 0x66 + blue * 0x99))
  })

  it('paints the mask, not the pixels, once aimed at it', async () => {
    const { engine, host } = await mounted(masked())
    engine.setPaintTarget('mask')
    canvasGpu().painted = []

    press(host, 100, 100)
    drag(host, 120, 120)
    release()

    expect(canvasGpu().painted).toContain(MASK)
    expect(canvasGpu().painted).not.toContain(0)
  })

  // Clear as the eraser does, to the background's grey — white until it is changed: transparent
  // would hide as black does rather than give the layer back.
  it('fills a mask it names, by call, with the colour’s grey, and clears it to white', async () => {
    const { engine } = await mounted(masked())
    canvasGpu().painted = []
    canvasGpu().fills = []

    engine.fillLayer('layer-1', 0xff0000, 'mask')
    engine.fillLayer('layer-1', null, 'mask')

    expect(canvasGpu().painted).toContain(MASK)
    expect(canvasGpu().painted).not.toContain(0)
    expect(canvasGpu().fills).toEqual([
      { color: greyOf(0xff0000), alpha: 1 },
      { color: 0xffffff, alpha: 1 },
    ])
  })

  it('never takes a caption’s pixels for its mask’s', async () => {
    const caption = {
      ...textLayer('words', 'Hi', { x: 0, y: 0 }),
      mask: { enabled: true, linked: true },
    }
    const { engine } = await mounted(stacked([caption]))

    expect(engine.invertMask('words')).toBe(true)
  })
})
