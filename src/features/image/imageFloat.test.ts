// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { decodeFloatPicture, encodeFloatPicture } from '@shared/domain/floatPicture'
import { exrFromPicture, plainExrLayout, type ExrLayout } from '@shared/domain/openExr'
import type { BlendMode } from '@shared/domain/canvasBlend'
import { encodeRgbe } from '@shared/domain/rgbe'
import { registerActions, runAction } from '@/core/actions/registry'
import { addLayer, setEntry } from '@/engines/canvas/commands'
import { pixelLayer } from '@/engines/canvas/canvasState'
import { defaultStyle } from '@/engines/canvas/layerStyles'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { i18n } from '@/i18n/i18n'
import { canvasEntryOf, forgetCanvas, markCanvasReady, runCanvasCommand } from '@/stores/canvases'
import { canvasViewOf, pickedLightOf, useCanvasViews } from '@/stores/canvasViews'
import { useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { besideReason, ensurePicture, savePicture } from './imageFiles'
import { refusalAt } from './imageMenus'
import { refusalWords } from './layerRules'

/**
 * A float picture — a `.hdr` or `.exr` sky — as the editor holds it, against an engine double:
 * read into floats, saved back in its own format, shown through an exposure the screen alone hears,
 * its light given to the eyedropper, and what it refuses because it reads tones under 1.
 */

const SKY = 'Skies/Dusk.hdr'
const HALF = 'Skies/Dawn.exr'
const WALL = 'Textures/Wall.png'
const LYING_PNG = 'Skies/Noon.png'
const LYING_HDR = 'Skies/Night.hdr'
const DEEP = 'Skies/Deep.exr'

/** A 4 × 2 sky far past 1. */
const LIGHT = new Float32Array(4 * 2 * 4).fill(1).map((value, at) => (at === 0 ? 4096 : value))

let fs: FileSystem
let calls: HostCalls = []
let releases: (() => void)[] = []
/** A copy of `LIGHT` as `depth`: a save's pixels are its writer's. */
const lit = (depth: 'half' | 'float') => ({
  width: 4,
  height: 2,
  pixels: Float32Array.from(LIGHT),
  depth,
})

/** What the double hands back as the flatten of a float picture, by the format asked. */
const FLATS = {
  rgbe: encodeRgbe(LIGHT, 4, 2),
  exr: encodeFloatPicture('exr', lit('half')).bytes,
}

/** Whether the double's flatten of a float picture holds a transparent pixel. */
let transparent = false

async function act(name: string, input: Record<string, unknown>) {
  const result = await runAction(name, input, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

async function refused(name: string, input: Record<string, unknown>): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  if (result.ok) throw new Error(`${name} ran`)
  return result.error
}

/** `path` held, with an engine double that answers a float picture's questions. */
async function opened(path: string): Promise<void> {
  await ensurePicture(path)
  const entry = canvasEntryOf(path)
  if (!entry) throw new Error('not held')
  const host = fakeCanvasHost(calls, {
    flattenFloat: async format => {
      calls.push({ name: 'flatten', args: [format] })
      return { bytes: FLATS[format], transparent }
    },
    pickAt: () => ({ color: 0xffffff, light: [4096, 1, 1, 1] }),
  })
  releases.push(holdCanvasHost(entry.generation, host))
  markCanvasReady(entry.generation)
}

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(() => {
  fs = memoryFileSystem({
    [SKY]: encodeRgbe(LIGHT, 4, 2),
    [HALF]: FLATS.exr,
    [WALL]: picture(4, 2),
  })
  useProjectStore.setState({ fs, roles: {} })
  calls = []
  transparent = false
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  for (const path of [SKY, HALF, WALL, LYING_PNG, LYING_HDR, DEEP]) {
    forgetCanvas(path)
    useCanvasViews.getState().forget(path)
  }
})

describe('opening a float picture', () => {
  it('holds a .hdr in full floats and a half .exr in half floats, its file as its pixels', async () => {
    await ensurePicture(SKY)
    await ensurePicture(HALF)

    expect(canvasEntryOf(SKY)?.state).toMatchObject({ width: 4, height: 2, depth: 'float' })
    expect(canvasEntryOf(HALF)?.state.depth).toBe('half')
    expect(canvasEntryOf(SKY)?.pixels[0]?.data).toEqual(encodeRgbe(LIGHT, 4, 2))
  })

  it('opens in the image editor, an .exr too, which is no texture to the project', async () => {
    expect(DOCUMENT_KIND_SPECS.image.saves?.(HALF)).toBe(true)
    expect(DOCUMENT_KIND_SPECS.image.saves?.(SKY)).toBe(true)
    const report = await act('image.open', { path: HALF })

    expect(report).toMatchObject({ path: HALF, depth: 'half' })
  })

  it('holds an .exr as it lays it out, which its save writes back', async () => {
    await ensurePicture(HALF)

    expect(canvasEntryOf(HALF)?.state.exr).toMatchObject({
      channels: [
        { name: 'B', type: 'half', from: 2 },
        { name: 'G', type: 'half', from: 1 },
        { name: 'R', type: 'half', from: 0 },
      ],
      dropped: [],
    })
  })
})

describe('a float picture past the largest side', () => {
  const TALL = 'Skies/Tall.hdr'
  afterEach(() => forgetCanvas(TALL))

  // 4 × 4100 fits at 2 × 2048: rows rounded from its columns would have been 2050, past the side.
  it('opens reduced in linear light, at the size that fits, its light past 1 kept', async () => {
    const light = new Float32Array(4 * 4100 * 4).fill(8)
    await fs.write(TALL, encodeRgbe(light, 4, 4100))

    await act('image.open', { path: TALL, reduce: true })

    const entry = canvasEntryOf(TALL)
    expect(entry?.state).toMatchObject({ width: 2, height: 2048, depth: 'float' })
    const held = decodeFloatPicture(entry?.pixels[0]?.data ?? new Uint8Array())
    expect(held).toMatchObject({ width: 2, height: 2048 })
    expect(held.pixels[0]).toBeCloseTo(8, 1)
  })

  // Averaged as an opaque picture, it lost its transparency, and a save wrote that over the file.
  it('keeps the alpha of an .exr, each colour out of it as a save takes it', async () => {
    const SEEN = 'Skies/Seen.exr'
    // A light of 8 at a quarter of its alpha, written premultiplied: 2 in the file.
    const light = new Float32Array(4 * 4100 * 4).map((_, at) => (at % 4 === 3 ? 0.25 : 8))
    await fs.write(
      SEEN,
      encodeFloatPicture('exr', { ...lit('half'), width: 4, height: 4100, pixels: light }).bytes,
    )

    await act('image.open', { path: SEEN, reduce: true })

    const held = decodeFloatPicture(canvasEntryOf(SEEN)?.pixels[0]?.data ?? new Uint8Array())
    forgetCanvas(SEEN)
    expect(held).toMatchObject({ width: 2, height: 2048 })
    expect([held.pixels[0], held.pixels[3]]).toEqual([2, 0.25])
  })
})

describe('saving a float picture', () => {
  it('writes it over itself in its own format, from its floats', async () => {
    await opened(SKY)
    runCanvasCommand(SKY, addLayer(pixelLayer('ink', 'Ink')))

    const saved = await savePicture(SKY)

    expect(besideReason(SKY)).toBeNull()
    expect(saved).toEqual({ path: SKY, png: SKY, layers: null })
    expect(calls.filter(call => call.name === 'flatten').map(call => call.args)).toEqual([['rgbe']])
    expect(await fs.read(SKY)).toEqual(FLATS.rgbe)
    expect(await fs.stat('Skies/Dusk.png')).toBeNull()
    expect(await fs.stat('Skies/Dusk.ora')).toBeNull()
    // Its two layers merged in the file, and said so.
    const said = useLogStore.getState().entries.map(entry => entry.text)
    expect(said).toContain(i18n.t('image.savedFlatFloat', { path: SKY }))
  })

  // A path and a slice are kept by the `.ora` beside a PNG: a float picture has none, so it says so.
  it('says its paths and slices are not kept in its file', async () => {
    await opened(SKY)
    runCanvasCommand(SKY, setEntry('paths', { id: 'p', name: 'Horizon', subpaths: [] }))
    runCanvasCommand(
      SKY,
      setEntry('slices', { id: 's', name: 'Sun', x: 0, y: 0, width: 2, height: 2 }),
    )

    await savePicture(SKY)

    const said = useLogStore.getState().entries.map(entry => entry.text)
    expect(said).toContain(i18n.t('image.savedWithoutVectors', { path: SKY }))
  })

  it('writes an .exr as an .exr, in the depth it was read in', async () => {
    await opened(HALF)
    runCanvasCommand(HALF, addLayer(pixelLayer('ink', 'Ink')))

    await savePicture(HALF)

    expect(calls.filter(call => call.name === 'flatten').map(call => call.args)).toEqual([['exr']])
    expect(await fs.read(HALF)).toEqual(FLATS.exr)
  })

  // The picture decides, never the name it goes by now: renamed, the other kind is refused.
  it('refuses a name of the other kind: a sky as a .png, bytes as a .hdr', async () => {
    await fs.write(LYING_PNG, encodeRgbe(LIGHT, 4, 2))
    await fs.write(LYING_HDR, picture(4, 2))
    await opened(LYING_PNG)
    await opened(LYING_HDR)
    runCanvasCommand(LYING_PNG, addLayer(pixelLayer('ink', 'Ink')))
    runCanvasCommand(LYING_HDR, addLayer(pixelLayer('ink', 'Ink')))

    expect(canvasEntryOf(LYING_PNG)?.state.depth).toBe('float')
    expect(canvasEntryOf(LYING_HDR)?.state.depth).toBeUndefined()
    expect(await refused('image.save', { path: LYING_PNG })).toMatch(
      /holds light in floats.*rename it .hdr or .exr/,
    )
    expect(await refused('image.save', { path: LYING_HDR })).toMatch(/holds bytes.*rename it .png/)
    expect(calls.filter(call => call.name === 'flatten')).toEqual([])
    expect(await fs.read(LYING_HDR)).toEqual(picture(4, 2))
  })

  it('says which channels of its .exr it could not keep', async () => {
    const plain = plainExrLayout(4, 2, { half: false, alpha: false })
    const depth: ExrLayout['channels'][number] = { name: 'Z', type: 'float', from: 0 }
    await fs.write(
      DEEP,
      exrFromPicture(4, 2, LIGHT, { ...plain, channels: [...plain.channels, depth] }),
    )
    await opened(DEEP)
    runCanvasCommand(DEEP, addLayer(pixelLayer('ink', 'Ink')))

    await savePicture(DEEP)

    const said = useLogStore.getState().entries.map(entry => entry.text)
    expect(said).toContain(i18n.t('image.savedWithoutChannels', { path: DEEP, channels: 'Z' }))
  })

  it('says its transparency gained an alpha in its .exr, or was lost in its .hdr', async () => {
    transparent = true
    await opened(SKY)
    await opened(HALF)
    runCanvasCommand(SKY, addLayer(pixelLayer('ink', 'Ink')))
    runCanvasCommand(HALF, addLayer(pixelLayer('ink', 'Ink')))

    await savePicture(SKY)
    await savePicture(HALF)

    const said = useLogStore.getState().entries.map(entry => entry.text)
    expect(said).toContain(i18n.t('image.savedAlphaLost', { path: SKY }))
    expect(said).toContain(i18n.t('image.savedAlphaAdded', { path: HALF }))
  })
})

describe('the view of a float picture', () => {
  it('takes an exposure and a tone map, the screen’s alone, said by image.get', async () => {
    await opened(SKY)

    const report = await act('image.setView', { path: SKY, exposure: -2.5, toneMap: 'aces' })

    expect(canvasViewOf(useCanvasViews.getState(), SKY)).toMatchObject({
      exposure: -2.5,
      toneMap: 'aces',
    })
    expect(report).toMatchObject({
      depth: 'float',
      view: { exposure: -2.5, toneMap: 'aces' },
      unsaved: false,
    })
  })

  it('is refused on a picture of bytes, shown as its bytes are', async () => {
    await opened(WALL)

    expect(await refused('image.setView', { path: WALL, exposure: 1 })).toMatch(/holds bytes/)
    expect(await act('image.get', { path: WALL })).toMatchObject({ depth: 'bytes' })
  })
})

describe('light past white on a float picture', () => {
  it('gives a caption and a shape an intensity, in stops, one undo step each', async () => {
    await opened(SKY)

    // `as`: what both actions hand back, their new layer's id first.
    const { layerId: caption } = (await act('image.addText', {
      path: SKY,
      text: 'Sun',
      x: 0,
      y: 0,
      intensity: 3,
    })) as { layerId: string }
    // `as`: as above.
    const { layerId: shape } = (await act('image.addShape', {
      path: SKY,
      shape: 'rectangle',
      from: { x: 0, y: 0 },
      to: { x: 2, y: 2 },
      intensity: 1,
    })) as { layerId: string }
    await act('image.setShape', { path: SKY, layerId: shape, intensity: 2 })

    const layers = canvasEntryOf(SKY)?.state.layers ?? []
    const intensity = (id: string) => layers.find(layer => layer.id === id)
    expect([intensity(caption), intensity(shape)]).toMatchObject([
      { intensity: 3 },
      { intensity: 2 },
    ])
  })

  it('is refused on a picture of bytes, whose white is the most light it holds', async () => {
    await opened(WALL)

    const sun = { path: WALL, text: 'Sun', x: 0, y: 0, intensity: 1 }
    expect(await refused('image.addText', sun)).toMatch(/holds bytes.*intensity/)
    expect(await act('image.addText', { ...sun, intensity: 0 })).toMatchObject({ unsaved: true })
    // Refused where a shape's paint is taken in, as a caption's style is.
    const disc = { path: WALL, shape: 'ellipse', from: { x: 0, y: 0 }, to: { x: 4, y: 4 } }
    expect(await refused('image.addShape', { ...disc, intensity: 1 })).toMatch(
      /holds bytes.*intensity/,
    )
  })
})

describe('the eyedropper on a float picture', () => {
  it('answers the light it took, past 1, beside the swatch cut at white', async () => {
    await opened(SKY)

    const picked = await act('image.pickColor', { path: SKY, x: 0, y: 0 })

    expect(picked).toEqual({ path: SKY, color: '#ffffff', light: [4096, 1, 1, 1] })
    expect(pickedLightOf(useCanvasViews.getState(), SKY)).toEqual([4096, 1, 1, 1])
    expect(await act('image.get', { path: SKY })).toMatchObject({ pickedLight: [4096, 1, 1, 1] })
  })
})

describe('what a float picture refuses', () => {
  it('takes the adjustments of light, and refuses those that read tones under 1', async () => {
    await opened(SKY)

    await act('image.addAdjustment', { path: SKY, kind: 'exposure', exposure: 1 })
    expect(await refused('image.addAdjustment', { path: SKY, kind: 'levels' })).toMatch(
      /tones between 0 and 1/,
    )
    expect(refusalAt(SKY, 'addToneAdjustment')).toBe(refusalWords('floatGrade'))
    // What a float picture takes, listed from the rules' own list, in the person's words.
    expect(refusalWords('floatGrade')).toContain(i18n.t('adjustment.exposure'))
    expect(refusalAt(SKY, 'addAdjustment')).toBeNull()
  })

  it('takes the blends that hold past 1, and refuses the others', async () => {
    await opened(SKY)

    await act('image.setLayer', { path: SKY, blend: 'darken' })
    expect(await refused('image.setLayer', { path: SKY, blend: 'screen' })).toMatch(
      /tones between 0 and 1/,
    )
  })

  // A colour overlay in screen on a sun would cut it at 1, as the layer's own blend would.
  it('takes a style in a blend that holds past 1, and refuses the others', async () => {
    await opened(SKY)

    await act('image.setLayerStyle', { path: SKY, style: 'colorOverlay', blend: 'multiply' })
    expect(
      await refused('image.setLayerStyle', { path: SKY, style: 'colorOverlay', blend: 'screen' }),
    ).toMatch(/tones between 0 and 1/)
    // A field the style does not read is the first thing the agent hears of.
    expect(
      await refused('image.setLayerStyle', {
        path: SKY,
        style: 'colorOverlay',
        blend: 'screen',
        angle: 30,
      }),
    ).toMatch(/A colorOverlay reads .*, not angle/)
  })

  // A sky that came with one is never stuck with it: only a change bringing one in is refused.
  it('lets an old style in screen be edited, switched off and on, and removed', async () => {
    await opened(SKY)
    const blend: BlendMode = 'screen'
    const screen = { ...defaultStyle('colorOverlay'), blend }
    runCanvasCommand(SKY, {
      id: 'opened with it',
      apply: state => ({
        ...state,
        layers: state.layers.map(layer => ({ ...layer, styles: { colorOverlay: screen } })),
      }),
      revert: state => state,
    })
    const styles = () => canvasEntryOf(SKY)?.state.layers[0]?.styles

    await act('image.setLayerStyle', { path: SKY, style: 'dropShadow', distance: 8 })
    await act('image.setLayerStyle', { path: SKY, style: 'colorOverlay', enabled: false })
    await act('image.setLayerStyle', { path: SKY, style: 'colorOverlay', enabled: true })
    expect(styles()?.colorOverlay).toMatchObject({ blend: 'screen', enabled: true })
    // Another mode that cuts is brought in: refused, the way out named.
    expect(
      await refused('image.setLayerStyle', { path: SKY, style: 'colorOverlay', blend: 'overlay' }),
    ).toMatch(
      /tones between 0 and 1.*for its colorOverlay, or remove the colorOverlay \(image\.removeLayerStyle\)/,
    )
    await act('image.removeLayerStyle', { path: SKY, style: 'colorOverlay' })

    expect(Object.keys(styles() ?? {})).toEqual(['dropShadow'])
    expect(styles()?.dropShadow?.distance).toBe(8)
  })

  it('takes the blurs, and refuses the filters that read tones under 1', async () => {
    await opened(SKY)

    await act('image.applyFilter', { path: SKY, filter: 'gaussianBlur' })
    expect(await refused('image.applyFilter', { path: SKY, filter: 'unsharpMask' })).toMatch(
      /tones between 0 and 1/,
    )
    expect(refusalAt(SKY, 'toneFilter')).toBe(refusalWords('filterFloat'))
    await opened(WALL)
    expect(refusalAt(WALL, 'toneFilter')).toBeNull()
  })

  it('is never exported to bytes: a PNG would cut its light at 1', async () => {
    await opened(SKY)

    expect(await refused('image.exportPng', { path: SKY })).toMatch(/holds light in floats/)
    expect(refusalAt(SKY, 'exportPsd')).toBe(i18n.t('imageMenu.needs.bytes'))
  })
})
