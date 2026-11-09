// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { greyOf } from './canvasEngineSupport1'
import { pixelLayer } from './canvasState'
import {
  alphaLocked,
  canvasGpu,
  mounted,
  stacked,
  strokeBy,
  strokesLaid,
  texturesFromHere,
} from './canvasEngineTest-fixtures'
import { KEEPING_ALPHA } from './strokeBlends'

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

/** How each stroke laid on surface `id` laid its coverage: the ink, and the blend. */
const inksLaid = (id: number) =>
  strokesLaid(id).flatMap(({ laid }) =>
    laid.map(node => ({ tint: node.tint, blend: node.blendMode })),
  )

/** The sheet the last write into texture `id` drew: a fill's. */
const sheetLast = (id: number) =>
  canvasGpu()
    .passes.filter(pass => pass.target === id && pass.children.length === 1)
    .at(-1)?.children[0]

describe('erasing on a mask', () => {
  it('lays the background colour’s grey under the eraser, by hand and by call', async () => {
    const { engine, host } = await mounted(masked(), 'eraser')
    engine.setPaintTarget('mask')
    engine.setBackground(BACKGROUND)

    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const byHand = new Set(inksLaid(MASK).map(ink => JSON.stringify(ink)))
    texturesFromHere()
    engine.strokeAlong([{ x: 200, y: 200 }], 'eraser', DEFAULT_BRUSH)
    const byCall = new Set(inksLaid(MASK).map(ink => JSON.stringify(ink)))

    const painted = new Set([JSON.stringify({ tint: greyOf(BACKGROUND), blend: 'normal' })])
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
    expect(canvasGpu().fills).toEqual([{ color: greyOf(BACKGROUND) }])
  })
})

describe('erasing a layer whose transparency is locked', () => {
  it('paints the background colour atop, at each pixel’s own alpha', async () => {
    const { engine, host, patches } = await mounted(alphaLocked(), 'eraser')
    engine.setBackground(BACKGROUND)
    engine.setBrush({ ...DEFAULT_BRUSH, opacity: 0.5 })
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(inksLaid(0)).toEqual([
      { tint: BACKGROUND, blend: KEEPING_ALPHA },
      { tint: BACKGROUND, blend: KEEPING_ALPHA },
    ])
    expect(patches).toHaveLength(1)
  })

  // The tab's session tells its engine every colour, in front or not (`useImageEngine`): a call
  // lays the background the engine holds.
  it('paints the tab’s background by call, as by hand', async () => {
    const { engine, host } = await mounted(alphaLocked(), 'eraser')
    engine.setBackground(BACKGROUND)

    texturesFromHere()
    engine.strokeAlong([{ x: 200, y: 200 }], 'eraser', DEFAULT_BRUSH)
    const byCall = inksLaid(0).map(ink => ink.tint)
    texturesFromHere()
    strokeBy(host, [100, 100], [100, 100])

    expect(byCall).toEqual([BACKGROUND])
    expect(inksLaid(0).map(ink => ink.tint)).toEqual([BACKGROUND])
  })

  it('clears it to the background colour, laid atop, as one history entry', async () => {
    const { engine, patches } = await mounted(alphaLocked(), 'move')
    engine.setBackground(BACKGROUND)
    canvasGpu().fills = []

    expect(engine.fillLayer(null, null)).toBeNull()

    expect(canvasGpu().fills[0]).toEqual({ color: BACKGROUND })
    expect(sheetLast(0)?.blendMode).toBe(KEEPING_ALPHA)
    expect(patches).toHaveLength(1)
  })
})
