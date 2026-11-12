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
import { isHung, livePictureUrl, onLivePicture, PAINTED_SKIES } from '@/stores/livePictures'
import { useLogStore } from '@/stores/editor'
import { i18n } from '@/i18n/i18n'
import { fakeCanvasHost } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { startLivePictures } from './livePublisher'
import { modelImagePath } from '@/model/modelImage'
import { endModelImage, showModelImage } from './liveModelImages'

vi.mock('@/features/compile/sourceModels', () => ({
  cachesCompiledFrom: vi.fn(async () => ['Models/Crate/manifest.json']),
}))
vi.mock('./liveModelImages', () => ({
  followLoadedModels: vi.fn(),
  forgetLoadedModels: vi.fn(),
  showModelImage: vi.fn(async () => undefined),
  isShownLive: vi.fn(() => false),
  endModelImage: vi.fn(async () => undefined),
}))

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
    const reads = { light: 0, flatten: 0 }
    const stop = holdCanvasHost(
      entry.generation,
      fakeCanvasHost([], {
        // The engine's: the same light while nothing drawn changes.
        lightPicture: () => {
          reads.light += 1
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

    // A sky starts hanging it: what it was painted with shows there at once.
    const letGo = PAINTED_SKIES.hang(SKY)
    await vi.advanceTimersByTimeAsync(300)

    expect(isHung(SKY)).toBe(true)
    expect(PAINTED_SKIES.lightOf(SKY)).toBe(LIGHT)
    expect(reads).toEqual({ light: 1, flatten: 0 })
    expect(livePictureUrl(SKY)).toBeUndefined()
    expect(told).toEqual([SKY])

    // A step that draws nothing hands back the same light: nothing told.
    runCanvasCommand(SKY, renameLayer('layer-1', 'Dusk'))
    await vi.advanceTimersByTimeAsync(300)
    expect(told).toEqual([SKY])
    // A second sky hanging it reads nothing more: the light is the same.
    const read = reads.light
    const second = PAINTED_SKIES.hang(SKY)
    await vi.advanceTimersByTimeAsync(300)
    expect(reads.light).toBe(read)
    second()
    expect(isHung(SKY)).toBe(true)

    const entry = canvasEntryOf(SKY)
    markCanvasSaved(SKY, entry ? markOf(entry.history) : null)
    expect(PAINTED_SKIES.lightOf(SKY)).toBeUndefined()
    letGo()
    expect(isHung(SKY)).toBe(false)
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

describe("a model's image painted", () => {
  const CRATE = modelImagePath('Models/Crate.glb', 2, 'image/png')
  let releaseCrate = (): void => undefined

  beforeEach(() => {
    vi.mocked(showModelImage).mockClear()
    vi.mocked(endModelImage).mockClear()
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })),
    )
    holdCanvas(CRATE, DEFAULT_CANVAS, [])
    const entry = canvasEntryOf(CRATE)
    if (!entry) throw new Error('not held')
    releaseCrate = holdCanvasHost(
      entry.generation,
      fakeCanvasHost([], { flatten: async () => new Uint8Array([(drawn += 1)]) }),
    )
    markCanvasReady(entry.generation)
  })

  afterEach(() => {
    releaseCrate()
    forgetCanvas(CRATE)
    vi.unstubAllGlobals()
  })

  // Its file shows only once compiled: kept as painted once saved, until its tab closes.
  it('shows in the models compiled from its file until its tab closes, saved or not', async () => {
    runCanvasCommand(CRATE, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)

    expect(showModelImage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(showModelImage).mock.calls[0]?.slice(0, 3)).toEqual([
      CRATE,
      ['Models/Crate/manifest.json'],
      2,
    ])
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
      imageOrientation: 'none',
    })
    expect(livePictureUrl(CRATE)).toBeUndefined()

    const entry = canvasEntryOf(CRATE)
    markCanvasSaved(CRATE, entry ? markOf(entry.history) : null)
    expect(endModelImage).not.toHaveBeenCalled()

    // Undone past its save: shown as its tab draws it again.
    canvasSteps.undo(CRATE)
    await vi.advanceTimersByTimeAsync(300)
    expect(showModelImage).toHaveBeenCalledTimes(2)

    forgetCanvas(CRATE)
    expect(endModelImage).toHaveBeenCalledWith(CRATE)
  })

  it('shows a stroke saved at once, before its show came', async () => {
    runCanvasCommand(CRATE, setLayerOpacity('layer-1', 0.5))
    const entry = canvasEntryOf(CRATE)
    markCanvasSaved(CRATE, entry ? markOf(entry.history) : null)
    await vi.advanceTimersByTimeAsync(300)

    expect(showModelImage).toHaveBeenCalledTimes(1)
    expect(endModelImage).not.toHaveBeenCalled()
  })

  it('shows nothing of an image read reduced, which is saved beside the model', async () => {
    releaseCrate()
    forgetCanvas(CRATE)
    holdCanvas(CRATE, DEFAULT_CANVAS, [], { unsaved: true })
    const entry = canvasEntryOf(CRATE)
    if (!entry) throw new Error('not held')
    releaseCrate = holdCanvasHost(entry.generation, fakeCanvasHost([]))
    markCanvasReady(entry.generation)
    runCanvasCommand(CRATE, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)

    expect(showModelImage).not.toHaveBeenCalled()
  })

  it('shows nothing while opened and not painted', async () => {
    await vi.advanceTimersByTimeAsync(300)
    expect(showModelImage).not.toHaveBeenCalled()
    forgetCanvas(CRATE)
    expect(endModelImage).not.toHaveBeenCalled()
  })

  // A saved JPEG drops alpha: the live picture is the JPEG, as it will be written.
  it('shows a JPEG image as its save writes it, without alpha', async () => {
    const jpeg = modelImagePath('Models/Crate.glb', 3, 'image/jpeg')
    const asked: unknown[] = []
    holdCanvas(jpeg, DEFAULT_CANVAS, [])
    const entry = canvasEntryOf(jpeg)
    if (!entry) throw new Error('not held')
    const off = holdCanvasHost(
      entry.generation,
      fakeCanvasHost([], {
        flatten: async encoding => (asked.push(encoding), new Uint8Array([1])),
      }),
    )
    markCanvasReady(entry.generation)

    runCanvasCommand(jpeg, setLayerOpacity('layer-1', 0.5))
    await vi.advanceTimersByTimeAsync(300)

    expect(asked).toEqual([{ type: 'image/jpeg', quality: 0.9 }])
    expect(createImageBitmap).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'image/jpeg' }),
      expect.anything(),
    )
    off()
    forgetCanvas(jpeg)
  })
})
