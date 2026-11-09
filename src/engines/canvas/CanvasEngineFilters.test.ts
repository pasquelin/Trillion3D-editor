// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { layerFixture } from './canvas-fixtures'
import { DEFAULT_CANVAS, pixelLayer, UNLOCKED, type CanvasState } from './canvasState'
import {
  blendsWritten,
  canvasGpu,
  drawsTexture,
  mounted,
  padlocked,
  readsAndWrites,
  stacked,
  texturesFromHere,
  type Placed,
} from './canvasEngineTest-fixtures'
import type { PictureFilter } from './pictureFilter'
import { FRAGMENT_PRELUDE } from './shaderPrelude'
import { KEEPING_ALPHA, REPLACING } from './strokeBlends'

/**
 * The Filter menu's half in the engine, against the Pixi double: what a filter writes and where,
 * the one history entry, the preview a dialog shows and takes off, and where it is refused —
 * never what lands on a real GPU.
 */

const BLUR: PictureFilter = { filter: 'gaussianBlur', radius: 2 }

const NORMALS: PictureFilter = {
  filter: 'normalMap',
  strength: 5,
  blur: 0,
  invert: false,
  wrap: false,
}

/** The surface of the one layer of `DEFAULT_CANVAS`, the first texture built. */
const surface = () => {
  const [first] = canvasGpu().textures
  if (!first) throw new Error('no surface')
  return first
}

/** The layer's sprite: the one that draws its surface, or what stands in for it. */
const layerSprite = (): Placed => {
  const sprite = canvasGpu().sprites.find(one => drawsTexture(one, 0))
  if (!sprite) throw new Error('no layer sprite')
  return sprite
}

/** What the last pass into the texture built `id`-th laid, under the surface's own space. */
const laidLast = (id: number): Placed[] =>
  canvasGpu()
    .passes.filter(pass => pass.target === id)
    .at(-1)?.children[0]?.children ?? []

/** The renders of a filter's own passes: a quad drawn through one, into a texture of its own. */
const filterPasses = () =>
  canvasGpu().passes.filter(pass => pass.container.filters.length > 0 && pass.target !== 0)

/** The undo tiles the last write kept, by their frame on the surface: each one copied before. */
const tilesKept = () =>
  canvasGpu()
    .passes.filter(pass => {
      const texture = pass.container.texture
      return (
        typeof texture === 'object' &&
        texture !== null &&
        'frame' in texture &&
        'source' in texture &&
        texture.source === surface().source
      )
    })
    .map(pass => JSON.stringify((pass.container.texture as { frame: unknown }).frame))

describe('a filter applied', () => {
  it('runs on the GPU, then lays its result in place of the layer’s pixels, as one entry', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()
    // What the sheet lays at each render, read then: it lets go of it once written.
    const laying: unknown[] = []
    canvasGpu().drawing = () =>
      laying.push(
        ...canvasGpu()
          .sprites.filter(one => one.blendMode === REPLACING)
          .map(one => one.texture),
      )

    expect(engine.filterLayer(null, BLUR)).toBeNull()

    // Across then down, each into a texture of its own; then one write onto the surface.
    expect(filterPasses()).toHaveLength(2)
    expect(readsAndWrites()).toEqual(['write'])
    // The filtered pixels in place of the old ones: replaced, not drawn over.
    expect(blendsWritten()).toEqual([REPLACING])
    const result = filterPasses().at(-1)?.target
    const [laid] = laidLast(0)
    expect(
      laying.some(texture => drawsTexture({ ...(laid as Placed), texture }, result ?? -1)),
    ).toBe(true)
    expect(patches).toHaveLength(1)
  })

  // Pixi only logs a program that does not link, and drawing it writes nothing: laid in place of
  // the layer, that nothing would have emptied it.
  it('writes nothing and says so when a filter’s shaders do not compile here', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    const own = surface()
    canvasGpu().refuseCompile = true
    texturesFromHere()

    expect(engine.filterLayer(null, BLUR)).toBe('filterBroken')
    expect(engine.previewFilter(null, BLUR)).toBe('filterBroken')

    expect(filterPasses()).toEqual([])
    expect(readsAndWrites()).toEqual([])
    expect(sprite.texture).toBe(own)
    expect(patches).toEqual([])
  })

  // Pixi compiles a fragment without `#version 300 es` as GLSL ES 1.00, where `texelFetch`, the
  // unsigned words and integer arithmetic the passes use do not exist.
  it('builds every pass on the canvas’s own prelude, in GLSL ES 3.00', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const sources = new Set<string>()
    const filters: PictureFilter[] = [
      { filter: 'gaussianBlur', radius: 100 },
      { filter: 'motionBlur', angle: 10, distance: 100 },
      { filter: 'unsharpMask', amount: 100, radius: 2, threshold: 2 },
      { filter: 'addNoise', amount: 10, distribution: 'gaussian', monochromatic: false, seed: 1 },
      { filter: 'median', radius: 1 },
      { filter: 'mosaic', cell: 8 },
      { filter: 'emboss', angle: 135, height: 3, amount: 100 },
      { filter: 'findEdges' },
      { filter: 'offset', horizontal: 3, vertical: 3, edges: 'wrap' },
      { filter: 'clouds', seed: 1, foreground: 0, background: 0xffffff },
      { ...NORMALS, blur: 2 },
    ]
    // Read as each pass is drawn: the quad they are drawn over carries one pass at a time. The
    // filters' own, each reading its source by its pixels — never the canvas's other passes.
    canvasGpu().drawing = () => {
      for (const container of canvasGpu().containers)
        for (const pass of container.filters as { options?: { gl?: { fragment: string } } }[]) {
          const fragment = pass.options?.gl?.fragment
          if (fragment?.includes('uniform vec2 uSourceSize;')) sources.add(fragment)
        }
    }
    for (const filter of filters) engine.filterLayer(null, filter)

    // One source per pass of `filterPasses.ts`.
    expect(sources.size).toBe(14)
    for (const source of sources) {
      expect(source.startsWith(FRAGMENT_PRELUDE)).toBe(true)
      expect(source).not.toMatch(/gl_FragColor|texture2D|varying /)
    }
  })

  it('keeps the tiles of the whole layer for the undo, or of the selection’s box alone', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    engine.filterLayer(null, BLUR)
    const whole = new Set(tilesKept()).size
    canvasGpu().passes = []
    engine.setSelection({ kind: 'rect', rect: { x: 10, y: 10, width: 100, height: 100 } })

    engine.filterLayer(null, BLUR)

    expect(whole).toBe(4)
    expect(new Set(tilesKept()).size).toBe(1)
    // Cut by the selection's stencil, as every tool's write.
    expect(canvasGpu().passes.some(pass => pass.children.some(child => child.mask !== null))).toBe(
      true,
    )
  })

  it('writes nothing, and makes no entry, where the selection misses the layer', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    engine.setSelection({ kind: 'rect', rect: { x: 5000, y: 5000, width: 10, height: 10 } })
    texturesFromHere()

    expect(engine.filterLayer(null, BLUR)).toBeNull()

    expect(readsAndWrites()).toEqual([])
    expect(patches).toEqual([])
  })

  it('lets go of the textures it ran in once written', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const made = texturesFromHere()

    engine.filterLayer(null, { filter: 'gaussianBlur', radius: 100 })

    const ran = new Set(filterPasses().map(pass => pass.target))
    expect(ran.size).toBeGreaterThan(1)
    expect(made.filter(texture => ran.has(texture.id)).every(texture => texture.destroyed)).toBe(
      true,
    )
  })

  // Photoshop's « Lock transparent pixels »: the colour changes, the coverage stays — the result's
  // straight colour at full coverage, its last pass, laid atop each pixel's own alpha.
  it('keeps every pixel’s alpha on a layer whose transparency is locked', async () => {
    const locked: CanvasState = stacked([layerFixture({ locked: { ...UNLOCKED, alpha: true } })])
    const { engine } = await mounted(locked, 'move')
    texturesFromHere()
    const sources: string[] = []
    canvasGpu().drawing = () => {
      for (const container of canvasGpu().containers)
        for (const pass of container.filters as { options?: { gl?: { fragment: string } } }[])
          sources.push(pass.options?.gl?.fragment ?? '')
    }

    expect(engine.filterLayer(null, BLUR)).toBeNull()

    expect(filterPasses()).toHaveLength(3)
    expect(sources.at(-1)).toContain('vec4(pixel.rgb / pixel.a, 1.0)')
    expect(readsAndWrites()).toEqual(['write'])
    expect(blendsWritten()).toEqual([KEEPING_ALPHA])
  })

  it('runs on the mask while the tab paints it, a normal map refused there', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Wall'), mask: { enabled: true, linked: true } },
    ])
    const { engine, patches } = await mounted(masked, 'move')
    engine.setPaintTarget('mask')

    expect(engine.filterLayer(null, BLUR)).toBeNull()
    expect(engine.filterLayer(null, NORMALS)).toBe('filterMask')
    expect(engine.filterLayer('layer-1', NORMALS, 'mask')).toBe('filterMask')
    // Named, a layer's pixels: a normal map is made there.
    expect(engine.filterLayer('layer-1', NORMALS)).toBeNull()
    expect(patches).toHaveLength(2)
  })

  it('refuses where painting is refused, writing nothing', async () => {
    const { engine, patches } = await mounted(padlocked(), 'move')
    texturesFromHere()

    expect(engine.filterLayer(null, BLUR)).toBe('paintLocked')

    expect(filterPasses()).toEqual([])
    expect(patches).toEqual([])
  })
})

describe('a filter previewed', () => {
  // Nothing of the old pixels stays without a selection or a lock: the result is shown as it is.
  it('shows the result on the layer’s sprite without writing it, nor making an entry', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    texturesFromHere()

    expect(engine.previewFilter(null, BLUR)).toBeNull()

    expect(readsAndWrites()).toEqual([])
    expect(drawsTexture(sprite, filterPasses().at(-1)?.target ?? -1)).toBe(true)
    expect(patches).toEqual([])
  })

  it('lays the result over a copy of the layer where some of it stays, cut to the selection', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    engine.setSelection({ kind: 'rect', rect: { x: 10, y: 10, width: 100, height: 100 } })
    texturesFromHere()

    engine.previewFilter(null, BLUR)

    // The layer poured into the copy, then the filter laid there as it would be on the layer.
    expect(readsAndWrites()).toEqual([])
    const into = canvasGpu().passes.at(-1)?.target ?? -1
    expect(
      canvasGpu().passes.some(pass => pass.target === into && drawsTexture(pass.container, 0)),
    ).toBe(true)
    expect(drawsTexture(sprite, into)).toBe(true)
    // Under the selection's stencil, then in its own place: the filtered pixels, replacing.
    const [stencil, sheet] = laidLast(into)
    expect(stencil?.mask).toBeNull()
    expect(stencil?.parent?.mask).toBe(stencil)
    expect(sheet?.blendMode).toBe(REPLACING)
    expect(patches).toEqual([])
  })

  it('shows new settings in the same copy, then takes it off', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    const own = surface()
    engine.setSelection({ kind: 'rect', rect: { x: 10, y: 10, width: 100, height: 100 } })
    engine.previewFilter(null, BLUR)
    const shown = sprite.texture

    engine.previewFilter(null, { filter: 'gaussianBlur', radius: 30 })
    expect(sprite.texture).toBe(shown)
    engine.endFilterPreview()

    expect(sprite.texture).toBe(own)
    expect((shown as { destroyed: boolean }).destroyed).toBe(true)
  })

  // A layer clipped to the one filtered is cut by what it shows, as it will be once applied.
  it('cuts the layers clipped to it by the preview, then by the layer again', async () => {
    const clipped = { ...layerFixture({ id: 'over', name: 'Over' }), clipped: true }
    const { engine } = await mounted(
      { ...stacked([pixelLayer('base', 'Base'), clipped]), activeLayerId: 'base' },
      'move',
    )
    const [base] = canvasGpu().sprites
    const proxy = canvasGpu().sprites.at(-1)
    const own = base?.texture

    engine.previewFilter(null, BLUR)
    expect(proxy?.texture).toBe(base?.texture)
    expect(proxy?.texture).not.toBe(own)
    engine.endFilterPreview()

    expect(proxy?.texture).toBe(own)
  })

  it('saves the layer as it is, never the filter shown over it', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    engine.previewFilter(null, BLUR)
    const shown = sprite.texture
    const drawn: unknown[] = []
    canvasGpu().drawing = () => drawn.push(sprite.texture)

    engine.flattenInto('flat')

    expect(drawn).toContain(surface())
    expect(drawn).not.toContain(shown)
    expect(sprite.texture).toBe(shown)
  })

  it('is taken off by the filter applied, which writes the layer itself', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    engine.previewFilter(null, BLUR)

    engine.filterLayer(null, BLUR)

    expect(sprite.texture).toBe(surface())
    expect(patches).toHaveLength(1)
  })

  it('takes itself off where the layer refuses it', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const sprite = layerSprite()
    engine.previewFilter(null, BLUR)

    engine.apply({
      ...DEFAULT_CANVAS,
      layers: DEFAULT_CANVAS.layers.map(layer => ({
        ...layer,
        locked: { ...UNLOCKED, pixels: true },
      })),
    })
    expect(engine.previewFilter(null, BLUR)).toBe('paintLocked')

    expect(sprite.texture).toBe(surface())
  })
})
