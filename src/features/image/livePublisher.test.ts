import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markOf } from '@/core/history'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { renameLayer, setLayerOpacity } from '@/engines/canvas/commands'
import {
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  markCanvasSaved,
  runCanvasCommand,
} from '@/stores/canvases'
import { livePictureUrl, onLivePicture } from '@/stores/livePictures'
import { fakeCanvasHost } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { startLivePictures } from './livePublisher'

const WALL = 'Textures/Wall.png'

let release = (): void => undefined
let drawn = 0

beforeAll(startLivePictures)

beforeEach(() => {
  vi.useFakeTimers()
  holdCanvas(WALL, DEFAULT_CANVAS, [])
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  // A new flatten at each read, as the engine makes one for each picture drawn.
  release = holdCanvasHost(
    entry.generation,
    fakeCanvasHost([], { flatten: async () => new Uint8Array([(drawn += 1)]) }),
  )
  markCanvasReady(entry.generation)
})

afterEach(() => {
  release()
  forgetCanvas(WALL)
  vi.useRealTimers()
})

describe('a picture painted and not saved yet', () => {
  it('shows as its tab draws it once its edits settle, then as its file once saved', async () => {
    const told: string[] = []
    const stop = onLivePicture(path => void told.push(path))

    runCanvasCommand(WALL, setLayerOpacity('layer-1', 0.5))
    runCanvasCommand(WALL, setLayerOpacity('layer-1', 0.4))
    expect(livePictureUrl(WALL)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(300)

    expect(livePictureUrl(WALL)).toMatch(/^blob:/)
    expect(told).toEqual([WALL])

    const entry = canvasEntryOf(WALL)
    markCanvasSaved(WALL, entry ? markOf(entry.history) : null)
    expect(livePictureUrl(WALL)).toBeUndefined()
    expect(told).toEqual([WALL, WALL])
    stop()
  })

  it('shows its file again once its edits are let go', async () => {
    runCanvasCommand(WALL, renameLayer('layer-1', 'Paint'))
    await vi.advanceTimersByTimeAsync(300)
    expect(livePictureUrl(WALL)).toBeDefined()

    forgetCanvas(WALL)

    expect(livePictureUrl(WALL)).toBeUndefined()
  })
})
