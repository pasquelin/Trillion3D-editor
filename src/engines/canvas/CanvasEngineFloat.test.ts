// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import {
  decodeFloatPicture,
  encodeFloatPicture,
  floatHeaderOf,
  type PixelDepth,
} from '@shared/domain/floatPicture'
import { encodeRgbe } from '@shared/domain/rgbe'
import {
  canvasGpu,
  type FilterPass,
  flushMicrotasks,
  mounted,
  nextFrame,
  press,
  stacked,
  texturesFromHere,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'
// After the fixtures, which double Pixi before the passes pull it in.
import {
  layerAdjustment,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
  type Layer,
} from './canvasState'
import type { Subpath } from './canvasLayers'
import { contoursOf, cornerAt } from './vectorPath'
import { LINEARIZING } from './inkFilter'
import { gradingFor } from './layerFilters'
import { createRetouch } from './retouchFilter'

/**
 * A float picture (`CanvasState.depth`, a `.hdr` or `.exr` sky) against the Pixi double: the
 * format its surfaces and every copy of them take, the pool its passes draw through, the view it is
 * shown through, the ink it is painted with, what it reads back and how it is saved — never what
 * lands on a real GPU, which the bench measures.
 */

const gpu = canvasGpu()

/** One pixel layer of a 8 × 4 picture of `depth`, armed. */
const floating = (depth: PixelDepth = 'float'): CanvasState => ({
  ...stacked([pixelLayer('sky', 'Sky')]),
  width: 8,
  height: 4,
  depth,
})

/** A built texture's format, as the engine asked for it. */
const formatsOf = (textures: ReturnType<typeof texturesFromHere>) =>
  new Set(textures.map(texture => texture.source.format))

/** What a pass hung on a node is, as the double's `Filter.from` builds it. */
type Pass = FilterPass

/** The passes hung on what the engine drew into its textures since render `from`. */
const passesSince = (from: number): Pass[] =>
  gpu.passes
    .slice(from)
    .flatMap(pass => pass.drawn)
    .flatMap(node => [node, ...node.inner])
    .flatMap(node => node.filters)
    // `as`: the double's filters are the plain objects `Filter.from` built.
    .map(filter => filter as Pass)

/** The light each ink pass laid since render `from` (`inkPass`). */
const inksSince = (from: number): Record<string, unknown>[] =>
  passesSince(from).flatMap(pass => {
    const ink = pass.resources.inkUniforms?.uniforms
    return ink ? [ink] : []
  })

/**
 * The light laid by the ink passes hung on what each render since `from` was handed, it included,
 * as it was laid then: the engine keeps a caption's pass and aims it again.
 */
const inksHungSince = (from: number): Record<string, unknown>[] =>
  gpu.passes
    .slice(from)
    .flatMap(pass => pass.hung)
    .flatMap(groups => (groups.inkUniforms ? [groups.inkUniforms] : []))

/** Whether a picture laid since sprite `from` was laid as linear light (`linearPass`). */
const linearizedSince = (from: number): boolean =>
  gpu.sprites
    .slice(from)
    .flatMap(sprite => sprite.filters ?? [])
    // `as`: as above.
    .some(filter => (filter as Pass).options?.gl?.fragment === LINEARIZING)

/** A square path's one closed subpath. */
const square = (side: number): Subpath => ({
  anchors: [
    cornerAt({ x: 0, y: 0 }),
    cornerAt({ x: side, y: 0 }),
    cornerAt({ x: side, y: side }),
    cornerAt({ x: 0, y: side }),
  ],
  closed: true,
})

/** The pass the screen is shown through, hung on the clip around the world. */
function viewPass(): Pass | undefined {
  for (const node of gpu.containers)
    for (const filter of node.filters) {
      // `as`: the double's filters are the plain objects `Filter.from` built.
      const pass = filter as Pass
      if (pass.resources.viewUniforms) return pass
    }
  return undefined
}

describe('a float picture', () => {
  it('holds its pixels in its floats: full for a .hdr, half for a half .exr', async () => {
    const depths: [PixelDepth, string][] = [
      ['float', 'rgba32float'],
      ['half', 'rgba16float'],
    ]
    for (const [depth, format] of depths) {
      const textures = texturesFromHere()
      await mounted(floating(depth))
      const surface = textures.find(texture => texture.width === 8 && texture.height === 4)
      expect(surface?.source.format).toBe(format)
      expect(gpu.floatPools).toContain(format)
    }
  })

  it('leaves a picture of bytes in bytes, its passes in the window’s pool', async () => {
    const textures = texturesFromHere()
    await mounted({ ...floating(), depth: undefined })

    expect(formatsOf(textures)).toEqual(new Set(['bgra8unorm']))
    expect(gpu.floatPools).toEqual([])
    expect(viewPass()).toBeUndefined()
  })

  it('is shown through its exposure and tone map, which the screen alone hears', async () => {
    const { engine } = await mounted(floating())
    engine.setView(VIEW_1_1)
    const view = viewPass()
    expect(view?.resources.viewUniforms?.uniforms).toMatchObject({ uScale: 1, uToneMap: 0 })
    const painted = gpu.painted.length
    const frames = () => gpu.screen.filter(reached => reached === 'frame').length
    const before = frames()

    engine.setView({ ...VIEW_1_1, exposure: -3, toneMap: 'aces' })

    expect(view?.resources.viewUniforms?.uniforms).toMatchObject({ uScale: 1 / 8, uToneMap: 2 })
    // One frame of the screen, and no texture written: the stored light does not move.
    expect(frames()).toBe(before + 1)
    expect(gpu.painted.length).toBe(painted)
    // Moved and exposed at once: drawn once all the same.
    const moved = { ...VIEW_1_1.viewport, x: VIEW_1_1.viewport.x + 10 }
    engine.setView({ ...VIEW_1_1, viewport: moved, exposure: 2, toneMap: 'aces' })
    expect(frames()).toBe(before + 2)
  })

  it('shows a mask alone as the greys it holds, out of the view of light', async () => {
    const masked = { ...pixelLayer('sky', 'Sky'), mask: { enabled: true, linked: true } }
    const { engine } = await mounted({ ...floating(), layers: [masked] })
    await nextFrame()

    engine.setView({ ...VIEW_1_1, maskAlone: true })
    expect(viewPass()).toBeUndefined()
    engine.setView({ ...VIEW_1_1, maskAlone: false })
    expect(viewPass()).toBeDefined()
  })

  it('keeps its undo tiles in its floats, weighed as floats', async () => {
    const { engine, patches } = await mounted(floating())
    const textures = texturesFromHere()

    engine.strokeAlong([{ x: 2, y: 2 }], 'brush', {
      size: 2,
      hardness: 1,
      opacity: 1,
      color: 0xffffff,
    })

    expect(patches).toHaveLength(1)
    const tiles = textures.filter(texture => texture.width === 8 && texture.height === 4)
    expect(tiles.length).toBeGreaterThan(0)
    expect(formatsOf(tiles)).toEqual(new Set(['rgba32float']))
  })

  // Pixi carries a tint in a byte a channel: a dark swatch's linear light lost there banded.
  it('is painted in linear light, in floats: a swatch laid shows as the swatch at an exposure of 0', async () => {
    const { engine } = await mounted(floating())
    const from = gpu.passes.length

    engine.strokeAlong([{ x: 2, y: 2 }], 'brush', {
      size: 2,
      hardness: 1,
      opacity: 1,
      color: 0x0a0a0a,
    })

    const drawn = gpu.passes
      .slice(from)
      .flatMap(pass => pass.drawn)
      .flatMap(node => [node, ...node.inner])
    // The coverage drawn white, its light laid by the ink pass hung on it.
    expect(drawn.map(node => node.tint)).not.toContain(0x0a0a0a)
    // sRGB 10 is linear 0.003035 — not a byte's 1/255.
    expect(inksSince(from)[0]?.uFrom).toEqual([
      0.003035269835488375, 0.003035269835488375, 0.003035269835488375,
    ])
  })

  it('lays a gradient’s ends in floats, its ramp from white to black between them', async () => {
    const { engine } = await mounted(floating())
    const from = gpu.passes.length

    engine.gradientLayer(
      null,
      { from: { x: 0, y: 0 }, to: { x: 8, y: 0 } },
      {
        from: 0x0a0a0a,
        to: 0x000000,
        opacity: 1,
      },
    )

    expect(inksSince(from)[0]).toMatchObject({
      uFrom: [0.003035269835488375, 0.003035269835488375, 0.003035269835488375],
      uTo: [0, 0, 0],
    })
  })

  // Its white coverage alone would write white 1.0 for a red path.
  it('fills a path in its light, in floats, as a fill of the layer', async () => {
    const { engine } = await mounted(floating())
    const from = gpu.passes.length

    expect(engine.fillPath(null, contoursOf([square(4)]), 0xff0000)).toBeNull()

    expect(inksSince(from).map(ink => ink.uFrom)).toEqual([[1, 0, 0]])
  })

  // Drawn in a byte a channel, as Pixi carries a fill, a dark caption banded and none went past 1.
  it('draws a caption in its light, in floats, shining past white by its intensity', async () => {
    const at = { x: 0, y: 0 }
    const dark: Layer = { ...textLayer('dark', 'Sun', at), color: 0x0a0a0a }
    const bright: Layer = { ...textLayer('bright', 'Sun', at), color: 0xffffff, intensity: 2 }
    const { engine } = await mounted({
      ...floating(),
      layers: [pixelLayer('sky', 'Sky'), dark, bright],
    })

    // In floats, as the kept pass holds it (`keptInk`).
    const dim = Math.fround(0.003035269835488375)
    // Each drawn again once its face is registered, in the same light.
    expect(inksHungSince(0).map(ink => ink.uFrom)).toEqual([
      [dim, dim, dim],
      [4, 4, 4],
      [dim, dim, dim],
      [4, 4, 4],
    ])

    // Its intensity alone changed, it is drawn again.
    const from = gpu.passes.length
    engine.apply({ ...floating(), layers: [pixelLayer('sky', 'Sky'), { ...bright, intensity: 3 }] })
    expect(inksHungSince(from).map(ink => ink.uFrom)).toContainEqual([8, 8, 8])
  })

  it('fills and strokes a shape each in its own light, in floats, past white by its intensity', async () => {
    const shape = shapeLayer(
      'sun',
      'Sun',
      { x: 0, y: 0 },
      {
        shape: 'rectangle',
        from: { x: 0, y: 0 },
        to: { x: 4, y: 4 },
        sides: 5,
        fill: 0xff0000,
        stroke: { color: 0x0000ff, width: 1 },
      },
    )
    const lit = (intensity: number): CanvasState => ({
      ...floating(),
      layers: [pixelLayer('sky', 'Sky'), { ...shape, intensity }],
    })
    const { engine } = await mounted(lit(1))
    expect(inksHungSince(0).map(ink => ink.uFrom)).toEqual([
      [2, 0, 0],
      [0, 0, 2],
    ])

    // Its intensity alone changed, it is drawn again.
    const from = gpu.passes.length
    engine.apply(lit(2))
    expect(inksHungSince(from).map(ink => ink.uFrom)).toEqual([
      [4, 0, 0],
      [0, 0, 4],
    ])
    // Its two passes kept and aimed again, none built for each drawing.
    const hung = gpu.passes.flatMap(pass => [pass.container, ...pass.children])
    expect(new Set(hung.flatMap(node => node.filters)).size).toBe(2)
  })

  it('draws a caption on a picture of bytes in its colour, no light past white', async () => {
    const caption: Layer = { ...textLayer('words', 'Sun', { x: 0, y: 0 }), intensity: 2 }
    await mounted({ ...floating(), depth: undefined, layers: [pixelLayer('sky', 'Sky'), caption] })

    expect(inksHungSince(0)).toEqual([])
  })

  // Its sRGB bytes poured as they are would show washed out.
  it('lays a picture of bytes placed on it as the light it shows', async () => {
    const { engine } = await mounted(floating())
    const from = gpu.sprites.length
    const placed = (id: string, source: string) => ({ ...pixelLayer(id, id), source })

    engine.apply({
      ...floating(),
      layers: [
        pixelLayer('sky', 'Sky'),
        placed('wall', 'Textures/Wall.png'),
        placed('roof', 'Textures/Roof.png'),
      ],
    })
    await flushMicrotasks()

    expect(linearizedSince(from)).toBe(true)
    // One pass the engine holds, as its straightening is: none built per picture.
    const [first, second] = gpu.sprites.slice(from).flatMap(sprite => sprite.filters ?? [])
    expect(second).toBe(first)
  })

  it('lays its own file’s light as it is, and a picture of bytes in bytes', async () => {
    const hdr = await mounted(floating())
    const from = gpu.sprites.length
    const light = encodeRgbe(new Float32Array(8 * 4 * 4).fill(2), 8, 4)
    await hdr.engine.restoreSnapshot({ layerId: 'sky', mask: false, data: light })
    expect(linearizedSince(from)).toBe(false)

    const since = gpu.sprites.length
    await mounted(stacked([{ ...pixelLayer('wall', 'Wall'), source: 'Textures/Wall.png' }]))
    await flushMicrotasks()
    expect(gpu.decoded).toEqual(['Textures/Wall.png'])
    expect(linearizedSince(since)).toBe(false)
  })

  it('is held in halves on a page whose full floats neither blend nor filter, and painted', async () => {
    gpu.floats = ['rgba16float']
    const textures = texturesFromHere()
    const { engine } = await mounted(floating('float'))

    expect(formatsOf(textures.filter(texture => texture.width === 8))).toEqual(
      new Set(['rgba16float']),
    )
    expect(gpu.floatPools).toEqual(['rgba16float'])
    expect(engine.fillLayer('sky', 0xffffff)).toBeNull()
    await engine.flattenFloat('rgbe')
    expect(gpu.floatReads.map(read => read.format)).toEqual(['rgba16float'])
  })

  it('is shown in bytes on a page that draws no float, never written nor saved, said once', async () => {
    gpu.floats = []
    const textures = texturesFromHere()
    const { engine, noFloat } = await mounted(floating())

    const refused = engine.strokeAlong([{ x: 2, y: 2 }], 'brush', {
      size: 2,
      hardness: 1,
      opacity: 1,
      color: 0xffffff,
    })

    expect(formatsOf(textures)).toEqual(new Set(['bgra8unorm']))
    // Held in sRGB bytes: no light for an exposure to show.
    expect(viewPass()).toBeUndefined()
    expect(refused).toBe('paintNoFloat')
    expect(engine.fillLayer('sky', 0xffffff)).toBe('paintNoFloat')
    await expect(engine.flattenFloat('rgbe')).rejects.toThrow(/cannot draw float pictures/)
    expect(engine.lightPicture()).toBeNull()
    expect(gpu.floatReads).toEqual([])
    expect(noFloat).toEqual({ count: 1, reasons: ['page'] })
  })

  it('pours its file into those bytes in sRGB, cut at 1, as the eyedropper then reads them', async () => {
    gpu.floats = []
    const { engine } = await mounted(floating())
    const pixels = new Float32Array(8 * 4 * 4).fill(1)
    // Light past 1 cut to white; a linear 0.216, read back 0.2196 under Radiance's shared exponent,
    // the sRGB middle grey or near.
    pixels.set([3, 0.21586, 0, 1])

    await engine.restoreSnapshot({ layerId: 'sky', mask: false, data: encodeRgbe(pixels, 8, 4) })

    expect(gpu.floatUploads).toEqual([])
    const [poured] = gpu.byteUploads
    expect(poured && [...poured.pixels.subarray(0, 4)]).toEqual([255, 129, 0, 255])
  })

  it('is held in bytes too, and says why, once Pixi’s pool is no longer the one it reaches into', async () => {
    gpu.pixiPool = false
    const textures = texturesFromHere()
    const { engine, noFloat } = await mounted(floating())

    expect(formatsOf(textures)).toEqual(new Set(['bgra8unorm']))
    expect(gpu.floatPools).toEqual([])
    expect(engine.fillLayer('sky', 0xffffff)).toBe('paintNoFloat')
    expect(noFloat.reasons).toEqual(['library'])
  })

  // Decoded off the page's thread with no guard, it was poured into whatever surface stood there
  // once it came back — a surface built afresh by the mount that followed.
  it('pours nothing once the engine was mounted again during the decode', async () => {
    const { engine } = await mounted(floating())
    const light = encodeRgbe(new Float32Array(8 * 4 * 4).fill(2), 8, 4)
    gpu.floatUploads.length = 0
    const pouring = engine.restoreSnapshot({ layerId: 'sky', mask: false, data: light })
    engine.dispose()
    const second = document.createElement('div')
    document.body.appendChild(second)
    await engine.mount(second)

    await pouring

    expect(gpu.floatUploads).toEqual([])
  })

  it('decodes its file into its surface, its light past 1 kept', async () => {
    const pixels = new Float32Array(8 * 4 * 4).fill(1)
    pixels[0] = 4000
    const { engine } = await mounted(floating())

    await engine.restoreSnapshot({ layerId: 'sky', mask: false, data: encodeRgbe(pixels, 8, 4) })

    const [poured] = gpu.floatUploads
    expect(poured).toMatchObject({ width: 8, height: 4 })
    expect(poured?.pixels[0]).toBeGreaterThan(3900)
  })

  // OpenEXR stores colours multiplied by their alpha, as a surface holds them: never twice.
  it('pours an .exr’s translucent light as its file holds it, premultiplied already', async () => {
    const { engine } = await mounted(floating('half'))
    const clear = new Float32Array(8 * 4 * 4).fill(1)
    clear.set([1, 1, 1, 0.5])
    const file = encodeFloatPicture('exr', { width: 8, height: 4, pixels: clear, depth: 'half' })

    await engine.restoreSnapshot({ layerId: 'sky', mask: false, data: file.bytes })

    const [poured] = gpu.floatUploads
    expect(poured && [...poured.pixels.subarray(0, 4)]).toEqual([0.5, 0.5, 0.5, 0.5])
  })

  it('is saved in its own file from its floats, never through the view, once while nothing changes', async () => {
    gpu.floatPixels = [12.5, 3, 0.25, 1]
    const { engine } = await mounted(floating())
    engine.setView({ ...VIEW_1_1, exposure: 5, toneMap: 'reinhard' })

    const saved = await engine.flattenFloat('rgbe')
    const again = await engine.flattenFloat('rgbe')

    expect(gpu.floatReads).toEqual([
      { frame: { x: 0, y: 0, width: 8, height: 4 }, texture: false, format: 'rgba32float' },
    ])
    expect(again).toBe(saved)
    // Radiance keeps eight bits of mantissa a pixel; OpenEXR keeps the floats as they are.
    const back = saved && decodeFloatPicture(saved.bytes)
    expect(back?.pixels[0]).toBeCloseTo(12.5, 1)
    expect(saved?.transparent).toBe(false)
    const exr = await engine.flattenFloat('exr')
    const exact = exr && decodeFloatPicture(exr.bytes)
    expect(exr && floatHeaderOf(exr.bytes).depth).toBe('float')
    expect(exact && [...exact.pixels.subarray(0, 4)]).toEqual([12.5, 3, 0.25, 1])
    expect(gpu.floatReads).toHaveLength(2)
  })

  // A sky's look at each step: read once while nothing drawn changes, whole.
  it('hands a sky its light whole, the same object while nothing drawn changes', async () => {
    const state = floating()
    const { engine } = await mounted(state)

    const light = engine.lightPicture()
    expect(light).toMatchObject({ width: state.width, height: state.height })
    // A name draws nothing.
    engine.apply({ ...state, layers: state.layers.map(layer => ({ ...layer, name: 'Dusk' })) })
    expect(engine.lightPicture()).toBe(light)
    engine.strokeAlong([{ x: 2, y: 2 }], 'brush', {
      size: 2,
      hardness: 1,
      opacity: 1,
      color: 0xffffff,
    })
    expect(engine.lightPicture()).not.toBe(light)
    expect(gpu.floatReads).toHaveLength(2)
  })

  it('gives the eyedropper its light, and the swatch that light shows as, cut at white', async () => {
    gpu.floatPixels = [6, 0.21586, 0, 1]
    const lights: (readonly number[] | null)[] = []
    const picks: number[] = []
    // Large enough to be pressed past the rulers.
    const wide = { ...floating(), width: 64, height: 64 }
    const { engine, host } = await mounted(wide, 'picker', undefined, {
      onPick: ({ color, light }) => {
        picks.push(color)
        lights.push(light)
      },
    })

    expect(engine.pickAt({ x: 3, y: 1 })).toEqual({
      color: 0xff8000,
      light: [6, Math.fround(0.21586), 0, 1],
    })
    // The layer as it shows — its sprite, a filter's preview on it — as a picture of bytes is read.
    expect(gpu.floatReads).toEqual([
      { frame: { x: 3, y: 1, width: 1, height: 1 }, texture: false, format: 'rgba32float' },
    ])
    press(host, 40, 50)
    expect(picks).toEqual([0xff8000])
    expect(lights).toEqual([[6, Math.fround(0.21586), 0, 1]])
    // One read a pick.
    expect(gpu.floatReads).toHaveLength(2)
  })

  it('gives the eyedropper the grey of its mask, a coverage rather than light', async () => {
    gpu.pixels = [128, 128, 128, 255]
    const masked = { ...pixelLayer('sky', 'Sky'), mask: { enabled: true, linked: true } }
    const { engine } = await mounted({ ...floating(), layers: [masked] })
    await nextFrame()
    engine.setPaintTarget('mask')

    expect(engine.pickAt({ x: 3, y: 1 })).toEqual({ color: 0x808080, light: null })
    expect(gpu.floatReads).toEqual([])
  })

  it('takes the blurs, mosaic and offset, and refuses the filters that read tones under 1', async () => {
    const { engine } = await mounted(floating())

    expect(engine.filterLayer('sky', { filter: 'gaussianBlur', radius: 2 })).toBeNull()
    expect(
      engine.filterLayer('sky', { filter: 'unsharpMask', amount: 100, radius: 2, threshold: 0 }),
    ).toBe('filterFloat')
    expect(engine.filterLayer('sky', { filter: 'findEdges' })).toBe('filterFloat')
  })

  it('takes those filters on its mask, a coverage rather than light', async () => {
    const masked = { ...pixelLayer('sky', 'Sky'), mask: { enabled: true, linked: true } }
    const { engine } = await mounted({ ...floating(), layers: [masked] })
    await nextFrame()

    expect(engine.filterLayer('sky', { filter: 'findEdges' }, 'mask')).toBeNull()
    expect(gpu.textures.some(texture => texture.source.format === 'rgba32float')).toBe(true)
  })

  it('is graded in light: the dials pivot on its middle grey, its sharpen uncut past 1', () => {
    // `as`: the double's filters are the plain objects `Filter.from` built.
    const light = gradingFor('contrast', true) as unknown as Pass
    const bytes = gradingFor('contrast') as unknown as Pass
    expect(light.resources.adjustUniforms?.uniforms.uPivot).toBe(0.18)
    expect(bytes.resources.adjustUniforms?.uniforms.uPivot).toBe(0.5)

    // `as`: the same.
    const [sharpen] = createRetouch('sharpen', false, true).filters as unknown as Pass[]
    const [cut] = createRetouch('sharpen', false).filters as unknown as Pass[]
    expect(sharpen?.options?.gl?.fragment).toContain('max(color + detail * uAmount, 0.0)')
    expect(cut?.options?.gl?.fragment).toContain('clamp(color + detail * uAmount, 0.0, 1.0)')
  })

  it('carries an exposure adjustment as the multiplier of light it is', async () => {
    const graded = {
      ...pixelLayer('sky', 'Sky'),
      adjustments: [layerAdjustment('a', 'exposure')],
    }
    await mounted({ ...floating(), layers: [graded] })

    // `as`: the same.
    const passes = gpu.containers.flatMap(node => node.filters) as unknown as Pass[]
    expect(passes.some(pass => pass.resources.adjustUniforms?.uniforms.uPivot === 0.18)).toBe(true)
  })
})
