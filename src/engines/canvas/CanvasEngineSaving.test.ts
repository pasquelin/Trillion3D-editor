// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
  type DrawnShape,
} from './canvasState'
import { adjustmentLayer } from './canvas-fixtures'
import { DEFAULT_VIEW } from './viewport'
import { canvasGpu, mounted, press, release, stacked } from './canvasEngineTest-fixtures'

/**
 * What a save, an export and a flatten take of the engine: the document as a file holds it, never
 * what the tab lays over it, and no encoding paid twice for the same pixels.
 */

/** One pixel layer, masked, under a caption: the mask is the second texture built (id 1). */
const masked = (text = 'Bonjour'): CanvasState =>
  stacked([
    { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    textLayer('t', text, { x: 10, y: 20 }),
  ])

/** What `draw` saw of `node`'s visibility each time the renderer drew or read. */
function seenWhileDrawn(node: () => { visible: boolean } | null | undefined): boolean[] {
  const seen: boolean[] = []
  canvasGpu().drawing = () => seen.push(node()?.visible ?? false)
  return seen
}

describe('the document a save takes', () => {
  // Saved, the grey mask was the picture: the PNG, the export and a flatten all held it.
  it('leaves the view of a mask alone out of the flatten, and puts it back after', async () => {
    const { engine } = await mounted(masked())
    engine.setView({ ...DEFAULT_VIEW, maskAlone: true })
    const alone = canvasGpu().sprites.at(-1)?.parent
    const seen = seenWhileDrawn(() => alone)

    await engine.flatten()
    engine.flattenedPixels()
    engine.flattenInto('flat')

    expect(seen).toEqual([false, false, false])
    expect(alone?.visible).toBe(true)
  })

  // Its field shows the caption on screen; ⌘S while typing used to leave it out of the PNG.
  it('draws the caption being typed into the flatten, then hands it back to its field', async () => {
    const { engine } = await mounted(masked())
    engine.setEditingText('t')
    engine.apply(masked('Bonjour !'))
    const caption = canvasGpu().sprites[2]
    canvasGpu().painted = []
    const seen = seenWhileDrawn(() => caption)

    await engine.flatten()

    expect(seen.at(-1)).toBe(true)
    // Drawn once, at its words now, into its own texture.
    expect(canvasGpu().painted).toHaveLength(1)
    expect(caption?.visible).toBe(false)
  })
})

describe('the flatten a save writes', () => {
  it('is encoded again only when what it draws changed', async () => {
    const { engine, host } = await mounted(stacked([pixelLayer('layer-1', 'Background')]))
    const extractions = () => canvasGpu().extracted.length
    const state = stacked([pixelLayer('layer-1', 'Background')])

    const first = await engine.flatten()
    await engine.flatten()
    expect(extractions()).toBe(1)

    // A guide, a name, a lock: nothing drawn changes.
    engine.apply({ ...state, guides: [{ id: 'g', axis: 'x', position: 12 }] })
    const [layer] = state.layers
    if (!layer) throw new Error('one layer')
    const renamed = { ...layer, name: 'Renamed', locked: { ...layer.locked, pixels: true } }
    engine.apply({ ...state, layers: [renamed] })
    await expect(engine.flatten()).resolves.toBe(first)
    expect(extractions()).toBe(1)

    // An export: a PNG at any quality is the same bytes, and a lossy one leaves them kept.
    await expect(engine.flatten({ type: 'image/png', quality: 0.9 })).resolves.toBe(first)
    await engine.flatten({ type: 'image/webp', quality: 0.5 })
    await expect(engine.flatten()).resolves.toBe(first)
    expect(extractions()).toBe(2)

    // A layer hidden, a stroke: each is a picture of its own.
    engine.apply({ ...state, layers: [{ ...renamed, visible: false }] })
    await engine.flatten()
    expect(extractions()).toBe(3)
    engine.apply(state)
    await engine.flatten()
    press(host, 30, 30)
    release(30, 30)
    await engine.flatten()
    expect(extractions()).toBe(5)
  })
})

describe('the layers a save writes', () => {
  // Drawn again from their state, and dropped on reading: encoding them was a cost for nothing.
  it('leaves a caption’s and a shape’s pixels out, but never their masks', async () => {
    const drawn: DrawnShape = {
      shape: 'rectangle',
      from: { x: 0, y: 0 },
      to: { x: 40, y: 20 },
      sides: 5,
      fill: 0xff0000,
      stroke: null,
    }
    const { engine } = await mounted(
      stacked([
        pixelLayer('layer-1', 'Background'),
        { ...textLayer('t', 'Hi', { x: 0, y: 0 }), mask: { enabled: true, linked: true } },
        shapeLayer('s', 'Box', { x: 0, y: 0 }, drawn),
      ]),
    )

    const taken = await engine.pixelSnapshots()

    expect(taken.map(({ layerId, mask }) => `${layerId}${mask ? ':mask' : ''}`)).toEqual([
      'layer-1',
      't:mask',
    ])
  })

  // Krita and GIMP read every `data/*.png` as a PNG: a photo's JPEG bytes there broke the file.
  it('encodes a layer read from a JPEG as a PNG, never handing its bytes back', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])
    const { engine } = await mounted({ ...DEFAULT_CANVAS, width: 200, height: 100 })
    await engine.restoreSnapshot({ layerId: 'layer-1', mask: false, data: jpeg })
    canvasGpu().extracted = []

    const [layer] = await engine.pixelSnapshots()

    expect(layer?.data).not.toEqual(jpeg)
    expect(canvasGpu().extracted).toHaveLength(1)
  })
})

describe('an adjustment layer let go', () => {
  // A container's `destroy` leaves its filters: a tone table's texture outlived the layer.
  it('takes its filter and its tone table with it', async () => {
    const graded = stacked([
      pixelLayer('layer-1', 'Background'),
      adjustmentLayer('grade', 'Levels', 'levels'),
    ])
    const { engine } = await mounted(graded)
    const textures = canvasGpu().texturesDestroyed

    engine.apply(stacked([pixelLayer('layer-1', 'Background')]))

    expect(canvasGpu().filtersDestroyed).toBe(1)
    expect(canvasGpu().texturesDestroyed).toBe(textures + 1)
  })
})
