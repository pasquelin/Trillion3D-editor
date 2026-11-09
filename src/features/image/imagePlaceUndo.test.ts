// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import { canvasGpu, flushMicrotasks } from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { picture } from './canvasHost-fixtures'

/**
 * A placed layer — a picture of the project drawn into it as it is born — on a real engine,
 * against the Pixi double: what its surface takes once its layer leaves the stack and returns.
 */

const { act } = pictureOnEngine()

const COIN = 'Sprites/Coin.png'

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
