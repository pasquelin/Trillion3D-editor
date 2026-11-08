// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasEngine, LayerPixels } from '@/engines/canvas/CanvasEngine'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
} from '@/engines/canvas/canvasState'
import {
  armCanvasLayer,
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  moveCanvas,
} from '@/stores/canvases'
import { cropFrameOf, useCanvasViews } from '@/stores/canvasViews'
import { canvasHost } from './canvasHosts'
import { attachEngine } from './imageEngines'
import { movePicture } from './imageFiles'

type EngineOptions = ConstructorParameters<typeof CanvasEngine>[0]

/** The engine as the registry drives it: where it was shown, what it was handed, whether it went. */
const { built, FakeEngine } = vi.hoisted(() => {
  class FakeEngine {
    hosts: HTMLElement[] = []
    restored: string[] = []
    disposed = false
    constructor(readonly options: EngineOptions) {
      built.push(this)
    }
    apply(): void {}
    async mount(host: HTMLElement): Promise<void> {
      this.hosts.push(host)
    }
    rehost(host: HTMLElement): void {
      if (this.hosts.at(-1) !== host) this.hosts.push(host)
    }
    async restoreSnapshot(pixels: LayerPixels): Promise<void> {
      this.restored.push(pixels.layerId)
    }
    dispose(): void {
      this.disposed = true
    }
  }
  const built: FakeEngine[] = []
  return { built, FakeEngine }
})

vi.mock('@/engines/canvas/CanvasEngine', () => ({ CanvasEngine: FakeEngine }))

const WALL = 'Textures/Wall.png'
const BRICK = 'Textures/Brick.png'
const PIXELS: LayerPixels[] = [{ layerId: 'layer-1', mask: false, data: new Uint8Array([1]) }]

const settled = () => new Promise(resolve => setTimeout(resolve, 0))

afterEach(() => {
  forgetCanvas(WALL)
  forgetCanvas(BRICK)
  built.length = 0
})

describe('the engines of the pictures held', () => {
  it('builds one per reading of a file, pours its pixels in, then lets the bytes go', async () => {
    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    const element = document.createElement('div')

    attachEngine(WALL, element)
    attachEngine(WALL, element)
    await settled()

    expect(built).toHaveLength(1)
    expect(built[0]?.restored).toEqual(['layer-1'])
    expect(canvasEntryOf(WALL)).toMatchObject({ ready: true, pixels: [] })
  })

  it('pours in no stored copy of a caption or a shape: they are drawn from their state', async () => {
    const caption = textLayer('caption', 'Bonjour', { x: 0, y: 400 })
    const star = shapeLayer(
      'star',
      'Star',
      { x: 0, y: 0 },
      {
        shape: 'star',
        from: { x: 0, y: 0 },
        to: { x: 10, y: 10 },
        sides: 5,
        fill: 0,
        stroke: null,
      },
    )
    const state = { ...DEFAULT_CANVAS, layers: [...DEFAULT_CANVAS.layers, caption, star] }
    const stored = (layerId: string, mask = false): LayerPixels => ({
      layerId,
      mask,
      data: new Uint8Array([1]),
    })
    holdCanvas(WALL, state, [
      stored('layer-1'),
      stored('caption'),
      stored('star'),
      stored('star', true),
    ])

    attachEngine(WALL, document.createElement('div'))
    await settled()

    expect(built[0]?.restored).toEqual(['layer-1', 'star'])
  })

  it('moves the same engine into the tab laid down again under a moved file', async () => {
    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    const first = document.createElement('div')
    const second = document.createElement('div')
    attachEngine(WALL, first)
    await settled()

    moveCanvas(WALL, BRICK)
    attachEngine(BRICK, second)

    expect(built).toHaveLength(1)
    expect(built[0]?.hosts).toEqual([first, second])
    expect(built[0]?.disposed).toBe(false)
    expect(canvasHost(BRICK)).toBe(built[0])
  })

  it('lets the engine go with its picture', async () => {
    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    attachEngine(WALL, document.createElement('div'))
    await settled()

    forgetCanvas(WALL)

    expect(built[0]?.disposed).toBe(true)
    expect(canvasHost(WALL)).toBeNull()
  })

  it('builds another when the file is read again, and lets the old one go', async () => {
    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    const element = document.createElement('div')
    attachEngine(WALL, element)
    await settled()

    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    attachEngine(WALL, element)

    expect(built).toHaveLength(2)
    expect(built[0]?.disposed).toBe(true)
    expect(built[1]?.disposed).toBe(false)
  })

  // The frame is the session's, as the marquee is: an engine built afresh is handed it back.
  it('keeps the crop frame an engine told through a move and a reading replaced', async () => {
    holdCanvas(WALL, DEFAULT_CANVAS, PIXELS)
    attachEngine(WALL, document.createElement('div'))
    await settled()
    const frame = { x: 1, y: 2, width: 3, height: 4 }
    built[0]?.options.onCropFrame(frame)
    const framed = (path: string) => cropFrameOf(useCanvasViews.getState(), path)

    movePicture(WALL, BRICK)
    expect(framed(BRICK)).toBe(frame)

    holdCanvas(BRICK, DEFAULT_CANVAS, PIXELS)
    expect(framed(BRICK)).toBe(frame)
    useCanvasViews.getState().forget(BRICK)
  })

  // Image editors add a new layer above the one armed: by hand on the canvas as by call.
  it('lands a caption or a shape made on the canvas above the active layer', async () => {
    const two: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [...DEFAULT_CANVAS.layers, pixelLayer('ink', 'Ink')],
      activeLayerId: 'layer-1',
    }
    holdCanvas(WALL, two, PIXELS)
    attachEngine(WALL, document.createElement('div'))
    await settled()
    const options = built[0]?.options
    const kinds = () => canvasEntryOf(WALL)?.state.layers.map(layer => layer.kind) ?? []

    options?.onText({ at: { x: 1, y: 2 }, box: null })
    expect(kinds()).toEqual(['pixel', 'text', 'pixel'])

    armCanvasLayer(WALL, 'layer-1')
    options?.onShape(
      { x: 0, y: 0 },
      {
        shape: 'line',
        from: { x: 0, y: 0 },
        to: { x: 4, y: 4 },
        sides: 5,
        fill: null,
        stroke: null,
      },
    )
    expect(kinds()).toEqual(['pixel', 'shape', 'text', 'pixel'])
  })
})
