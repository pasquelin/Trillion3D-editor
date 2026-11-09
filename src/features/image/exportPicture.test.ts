import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { registerActions, runAction } from '@/core/actions/registry'
import { PNG, type PictureEncoding } from '@/engines/canvas/canvasEngineSupport1'
import { groupLayer, layerAdjustment, pixelLayer, type Layer } from '@/engines/canvas/canvasState'
import { adjustmentLayer } from '@/engines/canvas/canvas-fixtures'
import { canvasEntryOf, forgetCanvas, holdCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'

/** What the engine was asked to encode: jsdom has no encoder, so its answer is made up. */
const encoded: PictureEncoding[] = []

/** Pixels of 4 × 2, every one the colour given. */
const image = (rgba: number[]) => {
  const pixels = new Uint8ClampedArray(4 * 2 * 4)
  for (let at = 0; at < pixels.length; at += 4) pixels.set(rgba, at)
  return { width: 4, height: 2, pixels }
}

/** The same as a PNG. */
const picture = (rgba: number[]) => new Uint8Array(encodePng(image(rgba)))

const WALL = 'Textures/Wall.png'
const FLAT = picture([10, 20, 30, 255])

let fs: FileSystem
let release = () => {}

/** A wall, a group holding an ink layer at half, and an adjustment layer of the old kind. */
const STACK: Layer[] = [
  pixelLayer('layer-1', 'Wall'),
  groupLayer('group', 'Group', [{ ...pixelLayer('ink', 'Encre'), opacity: 0.5 }]),
  adjustmentLayer('warm', 'Warm', 'temperature'),
]

async function open(layers: Layer[] = STACK): Promise<void> {
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  holdCanvas(WALL, { ...entry.state, layers }, [])
  const held = canvasEntryOf(WALL)
  if (!held) throw new Error('not held')
  release = holdCanvasHost(
    held.generation,
    fakeCanvasHost([], {
      flatten: async (encoding = PNG) => {
        if (typeof encoding === 'string') throw new Error('a picture of bytes has no float file')
        encoded.push(encoding)
        return encoding.type === 'image/png' ? FLAT : Uint8Array.from([1, 2, 3])
      },
      flattenedPixels: () => image([10, 20, 30, 255]),
      layerPictures: () => [
        { layerId: 'layer-1', left: 0, top: 0, image: image([255, 0, 0, 255]), styled: false },
        // Its look: the engine drew its styles into it.
        { layerId: 'ink', left: 0, top: 0, image: image([0, 0, 0, 0]), styled: true },
      ],
    }),
  )
  markCanvasReady(held.generation)
}

const exported = async (name: string, input: Record<string, unknown> = {}) => {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  fs = memoryFileSystem({ [WALL]: picture([0, 0, 0, 255]) })
  useProjectStore.setState({ fs, roles: {} })
  encoded.length = 0
  await open()
})

afterEach(() => {
  release()
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
})

describe('exporting a picture', () => {
  it('writes the flattened PNG beside it under a free name, never over the picture', async () => {
    expect(await exported('image.exportPng')).toMatchObject({ path: 'Textures/Wall 2.png' })
    expect(await fs.read('Textures/Wall 2.png')).toEqual(FLAT)
    expect(await fs.read(WALL)).toEqual(picture([0, 0, 0, 255]))
  })

  it('encodes a JPEG and a WebP at the quality asked, 0.9 by default', async () => {
    await exported('image.exportJpeg', { quality: 0.7 })
    await exported('image.exportWebp')

    // Straight from the engine's canvas: no PNG made first and decoded again.
    expect(encoded).toEqual([
      { type: 'image/jpeg', quality: 0.7 },
      { type: 'image/webp', quality: 0.9 },
    ])
    expect(await fs.read('Textures/Wall.jpg')).toEqual(Uint8Array.from([1, 2, 3]))
  })

  it('writes a .psd with a layer for each layer, groups unfolded, an adjustment left out', async () => {
    const answer = await exported('image.exportPsd')

    // A styled layer's effects are drawn into its pixels, and said so.
    expect(answer).toMatchObject({
      path: 'Textures/Wall.psd',
      skipped: ['Warm'],
      rasterized: ['Encre'],
    })
    const bytes = await fs.read('Textures/Wall.psd')
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('8BPS')
    expect([view.getUint32(14), view.getUint32(18)]).toEqual([2, 4])
    // Header 26, two empty sections of 4, the section length 4 and the info length 4.
    expect(view.getInt16(26 + 8 + 8)).toBe(-2)
  })

  // A group's adjustments, which a .psd written here cannot carry: left out only where they showed.
  it('names the graded groups that show among what it left out, never a hidden one', async () => {
    release()
    forgetCanvas(WALL)
    const graded = (id: string, visible = true, children: Layer[] = []): Layer => ({
      ...groupLayer(id, id, children),
      visible,
      adjustments: [layerAdjustment(`${id}-invert`, 'invert')],
    })
    await open([
      pixelLayer('layer-1', 'Wall'),
      graded('Shown'),
      graded('Hidden', false),
      { ...groupLayer('Off', 'Off', [graded('Inside')]), visible: false },
    ])

    expect(await exported('image.exportPsd')).toMatchObject({ skipped: ['Shown'] })
  })
})
