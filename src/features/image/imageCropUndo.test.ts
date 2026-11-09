// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import { canvasGpu } from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine, WALL } from './pictureOnEngine-fixtures'
import { RendererType } from 'pixi.js'
import { describe, expect, it } from 'vitest'
import { canvasEntryOf } from '@/stores/canvases'
import { idlePage } from '@/testing/idle-fixtures'

/**
 * Crops of a large picture undone one by one, as an agent drives them — the actions on a real
 * engine, against the Pixi double. One crop of a 2048² picture of five layers weighs more than the
 * card's budget for kept surfaces: before the older keeps moved into the page's memory, only the
 * last crop came undone, and ⌘Z stopped there.
 */

const { act } = pictureOnEngine({ size: 2048 })
idlePage()

/** The page idle (`idlePage`): the engine weighs its keeps then, off the edit's path (`whenIdle`). */
const settled = () => new Promise(resolve => setTimeout(resolve, 0))

const sizeOf = () => {
  const state = canvasEntryOf(WALL)?.state
  return state && `${state.width}×${state.height}`
}

describe('crops of a large picture', () => {
  it('all come undone, each giving back the pixels it cut', async () => {
    // WebGL, where a keep leaves the card for the page: its read gives the bytes back as they lie.
    canvasGpu().rendererType = RendererType.WEBGL
    for (const name of ['Two', 'Three', 'Four', 'Five']) await act('image.addLayer', { name })
    const sizes: (string | undefined)[] = []
    for (let crop = 1; crop <= 6; crop += 1) {
      sizes.push(sizeOf())
      // What the card hands back while this crop is the newest: the keep of the crop before it is
      // read then, once the page is idle after this one, and lays these bytes back on its undo.
      canvasGpu().pixels = [crop, crop * 2, crop * 3, 255]
      await act('image.crop', { x: 32, y: 32, width: 2048 - crop * 128, height: 2048 - crop * 128 })
      await settled()
    }

    const laidBack: number[][] = []
    for (let crop = 6; crop >= 1; crop -= 1) {
      const from = canvasGpu().buffers.length

      const undone = await act('image.undo')

      expect(undone).toMatchObject({ undone: true })
      expect(sizeOf()).toBe(sizes[crop - 1])
      laidBack.push(
        ...canvasGpu()
          .buffers.slice(from)
          .map(({ resource }) => [...resource]),
      )
    }
    // Every keep but the last crop's was moved off the card — read once the crop after it was
    // made, so with that crop's bytes — and laid back once per surface: five layers each.
    const read = (crop: number) => Array.from({ length: 5 }, () => [crop, crop * 2, crop * 3, 255])
    expect(laidBack).toEqual([5, 4, 3, 2, 1].flatMap(crop => read(crop + 1)))
  })
})
