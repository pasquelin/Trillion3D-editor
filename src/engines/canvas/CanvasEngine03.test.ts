// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, onTestFinished } from 'vitest'
import { DEFAULT_CANVAS, pixelLayer, type CanvasState } from './canvasState'
import { DEFAULT_WAND } from './wand'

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
  dabsPiled,
  drag,
  flushMicrotasks,
  mounted,
  press,
  release,
  SAVED,
  stacked,
} from './canvasEngineTest-fixtures'

describe('following the document to another size', () => {
  const masked: CanvasState = {
    ...DEFAULT_CANVAS,
    layers: [{ ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } }],
    activeLayerId: 'layer-1',
  }

  const resizedTo = (state: CanvasState, width: number, height: number): CanvasState => ({
    ...state,
    width,
    height,
    // A fresh array, since `apply` skips a state whose stack it already holds.
    layers: [...state.layers],
  })

  it('rebuilds the layer and its mask, and frees what they replace', async () => {
    const { engine } = await mounted(masked)
    const builtBefore = canvasGpu().texturesCreated
    const freedBefore = canvasGpu().texturesDestroyed

    engine.apply(resizedTo(masked, 512, 512))

    // Two surfaces, so two textures out and two in. A mask left behind is a layer hidden by a
    // stencil one document old.
    expect(canvasGpu().texturesCreated - builtBefore).toBe(2)
    expect(canvasGpu().texturesDestroyed - freedBefore).toBe(2)
  })

  it('carries the old picture into each new surface', async () => {
    const { engine } = await mounted(masked)
    const first = canvasGpu().texturesCreated
    canvasGpu().painted = []

    engine.apply(resizedTo(masked, 512, 512))

    // Rebuilt and left empty would lose the stack outright; the copy is what makes it a resize.
    expect(canvasGpu().painted).toContain(first)
    expect(canvasGpu().painted).toContain(first + 1)
  })

  it('leaves the surfaces alone when the frame keeps its size', async () => {
    const { engine } = await mounted(masked)
    const freedBefore = canvasGpu().texturesDestroyed

    engine.apply({ ...masked, layers: [...masked.layers] })

    expect(canvasGpu().texturesDestroyed).toBe(freedBefore)
  })

  it('throws the undo tiles away, and says which ones', async () => {
    // A capture names its tile in the surface's own coordinates. Once the surface is another
    // shape those coordinates point elsewhere, so replaying one would paint sideways.
    const { engine, host, patches, dropped } = await mounted(masked)
    press(host, 200, 200)
    drag(host, 240, 240)
    release()
    const recorded = patches[0]
    expect(recorded).toBeDefined()

    engine.apply(resizedTo(masked, 512, 512))

    expect(dropped).toEqual([recorded])
  })
})

/**
 * The stencil holder is rebuilt per pass and the old one freed — never with its children, which
 * are the pass's owner's: a stroke's stamps, a fill's sheet. Freed with them, a stroke under way
 * would go on stamping nodes that no longer exist.
 */
describe('the stencil holder and what it borrows', () => {
  /** Whether a dab at 200, 200 piles into a stroke's coverage: what a brush left dead would not. */
  function piles(host: HTMLElement): boolean {
    canvasGpu().passes = []
    press(host, 200, 200)
    release(200, 200)
    return dabsPiled().length > 0
  }

  it('leaves the brush painting when a selection is dropped between two strokes', async () => {
    const { engine, host } = await mounted()

    // Inside a marquee the stroke's stamps are reparented into a holder, which the stencil masks.
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 100, height: 100 } })
    press(host, 50, 50)
    release(50, 50)
    // Deselecting frees that holder.
    engine.setSelection(null)

    expect(piles(host)).toBe(true)
  })

  // Deselected mid-stroke, the holder is freed while it still holds the stroke's stamps.
  it('keeps a stroke’s stamps when the selection goes under it', async () => {
    const { engine, host } = await mounted()
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 300, height: 300 } })
    press(host, 50, 50)

    engine.setSelection(null)
    drag(host, 90, 50)
    const stamps = canvasGpu()
      .passes.flatMap(pass => pass.drawn.flatMap(node => [node, ...node.inner]))
      .filter(node => node.inner.some(sprite => sprite.blendMode === 'max'))
      .at(-1)?.node
    const alive = stamps?.destroyed === false
    release(90, 50)

    // Before the release, which lets them go with the stroke.
    expect(alive).toBe(true)
  })
})

describe('painting into a mask', () => {
  const masked: CanvasState = {
    ...DEFAULT_CANVAS,
    layers: [{ ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } }],
    activeLayerId: 'layer-1',
  }

  /** The layer's texture is built first, its mask second. */
  const LAYER = 0
  const MASK = 1

  it('writes to the layer while the brush is aimed at its pixels', async () => {
    const { host } = await mounted(masked)
    canvasGpu().painted = []

    press(host, 200, 200)
    drag(host, 240, 240)
    release()

    expect(canvasGpu().painted).toContain(LAYER)
    expect(canvasGpu().painted).not.toContain(MASK)
  })

  it('writes to the mask once the brush is aimed at it', async () => {
    const { engine, host } = await mounted(masked)
    engine.setPaintTarget('mask')
    canvasGpu().painted = []

    press(host, 200, 200)
    drag(host, 240, 240)
    release()

    expect(canvasGpu().painted).toContain(MASK)
    expect(canvasGpu().painted).not.toContain(LAYER)
  })

  // The bucket is `fillLayer`, aimed where the brush is: at the mask, it fills the mask.
  it('pours the bucket into the mask once the brush is aimed at it', async () => {
    const { engine, host, patches } = await mounted(masked)
    engine.setPaintTarget('mask')
    engine.setTool('fill')
    canvasGpu().painted = []

    press(host, 200, 200)
    release()

    expect(canvasGpu().painted).toContain(MASK)
    expect(canvasGpu().painted).not.toContain(LAYER)
    expect(patches).toHaveLength(1)
  })

  it('files the undo patch against the mask, so the stroke can be taken back', async () => {
    const { engine, host, patches } = await mounted(masked)
    engine.setPaintTarget('mask')

    press(host, 200, 200)
    drag(host, 240, 240)
    release()

    const patchId = patches[0]
    expect(patchId).toBeDefined()
    canvasGpu().painted = []
    expect(engine.restorePixels(patchId ?? '', 'before')).toBe(true)
    expect(canvasGpu().painted).toContain(MASK)
  })

  // A layer with no mask has nothing to paint into: the stroke lands nowhere rather than on it.
  it('paints nothing when the layer aimed at carries no mask', async () => {
    const { engine, host, patches } = await mounted()
    engine.setPaintTarget('mask')
    canvasGpu().painted = []

    press(host, 200, 200)
    drag(host, 240, 240)
    release()

    expect(canvasGpu().painted).toEqual([])
    expect(patches).toEqual([])
  })
})

describe('loading a picture into a layer', () => {
  it('lays it inside the document without deforming it', async () => {
    const { engine } = await mounted()

    engine.apply(stacked([{ ...pixelLayer('a', 'A'), source: 'take-1' }]))
    await flushMicrotasks()

    // 200×100 in a 1024² document: it already fits, so it keeps its size and is centred.
    const laid = canvasGpu().sprites.at(-1)
    expect(laid?.size).toEqual({ width: 200, height: 100 })
    expect(laid?.position).toMatchObject({ x: 412, y: 462 })
  })

  /**
   * The seam a whole layer of tests used to straddle: the engine hears about a layer one React
   * commit after the store took it, so a picture drawn at the moment of the drop landed nowhere
   * at all. It is drawn when the surface is built, which is the first moment there is one.
   */
  it('draws what a layer carries as soon as it builds its surface', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted()

    engine.apply(stacked([pixelLayer('layer-1', 'Background'), laid]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual(['asset-7'])
    expect(canvasGpu().sprites.at(-1)).toMatchObject({ size: { width: 200, height: 100 } })
  })

  // Decoded by the page (`decode`), reduced past the largest side: never loaded whole by URL.
  it('draws a picture decoded reduced from its bitmap, then lets the bitmap go', async () => {
    let closed = 0
    const bitmap = { width: 2048, height: 512, close: () => void (closed += 1) }
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    // `as`: the engine reads a bitmap's size and closes it, all this one has.
    const decode = async () => bitmap as unknown as ImageBitmap
    const { engine } = await mounted(DEFAULT_CANVAS, 'brush', undefined, { decode })

    engine.apply(stacked([pixelLayer('layer-1', 'Background'), laid]))
    await flushMicrotasks()

    // 2048 × 512 shrunk into the 1024² document, its proportions kept, and centred.
    expect(canvasGpu().sprites.at(-1)).toMatchObject({
      size: { width: 1024, height: 256 },
      position: { x: 0, y: 384 },
    })
    expect(closed).toBe(1)
  })

  // Once, when it is born: redrawing on every state would repaint over what has been painted.
  it('draws it once, not on every state that mentions the layer', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted(stacked([laid]))
    await flushMicrotasks()
    canvasGpu().decoded = []

    engine.apply(stacked([{ ...laid, opacity: 0.5 }]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([])
  })

  // Its saved pixels on their way into its surface, which is blank until they land: read whole,
  // the picture read that layer blank — as it would one still waiting for its surface.
  it('refuses a read of the whole picture while saved pixels decode, and reads it once landed', async () => {
    const { engine } = await mounted()
    const seen = () => engine.wandRegion(null, { x: 1, y: 1 }, { ...DEFAULT_WAND, sampleAll: true })
    const pouring = engine.restoreSnapshot({ layerId: 'layer-1', mask: false, data: SAVED })

    expect(seen()).toBe('readBusy')
    await pouring
    expect(seen()).not.toBe('readBusy')
  })

  // The race, and the loop behind it, are written out at `LayerSurface.fromDocument`.
  it('leaves the asset alone for a layer whose pixels the document restored', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted()
    await engine.restoreSnapshot({ layerId: 'a', mask: false, data: SAVED })

    engine.apply(stacked([pixelLayer('layer-1', 'Background'), laid]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([])
  })

  /** A decode the case resolves by hand, each in turn, and what each bitmap became. */
  function decodedByHand() {
    const waiting: (() => void)[] = []
    const closed: number[] = []
    const decode = (source: string) =>
      new Promise<ImageBitmap>(resolve => {
        const made = canvasGpu().decoded.push(source) - 1
        // `as`: the engine reads a bitmap's size and closes it, all this one has.
        const bitmap = { width: 200, height: 100, close: () => void closed.push(made) }
        waiting.push(() => resolve(bitmap as unknown as ImageBitmap))
      })
    return { decode, land: () => waiting.shift()?.(), closed }
  }

  // Its saved pixels in first, the picture decoded after them lay over the saved layer.
  it('never draws a layer’s picture over the saved pixels that claimed it during the decode', async () => {
    const { decode, land } = decodedByHand()
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted(stacked([laid]), 'brush', undefined, { decode })
    await engine.restoreSnapshot({ layerId: 'a', mask: false, data: SAVED })
    canvasGpu().painted = []

    land()
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual(['asset-7'])
    expect(canvasGpu().painted).toEqual([])
  })

  // Undone while its picture was decoding, the layer came back claimed, and stayed empty.
  it('draws the picture of a layer brought back before it ever landed', async () => {
    const { decode, land, closed } = decodedByHand()
    const background = pixelLayer('layer-1', 'Background')
    const laid = { ...pixelLayer('a', 'A'), source: 'anim.gif' }
    const { engine } = await mounted(stacked([background]), 'brush', undefined, { decode })
    engine.apply(stacked([background, laid]))
    engine.apply(stacked([background]))
    land()
    await flushMicrotasks()

    engine.apply(stacked([background, laid]))
    canvasGpu().painted = []
    land()
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual(['anim.gif', 'anim.gif'])
    expect(closed).toEqual([0, 1])
    expect(canvasGpu().painted).toHaveLength(1)
  })

  /**
   * A part inside `<id>.img/` can be truncated or corrupt. Before the claim existed the layer was
   * drawn from its asset regardless, so a bad part cost nothing visible; claimed and then failed,
   * it would leave the layer empty and silent — and the next ⌘S would write that emptiness over
   * the asset.
   */
  it('falls back to the asset when the document’s own pixels will not decode', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted()
    await engine.restoreSnapshot({ layerId: 'a', mask: false, data: SAVED })
    canvasGpu().refuseLoad = true
    onTestFinished(() => {
      canvasGpu().refuseLoad = false
    })

    engine.apply(stacked([laid]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual(['asset-7'])
  })

  // Same fallback on the other path: a surface that already exists takes its pixels directly,
  // and the caller is told, because there it has somewhere to report to.
  it('gives the claim back when pixels handed to a live surface will not decode', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted(stacked([laid]))
    await flushMicrotasks()
    canvasGpu().decoded = []
    canvasGpu().refuseLoad = true
    onTestFinished(() => {
      canvasGpu().refuseLoad = false
    })

    await expect(
      engine.restoreSnapshot({ layerId: 'a', mask: false, data: SAVED }),
    ).rejects.toThrow()
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual(['asset-7'])
  })

  /**
   * The surface is held for exactly this, so the saved pixels come back with the layer — the
   * asset is what it was BORN from, not what an undo owes the user. Redrawn from the asset, a
   * merge undone would give back the picture and lose every stroke laid on it since.
   */
  it('keeps the pixels it had once the layer has left the stack and returned', async () => {
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted()
    await engine.restoreSnapshot({ layerId: 'a', mask: false, data: SAVED })
    engine.apply(stacked([laid]))
    await flushMicrotasks()

    engine.apply(stacked([pixelLayer('layer-1', 'Background')]))
    engine.apply(stacked([laid]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([])
  })

  // Drawing into a texture the GPU has already freed is an error, not a no-op.
  it('drops the picture when the document closed while it was in flight', async () => {
    const { decode, land, closed } = decodedByHand()
    const { engine } = await mounted(DEFAULT_CANVAS, 'brush', undefined, { decode })
    engine.apply(stacked([{ ...pixelLayer('a', 'A'), source: 'take-1' }]))
    engine.dispose()
    canvasGpu().painted = []

    land()
    await flushMicrotasks()

    expect(canvasGpu().painted).toEqual([])
    expect(closed).toEqual([0])
  })
})
