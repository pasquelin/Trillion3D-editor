// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { encodePng } from '@shared/domain/png'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { PICTURE_FILTERS } from '@/engines/canvas/pictureFilter'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { cropFrameOf, filteringOf, selectionOf, useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { rememberFilter, useFilterMemory } from './filterMemory'
import { FILTER_SETTINGS, SETTABLE_FILTERS } from './filterSettings'
import { ensurePicture } from './imageFiles'

/**
 * The Filter menu as an agent drives it, against an engine double: what each call asks of the
 * engine, the settings it fills in, what it remembers, where it is refused — and a filter set as a
 * person sets it, shown at the next frame, then applied, let go, or ended by what moves under it.
 */

const WALL = 'Textures/Wall.png'

/** A picture of `width` × `height`, every pixel red. */
function picture(width: number, height: number): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let at = 0; at < pixels.length; at += 4) pixels.set([255, 0, 0, 255], at)
  return new Uint8Array(encodePng({ width, height, pixels }))
}

let calls: HostCalls = []
let releases: (() => void)[] = []

async function act(name: string, input: Record<string, unknown> = {}) {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const filtered = () => calls.filter(call => call.name === 'filterLayer').map(call => call.args)

const previews = () => calls.filter(call => call.name === 'previewFilter').map(call => call.args)

const ended = () => calls.filter(call => call.name === 'endFilterPreview').length

/** The next frame, where the canvas shows what the filter being set looks like now. */
const frame = () => new Promise(resolve => requestAnimationFrame(resolve))

const pending = () => filteringOf(useCanvasViews.getState(), WALL)

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture(8, 4) }), roles: {} })
  useFilterMemory.setState({ last: null, settings: {} })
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

describe('a filter applied by call', () => {
  it('runs on the active layer’s pixels, the settings left out at their defaults', async () => {
    await act('image.applyFilter', { filter: 'gaussianBlur' })
    await act('image.applyFilter', { filter: 'unsharpMask', amount: 200 })
    await act('image.applyFilter', { filter: 'sharpen' })

    expect(filtered()).toEqual([
      ['layer-1', { filter: 'gaussianBlur', radius: 2 }, 'pixels'],
      ['layer-1', { filter: 'unsharpMask', amount: 200, radius: 1, threshold: 0 }, 'pixels'],
      ['layer-1', { filter: 'sharpen' }, 'pixels'],
    ])
  })

  // What makes a texture tileable: its seams brought to the middle, where they can be painted out.
  it('offsets by half the picture by default, wrapping round', async () => {
    await act('image.applyFilter', { filter: 'offset' })

    expect(filtered()).toEqual([
      ['layer-1', { filter: 'offset', horizontal: 4, vertical: 2, edges: 'wrap' }, 'pixels'],
    ])
  })

  it('lays clouds between the tab’s two colours, or the ones it is given', async () => {
    await act('image.setColors', { foreground: '#ff0000', background: '#0000ff' })

    await act('image.applyFilter', { filter: 'clouds', seed: 9 })
    await act('image.applyFilter', { filter: 'clouds', background: '#00ff00' })

    expect(filtered().map(([, filter]) => filter)).toEqual([
      { filter: 'clouds', seed: 9, foreground: 0xff0000, background: 0x0000ff },
      { filter: 'clouds', seed: 1, foreground: 0xff0000, background: 0x00ff00 },
    ])
  })

  it('refuses a setting the filter does not read, or out of its own range', async () => {
    await expect(act('image.applyFilter', { filter: 'gaussianBlur', amount: 5 })).rejects.toThrow(
      'gaussianBlur reads radius, not amount',
    )
    // 20 is a box blur's radius, not a median's.
    await expect(act('image.applyFilter', { filter: 'median', radius: 20 })).rejects.toThrow(
      'median’s radius goes from 1 to 10, not 20',
    )
    await expect(
      act('image.applyFilter', { filter: 'emboss', foreground: '#ff0000' }),
    ).rejects.toThrow('emboss reads no colour')
    expect(filtered()).toEqual([])
  })

  it('refuses where a stroke is refused, saying what to do first', async () => {
    await act('image.setLayer', { locked: { pixels: true } })

    await expect(act('image.applyFilter', { filter: 'findEdges' })).rejects.toThrow(
      /pixels are locked: unlock them/,
    )
    expect(filtered()).toEqual([])
  })

  // The engine draws nothing with a program that does not link: the call must not answer ok.
  it('fails, changing nothing, where the filter’s shaders do not compile', async () => {
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    releases.push(
      holdCanvasHost(
        entry.generation,
        fakeCanvasHost(calls, {
          filterLayer: (...args) => {
            calls.push({ name: 'filterLayer', args })
            return 'filterBroken'
          },
        }),
      ),
    )

    await expect(act('image.applyFilter', { filter: 'emboss' })).rejects.toThrow(
      'was left as it was: this filter’s shaders did not compile on this GPU',
    )
    expect(useFilterMemory.getState().last).toBeNull()
  })

  it('runs on the mask while the tab paints it, where a normal map is refused', async () => {
    await act('image.addMask')
    await act('image.setTool', { mask: true })

    await act('image.applyFilter', { filter: 'median' })
    await expect(act('image.applyFilter', { filter: 'normalMap' })).rejects.toThrow(
      /a normal map reads a layer’s colours as height/,
    )
    // Named, the layer's pixels, as a stroke by call: a normal map is made there.
    await act('image.applyFilter', { filter: 'normalMap', layerId: 'layer-1' })

    expect(
      filtered().map(([layerId, filter, surface]) => [
        layerId,
        (filter as { filter: string }).filter,
        surface,
      ]),
    ).toEqual([
      ['layer-1', 'median', 'mask'],
      ['layer-1', 'normalMap', 'pixels'],
    ])
  })

  it('names each setting with the filters that read it, their ranges and defaults', () => {
    const input = actionNamed('image.applyFilter')?.input
    if (!(input instanceof z.ZodObject)) throw new Error('no object schema')
    const said = (name: string) => input.shape[name]?.description ?? ''

    expect(said('radius')).toContain('gaussianBlur 0.1 to 250, default 2')
    expect(said('radius')).toContain('median 1 to 10, default 1')
    expect(said('horizontal')).toContain('default half the picture')
    expect(said('filter')).toContain('normalMap (strength, blur, invert, wrap)')
    for (const filter of PICTURE_FILTERS)
      for (const { name } of FILTER_SETTINGS[filter]) expect(said(name), name).toContain(filter)
  })
})

describe('the last filter', () => {
  it('is refused until a filter has been applied', async () => {
    await expect(act('image.repeatFilter')).rejects.toThrow('No filter has been applied yet')
  })

  it('applies the last filter again, with the settings it was applied with', async () => {
    await act('image.applyFilter', { filter: 'motionBlur', angle: 45 })

    await act('image.repeatFilter')

    const [first, again] = filtered()
    expect(again).toEqual(first)
    expect(useFilterMemory.getState().last).toEqual({
      filter: 'motionBlur',
      settings: { angle: 45, distance: 10 },
    })
  })

  it('remembers nothing a refusal stopped', async () => {
    await act('image.setLayer', { locked: { pixels: true } })
    await expect(act('image.applyFilter', { filter: 'mosaic' })).rejects.toThrow()

    expect(useFilterMemory.getState().last).toBeNull()
  })
})

describe('a filter set as a person sets it', () => {
  it('starts on its last settings, shows them at the next frame, and writes nothing', async () => {
    rememberFilter({ filter: 'gaussianBlur', settings: { radius: 7 } })

    const report = await act('image.showFilter', { filter: 'gaussianBlur' })

    expect(report).toMatchObject({
      filtering: { filter: 'gaussianBlur', settings: { radius: 7 } },
    })
    await frame()
    expect(previews()).toEqual([['layer-1', { filter: 'gaussianBlur', radius: 7 }, 'pixels']])
    expect(filtered()).toEqual([])
  })

  it('changes a setting at a time, shown again, and refuses what the filter does not read', async () => {
    await act('image.showFilter', { filter: 'unsharpMask' })

    await act('image.setFilter', { amount: 250 })
    await act('image.setFilter', { threshold: 4 })
    await frame()

    expect(pending()?.settings).toEqual({ amount: 250, radius: 1, threshold: 4 })
    expect(previews().at(-1)).toEqual([
      'layer-1',
      { filter: 'unsharpMask', amount: 250, radius: 1, threshold: 4 },
      'pixels',
    ])
    await expect(act('image.setFilter', { cell: 4 })).rejects.toThrow('unsharpMask reads amount')
    // 300 is a box blur's radius, not an unsharp mask's.
    await expect(act('image.setFilter', { radius: 300 })).rejects.toThrow(
      'unsharpMask’s radius goes from 0.1 to 250, not 300',
    )
  })

  it('is applied as it is set by image.applyFilter without a filter, once, and ends', async () => {
    await act('image.showFilter', { filter: 'motionBlur' })
    await act('image.setFilter', { angle: 30 })

    await act('image.applyFilter')

    expect(filtered()).toEqual([
      ['layer-1', { filter: 'motionBlur', angle: 30, distance: 10 }, 'pixels'],
    ])
    expect(pending()).toBeNull()
    expect(useFilterMemory.getState().last).toEqual({
      filter: 'motionBlur',
      settings: { angle: 30, distance: 10 },
    })
    await expect(act('image.applyFilter')).rejects.toThrow('No filter is being set')
  })

  it('takes nothing beside it when applied: its settings are set, not given', async () => {
    await act('image.showFilter', { filter: 'mosaic' })

    await expect(act('image.applyFilter', { cell: 4 })).rejects.toThrow('image.setFilter')
    expect(filtered()).toEqual([])
  })

  it('is let go by image.cancelFilter, the layer shown as it is, nothing written', async () => {
    await act('image.showFilter', { filter: 'emboss' })
    await frame()

    await act('image.cancelFilter')
    await frame()

    expect(pending()).toBeNull()
    expect(ended()).toBe(1)
    expect(filtered()).toEqual([])
    await expect(act('image.cancelFilter')).rejects.toThrow('No filter is being set')
  })

  // Esc is Deselect's key: it takes off what is on top first, and the selection the filter is cut
  // to stays for the next one.
  it('is let go by Deselect, which keeps the selection for a second press', async () => {
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 4, height: 2 })
    await act('image.showFilter', { filter: 'median' })

    await act('image.deselect')
    expect(pending()).toBeNull()
    expect(selectionOf(useCanvasViews.getState(), WALL)).not.toBeNull()

    await act('image.deselect')
    expect(selectionOf(useCanvasViews.getState(), WALL)).toBeNull()
  })

  it('is let go, never applied, by another tool, the mask, or an edit of the picture', async () => {
    const letsGo = async (input: Record<string, unknown>, name = 'image.setTool') => {
      await act('image.showFilter', { filter: 'boxBlur' })
      await act(name, input)
      expect(pending(), JSON.stringify(input)).toBeNull()
    }

    await letsGo({ tool: 'brush' })
    await act('image.addMask')
    await letsGo({ mask: true })
    await letsGo({ mask: false })
    await letsGo({ opacity: 0.5 }, 'image.setLayer')
    expect(filtered()).toEqual([])
  })

  it('keeps going while only the brush, the colours or the selection change', async () => {
    await act('image.showFilter', { filter: 'clouds' })
    await frame()

    await act('image.setTool', { size: 40 })
    await act('image.setColors', { foreground: '#00ff00' })
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 2, height: 2 })
    await frame()

    expect(pending()?.filter).toBe('clouds')
    expect(previews().at(-1)?.[1]).toMatchObject({ filter: 'clouds', foreground: 0x00ff00 })
  })

  it('replaces the one being set, and takes off a crop frame: ⏎ answers one', async () => {
    useCanvasViews.getState().setCropFrame(WALL, { x: 0, y: 0, width: 2, height: 2 })
    await act('image.showFilter', { filter: 'gaussianBlur' })
    expect(cropFrameOf(useCanvasViews.getState(), WALL)).toBeNull()

    await act('image.showFilter', { filter: 'addNoise' })
    await frame()

    expect(pending()?.filter).toBe('addNoise')
    expect(previews().map(([, filter]) => (filter as { filter: string }).filter)).toEqual([
      'addNoise',
    ])
  })

  it('is offered only to the filters with settings, and refused where the filter is', async () => {
    expect(SETTABLE_FILTERS).not.toContain('sharpen')
    await expect(act('image.showFilter', { filter: 'sharpen' })).rejects.toThrow()

    await act('image.setLayer', { locked: { pixels: true } })
    await expect(act('image.showFilter', { filter: 'emboss' })).rejects.toThrow(/pixels are locked/)
    expect(pending()).toBeNull()
  })
})
