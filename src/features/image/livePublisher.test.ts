import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markOf } from '@/core/history'
import { DEFAULT_CANVAS, layerAdjustment } from '@/engines/canvas/canvasState'
import { addLayerAdjustment } from '@/engines/canvas/commandsAdjustments'
import { renameLayer, setLayerOpacity } from '@/engines/canvas/commands'
import {
  canvasEntryOf,
  canvasSteps,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
  markCanvasSaved,
  runCanvasCommand,
} from '@/stores/canvases'
import { livePictureUrl, onLivePicture } from '@/stores/livePictures'
import { useLogStore } from '@/stores/editor'
import { i18n } from '@/i18n/i18n'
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

describe('a graded picture on a page without WebGL 2', () => {
  // Drawn without its gradings, the scene would show what the tab does not.
  it('shows its file, never a picture drawn wrong, and says so once', async () => {
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    release()
    release = holdCanvasHost(
      entry.generation,
      fakeCanvasHost([], {
        gradesPixels: () => false,
        flatten: async () => new Uint8Array([(drawn += 1)]),
      }),
    )
    const told = () =>
      useLogStore.getState().entries.filter(one => one.text === i18n.t('layers.gradeNoWebGL'))
    const before = told().length

    // Nothing graded yet: drawn as the tab draws it.
    runCanvasCommand(WALL, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)
    expect(livePictureUrl(WALL)).toMatch(/^blob:/)

    // Graded: the live picture shown before goes, its file speaks for it.
    runCanvasCommand(WALL, addLayerAdjustment('layer-1', layerAdjustment('inv', 'invert')))
    await vi.advanceTimersByTimeAsync(300)
    runCanvasCommand(WALL, setLayerOpacity('layer-1', 0.4))
    await vi.advanceTimersByTimeAsync(300)

    expect(livePictureUrl(WALL)).toBeUndefined()
    expect(told().length - before).toBe(1)

    // Said once for as long as it lasts: graded again after it ended, it is said again.
    canvasSteps.undo(WALL)
    canvasSteps.undo(WALL)
    await vi.advanceTimersByTimeAsync(300)
    canvasSteps.redo(WALL)
    await vi.advanceTimersByTimeAsync(300)

    expect(told().length - before).toBe(2)
  })
})
