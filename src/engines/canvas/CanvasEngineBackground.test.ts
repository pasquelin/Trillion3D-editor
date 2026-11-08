// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { layerFixture } from './canvas-fixtures'
import { greyOf } from './canvasEngineSupport1'
import { pixelLayer, UNLOCKED } from './canvasState'
import {
  canvasGpu,
  mounted,
  readsAndWrites,
  stacked,
  strokeBy,
  texturesFromHere,
} from './canvasEngineTest-fixtures'

/**
 * What takes colour away where a hole would be wrong — a mask, a layer whose transparency is
 * locked — lays the background colour instead, as Photoshop's eraser and Clear do. Against the Pixi
 * double: what is drawn, never what lands on a real GPU.
 */

const BACKGROUND = 0x336699

/** One pixel layer, masked; the mask is the second texture the engine builds (id 1). */
const MASK = 1
const masked = () =>
  stacked([{ ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } }])

/** One pixel layer whose transparency is locked; its pixels are texture 0. */
const alphaLocked = () => stacked([layerFixture({ locked: { ...UNLOCKED, alpha: true } })])

/** The sheet the last write into texture `id` drew: the brush's stamp, or a fill's. */
const sheetLast = (id: number) =>
  canvasGpu()
    .passes.filter(pass => pass.target === id && pass.children.length === 1)
    .at(-1)?.children[0]

describe('erasing on a mask', () => {
  it('lays the background colour’s grey under the eraser, by hand and by call', async () => {
    const { engine, host } = await mounted(masked(), 'eraser')
    engine.setPaintTarget('mask')
    engine.setBackground(BACKGROUND)
    canvasGpu().fills = []

    strokeBy(host, [100, 100], [140, 100])
    const byHand = { fill: canvasGpu().fills.at(-1), blend: sheetLast(MASK)?.blendMode }
    canvasGpu().fills = []
    engine.strokeAlong([{ x: 200, y: 200 }], 'eraser', DEFAULT_BRUSH)
    const byCall = { fill: canvasGpu().fills.at(-1), blend: sheetLast(MASK)?.blendMode }

    const painted = { fill: { color: greyOf(BACKGROUND), alpha: 1 }, blend: 'normal' }
    expect(byHand).toEqual(painted)
    expect(byCall).toEqual(painted)
  })

  it('clears a mask to the background colour’s grey', async () => {
    const { engine } = await mounted(masked())
    engine.setBackground(BACKGROUND)
    canvasGpu().painted = []
    canvasGpu().fills = []

    engine.fillLayer('layer-1', null, 'mask')

    expect(canvasGpu().painted).toContain(MASK)
    expect(canvasGpu().fills).toEqual([{ color: greyOf(BACKGROUND), alpha: 1 }])
  })
})

describe('erasing a layer whose transparency is locked', () => {
  it('paints the background colour, then puts each pixel’s alpha back, by hand and by call', async () => {
    const { engine, host, patches } = await mounted(alphaLocked(), 'eraser')
    engine.setBackground(BACKGROUND)
    engine.setBrush({ ...DEFAULT_BRUSH, opacity: 0.5 })
    texturesFromHere()
    canvasGpu().fills = []

    strokeBy(host, [100, 100], [140, 100])
    const byHand = { fill: canvasGpu().fills[0], blend: sheetLast(0)?.blendMode }
    const handOrder = readsAndWrites()
    texturesFromHere()
    canvasGpu().fills = []
    engine.strokeAlong([{ x: 200, y: 200 }], 'eraser', { ...DEFAULT_BRUSH, opacity: 0.5 })
    const byCall = { fill: canvasGpu().fills[0], blend: sheetLast(0)?.blendMode }

    const painted = { fill: { color: BACKGROUND, alpha: 0.5 }, blend: 'normal' }
    expect(byHand).toEqual(painted)
    expect(byCall).toEqual(painted)
    expect(handOrder).toEqual(['read', 'write', 'read', 'alpha', 'read', 'write', 'read', 'alpha'])
    expect(readsAndWrites()).toEqual(['read', 'write', 'read', 'alpha'])
    expect(patches).toHaveLength(2)
  })

  it('clears it to the background colour, its alpha put back, as one history entry', async () => {
    const { engine, patches } = await mounted(alphaLocked(), 'move')
    engine.setBackground(BACKGROUND)
    texturesFromHere()
    canvasGpu().fills = []

    expect(engine.fillLayer(null, null)).toBeNull()

    expect(canvasGpu().fills[0]).toEqual({ color: BACKGROUND, alpha: 1 })
    expect(sheetLast(0)?.blendMode).toBe('normal')
    expect(readsAndWrites()).toEqual(['read', 'write', 'read', 'alpha'])
    expect(patches).toHaveLength(1)
  })
})
