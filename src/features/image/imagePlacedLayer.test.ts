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

/** A picture of 200 × 100 placed at its own size, its corner at 0,0 of the 256² picture. */
async function placed(): Promise<string> {
  await useProjectStore.getState().fs?.write(COIN, picture(200, 100))
  const answer = await act('image.placeImage', { source: COIN, x: 0, y: 0, fit: false })
  await flushMicrotasks()
  // `as`: image.placeImage answers the id of the layer it made.
  return (answer as { layerId: string }).layerId
}

/** The same, a stroke laid over it, the move tool armed again. */
async function placedAndPainted(): Promise<string> {
  const layerId = await placed()
  await act('image.paintStroke', {
    points: [
      { x: 2, y: 2 },
      { x: 20, y: 20 },
    ],
  })
  await act('image.setTool', { tool: 'move' })
  return layerId
}

/** What the move tool's box offers at `x`, `y` of the picture: a grip's cursor, or nothing. */
function over(x: number, y: number): string {
  drag(tab(), x, y)
  return cursorOn(tab())
}

/**
 * The grips at the placed picture's corners and edges, 0,0 to 200,100 — none at the corner of
 * the 256² surface it lies in, laid at 28,78 and moved back by the layer.
 */
const gripsOnThePicture = (): string[] => [
  over(0, 0),
  over(200, 100),
  over(100, 100),
  over(228, 178),
]

const ON_THE_PICTURE = ['nwse-resize', 'nwse-resize', 'ns-resize', '']

describe('a placed layer’s box', () => {
  it('frames the picture placed, not the surface it lies in', async () => {
    await placed()

    expect(gripsOnThePicture()).toEqual(ON_THE_PICTURE)
  })

  // Its rect left with it and never came back: the box framed the whole document.
  it('frames it again once the place is undone and redone', async () => {
    await placed()
    await act('image.undo')
    await act('image.redo')
    await flushMicrotasks()

    expect(gripsOnThePicture()).toEqual(ON_THE_PICTURE)
  })

  // Its copy took the pixels and not the rect: the box framed the whole document.
  it('frames it on the duplicate', async () => {
    await placedAndPainted()

    await act('image.duplicateLayer')
    await flushMicrotasks()

    expect(gripsOnThePicture()).toEqual(ON_THE_PICTURE)
  })
})

describe('a placed layer deleted, then the deletion undone', () => {
  // Brought back as born, it had its picture drawn again over every stroke laid on it since.
  it('comes back with the strokes laid on it, its picture not drawn over them', async () => {
    const layerId = await placedAndPainted()
    expect(canvasGpu().decoded).toEqual([COIN])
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
    await placedAndPainted()

    await act('image.duplicateLayer')
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([COIN])
  })
})
