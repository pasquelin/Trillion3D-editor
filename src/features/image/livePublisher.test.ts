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
import { livePictureUrl, onLivePicture, PAINTED_SKIES, widestHung } from '@/stores/livePictures'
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

describe('a float picture painted and not saved yet', () => {
  const SKY = 'Skies/Dusk.hdr'
  const LIGHT = { width: 1, height: 1, pixels: Float32Array.of(4096, 1, 1, 1) }

  /** The sky held unsaved-ready, its engine double counting the reads of its light. */
  function heldSky() {
    holdCanvas(SKY, { ...DEFAULT_CANVAS, depth: 'float' }, [])
    const entry = canvasEntryOf(SKY)
    if (!entry) throw new Error('not held')
    const widths: (number | undefined)[] = []
    const reads = { light: 0, flatten: 0, widths }
    const stop = holdCanvasHost(
      entry.generation,
      fakeCanvasHost([], {
        // The engine's: the same light while nothing drawn changes.
        lightPicture: width => {
          reads.light += 1
          reads.widths.push(width)
          return LIGHT
        },
        flatten: async () => {
          reads.flatten += 1
          return new Uint8Array([(drawn += 1)])
        },
      }),
    )
    markCanvasReady(entry.generation)
    return {
      reads,
      done: () => {
        stop()
        forgetCanvas(SKY)
      },
    }
  }

  // Its whole light read back at each step is the page's thread for seconds, for no one.
  it('reads nothing while no sky hangs it', async () => {
    const { reads, done } = heldSky()

    runCanvasCommand(SKY, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)

    expect(reads).toMatchObject({ light: 0, flatten: 0 })
    expect(PAINTED_SKIES.lightOf(SKY)).toBeUndefined()
    done()
  })

  it('hands its light to the skies hanging it, as painted — no file between — then its file again', async () => {
    const { reads, done } = heldSky()
    runCanvasCommand(SKY, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)
    const told: string[] = []
    const stop = onLivePicture(path => void told.push(path))

    // A sky starts hanging it: what it was painted with shows there at once, as wide as its dome.
    const letGo = PAINTED_SKIES.hang(SKY, 2048)
    await vi.advanceTimersByTimeAsync(300)

    expect(widestHung(SKY)).toBe(2048)
    expect(PAINTED_SKIES.lightOf(SKY)).toBe(LIGHT)
    expect(reads).toEqual({ light: 1, flatten: 0, widths: [2048] })
    expect(livePictureUrl(SKY)).toBeUndefined()
    expect(told).toEqual([SKY])

    // A step that draws nothing hands back the same light: nothing told.
    runCanvasCommand(SKY, renameLayer('layer-1', 'Dusk'))
    await vi.advanceTimersByTimeAsync(300)
    expect(told).toEqual([SKY])
    // A wider dome: read again, as wide as it.
    const wider = PAINTED_SKIES.hang(SKY, 4096)
    await vi.advanceTimersByTimeAsync(300)
    expect(reads.widths.at(-1)).toBe(4096)
    wider()

    const entry = canvasEntryOf(SKY)
    markCanvasSaved(SKY, entry ? markOf(entry.history) : null)
    expect(PAINTED_SKIES.lightOf(SKY)).toBeUndefined()
    letGo()
    expect(widestHung(SKY)).toBeNull()
    stop()
    done()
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
