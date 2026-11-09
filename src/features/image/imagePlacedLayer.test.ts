// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import {
  canvasGpu,
  cursorOn,
  drag,
  flushMicrotasks,
} from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { picture } from './canvasHost-fixtures'

/**
 * A placed layer — a picture of the project drawn into it as it is born — on a real engine,
 * against the Pixi double: the box the move tool frames it with, and what its surface takes once
 * its layer leaves the stack and returns, or is duplicated.
 */

const { act, tab } = pictureOnEngine({ size: 256 })

const COIN = 'Sprites/Coin.png'

describe('a placed layer’s box', () => {
  // A picture of 200 × 100 laid at its own size, its corner at 0,0 of a 256² picture: the move
  // tool's box is on the picture, not on the 256² surface it lies in.
  it('frames the picture placed, not the surface it lies in', async () => {
    await useProjectStore.getState().fs?.write(COIN, picture(200, 100))
    await act('image.placeImage', { source: COIN, x: 0, y: 0, fit: false })
    await flushMicrotasks()
    const over = (x: number, y: number) => {
      drag(tab(), x, y)
      return cursorOn(tab())
    }

    expect([over(0, 0), over(200, 100), over(100, 100)]).toEqual([
      'nwse-resize',
      'nwse-resize',
      'ns-resize',
    ])
    expect(over(228, 178)).toBe('')
  })
})

describe('a placed layer deleted, then the deletion undone', () => {
  // Brought back as born, it had its picture drawn again over every stroke laid on it since.
  it('comes back with the strokes laid on it, its picture not drawn over them', async () => {
    await useProjectStore.getState().fs?.write(COIN, picture(8, 8))
    const { layerId } = (await act('image.placeImage', { source: COIN })) as { layerId: string }
    await flushMicrotasks()
    expect(canvasGpu().decoded).toEqual([COIN])
    await act('image.paintStroke', {
      points: [
        { x: 2, y: 2 },
        { x: 20, y: 20 },
      ],
    })
    await act('image.removeLayer', { layerId })

    expect(await act('image.undo')).toMatchObject({ undone: true })
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([COIN])
  })
})

describe('a placed layer duplicated', () => {
  // The copy kept its `source`, and was born unclaimed: the picture was drawn again over the
  // copied pixels — sharp over a blur, under every stroke — and a save wrote it.
  it('copies its pixels, its picture not drawn again over them', async () => {
    await useProjectStore.getState().fs?.write(COIN, picture(8, 8))
    await act('image.placeImage', { source: COIN })
    await flushMicrotasks()
    await act('image.paintStroke', {
      points: [
        { x: 2, y: 2 },
        { x: 20, y: 20 },
      ],
    })

    await act('image.duplicateLayer')
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([COIN])
  })
})
