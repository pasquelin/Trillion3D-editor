import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { layerById, type CanvasState, type Subpath } from '@/engines/canvas/canvasState'
import { outlineOnPage } from '@/engines/canvas/commands'
import { cornerAt, movedAnchors } from '@/engines/canvas/vectorPath'
import { canvasEntryOf, canvasSteps, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { decoder } from '@/vfs/types'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture, pictureHeader, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost, type CanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { IMAGE_KEYS } from './imageKeys'
import { refusalAt } from './imageMenus'
import { pathPort, slicePort } from './vectorPorts'

const SHEET = 'Sprites/Sheet.png'
const COIN = 'Sprites/Coin.png'

let calls: HostCalls = []
let releases: (() => void)[] = []

async function act(name: string, input: Record<string, unknown> = {}) {
  const result = await runAction(name, { path: SHEET, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const stack = (): CanvasState => {
  const state = canvasEntryOf(SHEET)?.state
  if (!state) throw new Error('not held')
  return state
}

const steps = () => canvasEntryOf(SHEET)?.history.past.length ?? 0
const called = (name: string) => calls.filter(call => call.name === name).map(call => call.args)

/** A square of corners, as an agent hands one. */
const square = (x: number, y: number, side: number) => ({
  anchors: [
    { x, y },
    { x: x + side, y },
    { x: x + side, y: y + side },
    { x, y: y + side },
  ],
  closed: true,
})

const asSubpath = (given: ReturnType<typeof square>): Subpath => ({
  anchors: given.anchors.map(cornerAt),
  closed: given.closed,
})

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({ [SHEET]: picture(64, 32), [COIN]: picture(128, 16) }),
    roles: {},
  })
  calls = []
  await ensurePicture(SHEET)
  const entry = canvasEntryOf(SHEET)
  if (!entry) throw new Error('not held')
  releases.push(holdCanvasHost(entry.generation, fakeCanvasHost(calls)))
  markCanvasReady(entry.generation)
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  forgetCanvas(SHEET)
  useCanvasViews.getState().forget(SHEET)
})

describe('vector paths by call', () => {
  it('adds a path, makes it active, and takes it away on one undo', async () => {
    const { pathId } = (await act('image.addPath', { subpaths: [square(0, 0, 10)] })) as {
      pathId: string
    }

    expect(stack().paths).toEqual([
      { id: pathId, name: 'Tracé 1', subpaths: [asSubpath(square(0, 0, 10))] },
    ])
    expect(((await act('image.get')) as { activePath: string }).activePath).toBe(pathId)
    expect(steps()).toBe(1)
    canvasSteps.undo(SHEET)
    expect(stack().paths).toEqual([])
  })

  it('reads handles as given, and calls a point with both of them smooth', async () => {
    await act('image.addPath', {
      subpaths: [
        {
          anchors: [
            { x: 0, y: 0, out: { x: 5, y: 0 } },
            { x: 10, y: 10, in: { x: 5, y: 10 }, out: { x: 15, y: 10 } },
          ],
        },
      ],
    })
    const [, second] = stack().paths[0]?.subpaths[0]?.anchors ?? []
    expect(second).toEqual({
      x: 10,
      y: 10,
      in: { x: 5, y: 10 },
      out: { x: 15, y: 10 },
      smooth: true,
    })
  })

  it('renames and redraws a path, one step, and nothing for what it already is', async () => {
    await act('image.addPath', { name: 'Outline', subpaths: [square(0, 0, 10)] })
    await act('image.setPath', { name: 'Outline' })
    expect(steps()).toBe(1)

    await act('image.setPath', { name: 'Edge', subpaths: [square(5, 5, 10)] })
    expect(stack().paths[0]).toMatchObject({
      name: 'Edge',
      subpaths: [asSubpath(square(5, 5, 10))],
    })
    expect(steps()).toBe(2)
  })

  it('names the paths there are when none is active', async () => {
    await expect(act('image.removePath')).rejects.toThrow(/No vector path is active.*none/)
    await act('image.addPath', { name: 'Kept' })
    await act('image.selectPath', { pathId: null })
    await expect(act('image.removePath')).rejects.toThrow(/Kept/)
  })

  it('deletes the active path as one step', async () => {
    await act('image.addPath', { subpaths: [square(0, 0, 10)] })
    await act('image.removePath')
    expect(stack().paths).toEqual([])
    expect(steps()).toBe(2)
  })
})

describe('anchors by call, and by Delete', () => {
  const pathOf = async () =>
    // `as`: what image.addPath hands back, the new path's id first.
    ((await act('image.addPath', { subpaths: [square(0, 0, 10)] })) as { pathId: string }).pathId
  const at = (index: number) => ({ subpath: 0, index })
  /** The tab's engine with `selection` as the pen's selected anchors. */
  const selecting = (selection: ReturnType<CanvasHost['penSelection']>) => {
    const entry = canvasEntryOf(SHEET)
    if (!entry) throw new Error('not held')
    const host = fakeCanvasHost(calls, { penSelection: () => selection })
    releases.push(holdCanvasHost(entry.generation, host))
  }

  it('deletes anchors it names, their neighbours joined, as one undo step', async () => {
    await pathOf()
    const before = steps()

    await act('image.removeAnchors', { anchors: [at(1), at(2)] })

    expect(stack().paths[0]?.subpaths).toEqual([
      {
        anchors: [cornerAt({ x: 0, y: 0 }), cornerAt({ x: 0, y: 10 })],
        closed: true,
      },
    ])
    expect(steps()).toBe(before + 1)
    canvasSteps.undo(SHEET)
    expect(stack().paths[0]?.subpaths).toEqual([asSubpath(square(0, 0, 10))])
  })

  it('takes a subpath left with fewer than two anchors away with them', async () => {
    await pathOf()

    await act('image.removeAnchors', { anchors: [at(0), at(1), at(2)] })

    expect(stack().paths[0]?.subpaths).toEqual([])
  })

  it('deletes the anchors the pen selected, which Delete then takes', async () => {
    const pathId = await pathOf()
    selecting({ target: { kind: 'path', id: pathId }, anchors: [at(3)] })

    expect(refusalAt(SHEET, 'removeAnchors')).toBeNull()
    const deletion = IMAGE_KEYS['scene.delete']
    expect(deletion && 'aims' in deletion ? deletion.aims?.(SHEET) : null).toBe(
      'image.removeAnchors',
    )
    await act('image.removeAnchors')

    expect(stack().paths[0]?.subpaths[0]?.anchors).toHaveLength(3)
  })

  it('is refused with no anchor selected, Delete then deleting the layer', async () => {
    await pathOf()

    await expect(act('image.removeAnchors')).rejects.toThrow(/No anchor of .* is selected/)
    const deletion = IMAGE_KEYS['scene.delete']
    expect(deletion && 'aims' in deletion ? deletion.aims?.(SHEET) : null).toBe('image.removeLayer')
    await expect(
      act('image.removeAnchors', { anchors: [{ subpath: 2, index: 0 }] }),
    ).rejects.toThrow(/no such anchor: its subpaths hold 0: 4/)
  })

  // What the pen edits with no path active: the active shape layer, which the shape just made is.
  it('edits the active shape layer’s outline when no path is active', async () => {
    // `as`: as image.addPath.
    const { layerId } = (await act('image.addShape', {
      shape: 'rectangle',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 20 },
      fill: '#ff0000',
      stroke: null,
    })) as { layerId: string }

    await act('image.removeAnchors', { anchors: [at(3)] })

    const shape = layerById(stack(), layerId)
    expect(shape?.kind === 'shape' ? shape.subpaths?.[0]?.anchors : []).toHaveLength(3)
  })

  it('moves anchors with their handles, a shape’s outline too, its live shape a path', async () => {
    await pathOf()
    await act('image.moveAnchors', { anchors: [at(0)], by: { x: -2, y: 3 } })
    expect(stack().paths[0]?.subpaths[0]?.anchors[0]).toMatchObject({ x: -2, y: 3 })

    // `as`: as image.addPath.
    const { layerId } = (await act('image.addShape', {
      shape: 'rectangle',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 20 },
      fill: '#ff0000',
      stroke: null,
    })) as { layerId: string }
    await act('image.moveAnchors', { layerId, anchors: [at(2)], by: { x: 5, y: 5 } })

    const shape = layerById(stack(), layerId)
    expect(shape).toMatchObject({ kind: 'shape', shape: 'path' })
    const corners = shape?.kind === 'shape' ? shape.subpaths?.[0]?.anchors : []
    // Laid from its box's corner, a pixel of room around it: 10, 10 is 1, 1 of its own.
    expect(corners?.map(({ x, y }) => [x, y])).toEqual([
      [1, 1],
      [11, 1],
      [16, 16],
      [1, 11],
    ])
  })
})

describe('a masked shape’s outline by call', () => {
  // Laid from a corner further out, its own space moves: the engine moves its linked mask back by
  // as much in the same step (`maskShifter`), and lays it back unmoved on its undo.
  it('moves the linked mask by as much as the corner goes out, and back on the undo', async () => {
    // `as`: as image.addPath.
    const { layerId } = (await act('image.addShape', {
      shape: 'rectangle',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 20 },
      fill: '#ff0000',
      stroke: null,
    })) as { layerId: string }
    await act('image.addMask', { layerId })

    // Its corner, 1, 1 of its own, pulled to -3.5, -1: its box, a pixel of room around, from -5, -2.
    const corner = { subpath: 0, index: 0 }
    await act('image.moveAnchors', { layerId, anchors: [corner], by: { x: -4.5, y: -2 } })
    const owner = expect.stringContaining(`layer:outline:${layerId}`)
    const [nought, out] = [
      { x: 0, y: 0 },
      { x: 5, y: 2 },
    ]
    // On the stack the step starts from.
    const state = expect.objectContaining({ layers: expect.any(Array) })
    expect(called('shiftMask')).toEqual([[state, layerId, { owner, from: nought, to: out }]])

    canvasSteps.undo(SHEET)
    expect(called('shiftMask')).toEqual([
      [state, layerId, { owner, from: nought, to: out }],
      [state, layerId, { owner, from: out, to: nought }],
    ])
  })
})

describe('a masked shape’s outline pulled with the pen', () => {
  // The drag's own gesture names its entry and what the engine keeps for it: a drag is one step
  // owning its mask's moves, the next drag another, an agent's call between them a third.
  it('makes each drag one step, owner of its mask’s moves, named after its gesture', async () => {
    // `as`: as image.addPath.
    const { layerId } = (await act('image.addShape', {
      shape: 'rectangle',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 20 },
      fill: '#ff0000',
      stroke: null,
    })) as { layerId: string }
    await act('image.addMask', { layerId })
    const port = pathPort(() => SHEET)
    const corner = { subpath: 0, index: 0 }
    const pulled = (dx: number) => {
      const shape = layerById(stack(), layerId)
      if (shape?.kind !== 'shape') throw new Error('no shape')
      return movedAnchors(outlineOnPage(stack(), shape), [corner], dx, 0)
    }
    const drag = (...moves: number[]) => {
      port.beginDrag()
      const from = pulled(0)
      for (const dx of moves) port.outline(layerId, movedAnchors(from, [corner], dx, 0))
      port.endDrag()
    }
    const before = steps()

    drag(-2, -4, -6)
    await act('image.moveAnchors', { layerId, anchors: [corner], by: { x: -2, y: 0 } })
    drag(-3)

    const entries = canvasEntryOf(SHEET)
      ?.history.past.slice(before)
      .map(entry => entry.id)
    expect(entries).toHaveLength(3)
    const owners = called('shiftMask').map(([, , move]) =>
      typeof move === 'object' && move !== null && 'owner' in move ? move.owner : null,
    )
    expect(owners).toEqual([entries?.[0], entries?.[0], entries?.[0], entries?.[1], entries?.[2]])
    expect(new Set(entries).size).toBe(3)
  })
})

describe('what a path is for', () => {
  beforeEach(async () => {
    await act('image.addPath', { subpaths: [square(4, 4, 20)] })
  })

  it('selects its inside, met with the selection as asked, and pushes no step', async () => {
    const before = steps()
    await act('image.pathToSelection')
    expect(selectionOf(useCanvasViews.getState(), SHEET)).toMatchObject({ kind: 'lasso' })

    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 64, height: 32 })
    await act('image.pathToSelection', { mode: 'subtract' })
    expect(selectionOf(useCanvasViews.getState(), SHEET)?.kind).toBe('raster')
    expect(steps()).toBe(before)
  })

  it('fills it on the active layer with the brush’s colour, or clears it', async () => {
    await act('image.fillPath')
    await act('image.fillPath', { color: 'transparent' })

    const [[layer, contours, color], [, , cleared]] = called('fillPath') as [
      string,
      { points: unknown[] }[],
      number | null,
    ][]
    expect(layer).toBe('layer-1')
    expect(contours[0]?.points).toHaveLength(4)
    expect(color).toBe(0x000000)
    expect(cleared).toBeNull()
  })

  it('strokes it with the brush along every subpath, a closed one back to its start', async () => {
    await act('image.strokePath', { size: 6, color: '#00ff00' })

    const [[runs, tool, brush, layer]] = called('strokeRuns') as [
      { x: number; y: number }[][],
      string,
      { size: number; color: number },
      string | null,
    ][]
    expect(runs[0]).toHaveLength(5)
    expect(runs[0]?.at(-1)).toEqual(runs[0]?.[0])
    expect(tool).toBe('brush')
    expect(brush).toMatchObject({ size: 6, color: 0x00ff00 })
    expect(layer).toBeNull()
  })

  // A call's points are bounded; a path the picture holds is stroked whole, as the menu strokes it:
  // past the picture's edge, and with more dabs than one call of points lays.
  it('strokes a stored path whole, however long and wherever it runs', async () => {
    // A zigzag of some 15,000 pixels: 60,000 dabs of a 1-pixel brush, most of them off the picture.
    const long = {
      anchors: [
        { x: -500, y: 16 },
        { x: 2500, y: 16 },
        { x: -500, y: 20 },
        { x: 2500, y: 20 },
        { x: -500, y: 24 },
        { x: 2500, y: 24 },
      ],
      closed: false,
    }
    await act('image.addPath', { subpaths: [long] })

    expect(refusalAt(SHEET, 'strokePath')).toBeNull()
    await act('image.strokePath', { size: 1 })
    expect(called('strokeRuns')).toHaveLength(1)
    await expect(act('image.paintStroke', { points: long.anchors, size: 1 })).rejects.toThrow(
      /outside/,
    )
  })

  it('refuses to fill a path that encloses nothing, saying why', async () => {
    await act('image.addPath', {
      subpaths: [
        {
          anchors: [
            { x: 0, y: 0 },
            { x: 9, y: 0 },
          ],
        },
      ],
    })
    await expect(act('image.fillPath')).rejects.toThrow(/encloses nothing/)
    expect(refusalAt(SHEET, 'fillPath')).toMatch(/n’entoure rien/)
    expect(refusalAt(SHEET, 'strokePath')).toBeNull()
  })

  it('makes it a shape layer named after it, filled with the brush’s colour, the path kept', async () => {
    const { layerId } = (await act('image.pathToShape')) as { layerId: string }
    const layer = layerById(stack(), layerId)

    expect(layer).toMatchObject({
      kind: 'shape',
      shape: 'path',
      name: 'Tracé 1',
      fill: 0x000000,
      stroke: null,
      transform: { x: 3, y: 3 },
    })
    // Its outline in its own space, from its box's corner, with room for a stroke.
    expect(layer?.kind === 'shape' && layer.subpaths?.[0]?.anchors[0]).toMatchObject({ x: 1, y: 1 })
    expect(stack().paths).toHaveLength(1)
  })

  it('sets words along it, moved and flipped like any caption', async () => {
    const { layerId } = (await act('image.addTextOnPath', {
      text: 'Coin',
      offset: 5,
      size: 12,
    })) as {
      layerId: string
    }
    expect(layerById(stack(), layerId)).toMatchObject({
      kind: 'text',
      text: 'Coin',
      size: 12,
      along: { offset: 5, side: 'above', subpath: asSubpath(square(4, 4, 20)) },
    })

    await act('image.setText', { layerId, offset: 9, side: 'below' })
    expect(layerById(stack(), layerId)).toMatchObject({ along: { offset: 9, side: 'below' } })
    await expect(act('image.setText', { layerId: 'layer-1', offset: 2 })).rejects.toThrow(
      /not a text layer/,
    )
  })

  // A picture of bytes holds no light past white: refused as image.addText refuses it.
  it('refuses an intensity along a path on a picture of bytes', async () => {
    await expect(act('image.addTextOnPath', { text: 'Coin', intensity: 1 })).rejects.toThrow(
      /holds bytes.*intensity/,
    )
  })

  it('ends the subpath the pen draws, refused when it draws none, the selection kept', async () => {
    let drawing = true
    const pen = fakeCanvasHost(calls, {
      penDrawing: () => drawing,
      endPenPath: () => {
        drawing = false
        return true
      },
    })
    releases.push(holdCanvasHost(canvasEntryOf(SHEET)?.generation ?? 0, pen))
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 8, height: 8 })

    await act('image.endSubpath')
    expect(drawing).toBe(false)
    expect(selectionOf(useCanvasViews.getState(), SHEET)).not.toBeNull()
    await expect(act('image.endSubpath')).rejects.toThrow('The pen draws no subpath')
  })
})

describe('placing a picture', () => {
  it('places a picture of the project as a layer named after it, and arms the move tool', async () => {
    const { layerId } = (await act('image.placeImage', { source: COIN })) as { layerId: string }

    expect(layerById(stack(), layerId)).toMatchObject({
      kind: 'pixel',
      name: 'Coin',
      source: COIN,
      transform: { x: 0, y: 0 },
    })
    expect(toolOf(useCanvasViews.getState(), SHEET).armed).toBe('move')
    expect(steps()).toBe(1)
  })

  it('lays its corner where asked, at its own size when it is not to fit', async () => {
    // 128 × 16 in a 64 × 32 picture: kept at its size, centred at -32, 8; its corner asked at 0, 0.
    const { layerId } = (await act('image.placeImage', {
      source: COIN,
      x: 0,
      y: 0,
      fit: false,
    })) as {
      layerId: string
    }
    expect(layerById(stack(), layerId)).toMatchObject({ fit: false, transform: { x: 32, y: -8 } })
  })

  it('lays a source past the largest side at the size it is decoded at, reduced to fit it', async () => {
    // 4096 × 512, decoded at 2048 × 256: centred at -992, -112 in the 64 × 32 picture.
    await useProjectStore.getState().fs?.write('Sprites/Wide.png', pictureHeader(4096, 512))
    const { layerId } = (await act('image.placeImage', {
      source: 'Sprites/Wide.png',
      x: 0,
      y: 0,
      fit: false,
    })) as {
      // as: image.placeImage answers the id of the layer it made
      layerId: string
    }
    expect(layerById(stack(), layerId)).toMatchObject({ fit: false, transform: { x: 992, y: 112 } })
  })

  it('refuses what is not a picture, and a picture that is not there', async () => {
    await expect(act('image.placeImage', { source: 'Scenes/Main.scene.json' })).rejects.toThrow(
      /not a picture/,
    )
    await expect(act('image.placeImage', { source: 'Sprites/Gone.png' })).rejects.toThrow(
      /No picture/,
    )
  })
})

describe('slices', () => {
  it('adds a slice in whole pixels inside the picture, unique by name, as one step', async () => {
    const { sliceId } = (await act('image.addSlice', { x: -4, y: 2.4, width: 20, height: 10 })) as {
      sliceId: string
    }
    expect(stack().slices).toEqual([
      { id: sliceId, name: 'Tranche 1', x: 0, y: 2, width: 16, height: 10 },
    ])
    await expect(
      act('image.addSlice', { x: 0, y: 0, width: 4, height: 4, name: 'Tranche 1' }),
    ).rejects.toThrow(/Another slice is named/)
    await expect(act('image.addSlice', { x: 100, y: 100, width: 4, height: 4 })).rejects.toThrow(
      /outside/,
    )
  })

  // « tranche 2 » and « Tranche 2 » are one file on a folder that ignores case: never proposed.
  it('names a new slice after none whose file it would write, by call and by hand', async () => {
    await act('image.addSlice', { x: 0, y: 0, width: 4, height: 4, name: 'tranche 2' })

    await act('image.addSlice', { x: 4, y: 0, width: 4, height: 4 })
    const port = slicePort(() => SHEET)
    port.write(port.create(), { x: 8, y: 0, width: 4, height: 4 })

    expect(stack().slices.map(slice => slice.name)).toEqual(['tranche 2', 'Tranche 3', 'Tranche 4'])
    await expect(act('image.exportSlices')).resolves.toBeDefined()
  })

  it('sets the active slice, and deletes it', async () => {
    await act('image.addSlice', { x: 0, y: 0, width: 8, height: 8, name: 'coin' })
    await act('image.setSlice', { width: 16, name: 'gem' })
    expect(stack().slices[0]).toMatchObject({ name: 'gem', width: 16, height: 8 })
    // Moved past the edge, it keeps its size, carried back inside the 64 × 32 picture.
    await act('image.setSlice', { x: 60 })
    expect(stack().slices[0]).toMatchObject({ x: 48, width: 16 })

    await act('image.removeSlice')
    expect(stack().slices).toEqual([])
    expect(refusalAt(SHEET, 'removeSlice')).not.toBeNull()
  })

  it('exports each slice as its own PNG beside the picture, with the atlas that names them', async () => {
    await expect(act('image.exportSlices')).rejects.toThrow(/no slice/)
    await act('image.addSlice', { x: 0, y: 0, width: 16, height: 16, name: 'coin' })
    await act('image.addSlice', { x: 16, y: 0, width: 16, height: 8, name: 'gem' })

    const { atlas, files } = (await act('image.exportSlices')) as { atlas: string; files: string[] }

    expect(files).toEqual(['Sprites/Sheet-coin.png', 'Sprites/Sheet-gem.png'])
    expect(called('flattenRegion')).toEqual([[stack().slices[0]], [stack().slices[1]]])
    const fs = useProjectStore.getState().fs
    if (!fs) throw new Error('no project')
    expect(JSON.parse(decoder.decode(await fs.read(atlas)))).toEqual({
      image: SHEET,
      width: 64,
      height: 32,
      slices: {
        coin: { x: 0, y: 0, width: 16, height: 16, file: 'Sheet-coin.png' },
        gem: { x: 16, y: 0, width: 16, height: 8, file: 'Sheet-gem.png' },
      },
    })
    expect(atlas).toBe('Sprites/Sheet.slices.json')
  })

  it('writes them into a folder when asked', async () => {
    await act('image.addSlice', { x: 0, y: 0, width: 16, height: 16, name: 'coin' })
    const { files } = (await act('image.exportSlices', { folder: 'Sprites/Cut' })) as {
      files: string[]
    }
    expect(files).toEqual(['Sprites/Cut/Sheet-coin.png'])
  })

  it('reports paths and slices as image.get reads them', async () => {
    await act('image.addSlice', { x: 0, y: 0, width: 16, height: 16, name: 'coin' })
    const read = (await act('image.get')) as {
      slices: unknown[]
      activeSlice: string
      paths: unknown[]
    }
    expect(read.slices).toHaveLength(1)
    expect(read.activeSlice).toBe(stack().slices[0]?.id)
    expect(read.paths).toEqual([])
  })
})
