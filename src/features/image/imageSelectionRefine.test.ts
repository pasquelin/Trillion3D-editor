import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { registerActions, runAction } from '@/core/actions/registry'
import type { RasterSelection } from '@/engines/canvas/canvasSelection'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { selectionOf, useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost, type CanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { refusalAt } from './imageMenus'

/**
 * Image › Modify the selection, Grow and Similar, the quick selection, the wand's new options and
 * the gradient's kinds, as agents drive them — against an engine double.
 */

const WALL = 'Textures/Wall.png'

/** A 40 × 20 picture, every pixel red. */
function picture(): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(40 * 20 * 4)
  for (let at = 0; at < pixels.length; at += 4) pixels.set([255, 0, 0, 255], at)
  return new Uint8Array(encodePng({ width: 40, height: 20, pixels }))
}

let calls: HostCalls = []
let releases: (() => void)[] = []

async function act(name: string, input: Record<string, unknown> = {}) {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const called = (name: string) => calls.filter(call => call.name === name).map(call => call.args)
const selection = () => selectionOf(useCanvasViews.getState(), WALL)

/** The tab's engine swapped for one answering what `over` lays over the double. */
function engineAnswering(over: Partial<CanvasHost>): void {
  const held = canvasEntryOf(WALL)
  if (!held) throw new Error('not held')
  releases.push(holdCanvasHost(held.generation, fakeCanvasHost(calls, over)))
}

/** What the double's engine answers a grow or a quick selection with: the left half. */
const LEFT: RasterSelection = {
  kind: 'raster',
  bounds: { x: 0, y: 0, width: 20, height: 20 },
  width: 20,
  height: 20,
  alpha: new Uint8Array(400).fill(255),
}

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture() }), roles: {} })
  calls = []
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  releases.push(holdCanvasHost(entry.generation, fakeCanvasHost(calls)))
  markCanvasReady(entry.generation)
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
})

describe('modifying the selection', () => {
  it('feathers it by the tab’s radius, softly, and says so', async () => {
    await act('image.select', { shape: 'rectangle', x: 10, y: 5, width: 20, height: 10 })

    const answer = await act('image.modifySelection', { how: 'feather' })

    expect(answer).toMatchObject({ softSelection: true, modifyBy: 4 })
    expect(selection()?.kind).toBe('raster')
    expect((answer as { selection: { x: number } }).selection.x).toBeLessThan(10)
  })

  it('expands it by the radius given, or the one the tab holds', async () => {
    await act('image.select', { shape: 'rectangle', x: 10, y: 5, width: 20, height: 10 })
    await act('image.setTool', { modifyBy: 2 })

    const bySetting = await act('image.modifySelection', { how: 'expand' })
    const byCall = await act('image.modifySelection', { how: 'contract', by: 3 })

    expect(bySetting).toMatchObject({ selection: { x: 8, y: 3, width: 24, height: 14 } })
    expect(byCall).toMatchObject({ selection: { x: 11, y: 6, width: 18, height: 8 } })
  })

  it('leaves nothing selected when a contraction swallows it', async () => {
    await act('image.select', { shape: 'rectangle', x: 10, y: 5, width: 4, height: 4 })

    expect(await act('image.modifySelection', { how: 'contract', by: 3 })).toMatchObject({
      selection: null,
    })
  })

  it('is refused, and its menu rows greyed, with nothing selected', async () => {
    await expect(act('image.modifySelection', { how: 'smooth' })).rejects.toThrow(
      /Nothing is selected/,
    )
    expect(refusalAt(WALL, 'modifySelection')).not.toBeNull()
    expect(refusalAt(WALL, 'growSelection')).not.toBeNull()

    await act('image.selectAll')
    expect(refusalAt(WALL, 'modifySelection')).toBeNull()
    expect(refusalAt(WALL, 'growSelection')).toBeNull()
  })
})

describe('growing the selection by colour', () => {
  it('asks the engine for the like neighbours, at the tab’s wand, or every like pixel', async () => {
    engineAnswering({
      grownRegion: (...args) => {
        calls.push({ name: 'grownRegion', args })
        return LEFT
      },
    })
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 2, height: 2 })
    await act('image.setTool', { tolerance: 12, sampleAll: true })

    const grown = await act('image.growSelection')
    await act('image.growSelection', { contiguous: false, tolerance: 40 })

    expect(grown).toMatchObject({ selection: { x: 0, y: 0, width: 20, height: 20 } })
    const [first, second] = called('grownRegion')
    expect(first?.[2]).toEqual({
      tolerance: 12,
      contiguous: true,
      antiAlias: true,
      sampleAll: true,
    })
    expect(second?.[2]).toMatchObject({ tolerance: 40, contiguous: false })
  })

  it('names the layer it could not read', async () => {
    engineAnswering({ grownRegion: () => 'readNoPixels' })
    await act('image.selectAll')

    await expect(act('image.growSelection')).rejects.toThrow(/no pixels of its own/)
  })
})

describe('the quick selection by call', () => {
  it('strokes from the selection there, with the tab’s brush and sampling unless told', async () => {
    engineAnswering({
      quickRegion: (...args) => {
        calls.push({ name: 'quickRegion', args })
        return LEFT
      },
    })
    await act('image.setTool', { size: 12 })
    const points = [
      { x: 2, y: 2 },
      { x: 8, y: 4 },
    ]

    const answer = await act('image.quickSelect', { points })
    await act('image.quickSelect', { points, size: 4, mode: 'subtract', sampleAll: true })

    expect(answer).toMatchObject({ selection: { x: 0, y: 0, width: 20, height: 20 } })
    expect(called('quickRegion')).toEqual([
      ['layer-1', null, points, { size: 12, mode: 'add', sampleAll: false }],
      ['layer-1', LEFT, points, { size: 4, mode: 'subtract', sampleAll: true }],
    ])
  })

  it('arms its tool on the region group’s key', async () => {
    const answer = await act('image.setTool', { tool: 'selectQuick' })

    expect(answer).toMatchObject({ tool: 'selectQuick' })
  })
})

describe('the wand’s and the gradient’s options', () => {
  it('arms them on the tab and reads them back', async () => {
    const answer = await act('image.setTool', {
      antiAlias: false,
      sampleAll: true,
      gradient: 'diamond',
      reverse: true,
    })

    expect(answer).toMatchObject({
      antiAlias: false,
      sampleAll: true,
      gradient: { kind: 'diamond', reverse: true },
    })
  })

  it('lays the tab’s kind of gradient, its colours swapped when reversed', async () => {
    await act('image.setColors', { foreground: '#ff0000', background: '#0000ff' })
    await act('image.setTool', { gradient: 'radial', reverse: true })
    const line = { from: { x: 0, y: 0 }, to: { x: 8, y: 4 } }

    await act('image.gradient', line)
    await act('image.gradient', { ...line, kind: 'angle', reverse: false })

    expect(called('gradientLayer')).toEqual([
      [
        'layer-1',
        { ...line, kind: 'radial' },
        { from: 0x0000ff, to: 0xff0000, opacity: 1 },
        'pixels',
      ],
      [
        'layer-1',
        { ...line, kind: 'angle' },
        { from: 0xff0000, to: 0x0000ff, opacity: 1 },
        'pixels',
      ],
    ])
  })

  it('selects by colour with the wand’s anti-aliasing and sampling, as given or held', async () => {
    engineAnswering({
      wandRegion: (...args) => {
        calls.push({ name: 'wandRegion', args })
        return LEFT
      },
    })
    await act('image.setTool', { antiAlias: false })

    await act('image.selectColor', { x: 1, y: 1, sampleAll: true })

    expect(called('wandRegion')[0]?.[2]).toEqual({
      tolerance: 32,
      contiguous: true,
      antiAlias: false,
      sampleAll: true,
    })
  })
})
