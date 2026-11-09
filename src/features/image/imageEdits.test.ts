import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { inEditGesture, newEditGesture } from '@/core/gesture'
import { composed, type Command } from '@/core/history'
import {
  allLayers,
  folded,
  layerById,
  PARAGRAPH_BOX,
  parentIdOf,
  type AdjustmentKind,
  type CanvasState,
} from '@/engines/canvas/canvasState'
import { adjustmentLayer } from '@/engines/canvas/canvas-fixtures'
import type { RasterSelection } from '@/engines/canvas/canvasSelection'
import {
  addGuide,
  addLayer,
  renameLayer,
  setLayerText,
  setLayerTransform,
} from '@/engines/canvas/commands'
import { applyTo, placementOf } from '@/engines/canvas/layerSpace'
import type { Point } from '@/engines/core/geometry'
import {
  canvasEntryOf,
  canvasSteps,
  forgetCanvas,
  markCanvasReady,
  runCanvasCommand,
} from '@/stores/canvases'
import { selectionOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { useLogStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture, type HostCalls } from './canvasHost-fixtures'
import { holdCanvasHost, type CanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { refusalAt, removalOf } from './imageMenus'
import { layerPort } from './layerPort'
import { drawsPlain } from './layerRules'
import { i18n } from '@/i18n/i18n'

const WALL = 'Textures/Wall.png'

let calls: HostCalls = []
let releases: (() => void)[] = []

/** Runs an image action on the wall; its answer, or the refusal it throws. */
async function act(name: string, input: Record<string, unknown> = {}, gesture?: number) {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp', gesture)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const stack = (): CanvasState => {
  const state = canvasEntryOf(WALL)?.state
  if (!state) throw new Error('not held')
  return state
}

const names = () => stack().layers.map(layer => layer.name)

/**
 * An adjustment layer of the old kind laid over the active layer and armed, as a picture saved
 * before adjustments belonged to a layer holds one — nothing in the editor makes one any more.
 */
function oldAdjustmentLayer(kind: AdjustmentKind): string {
  const id = `old-${kind}`
  runCanvasCommand(WALL, addLayer(adjustmentLayer(id, kind, kind)))
  return id
}
const steps = () => canvasEntryOf(WALL)?.history.past.length ?? 0
const called = (name: string) => calls.filter(call => call.name === name).map(call => call.args)

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture(8, 4) }), roles: {} })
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

describe('the layers of a picture', () => {
  it('folds a group and opens it again, says so, and pushes no step', async () => {
    await act('image.addLayer', { name: 'Ink' })
    const { layerId } = (await act('image.groupLayers')) as { layerId: string }
    const before = steps()
    const folded = async () =>
      ((await act('image.get')) as { layers: { id: string; collapsed?: boolean }[] }).layers.find(
        layer => layer.id === layerId,
      )?.collapsed

    await act('image.foldLayer', { layerId, collapsed: true })
    expect(await folded()).toBe(true)
    await act('image.foldLayer', { layerId, collapsed: false })
    expect(await folded()).toBe(false)
    expect(steps()).toBe(before)
    await expect(act('image.foldLayer', { layerId: 'layer-1', collapsed: true })).rejects.toThrow(
      'Wall has nothing to fold',
    )
  })

  // The Layers panel's Fold all: every group at once, a layer with nothing under it left alone.
  it('folds every group at once with all, and opens them all again', async () => {
    await act('image.addLayer', { name: 'Ink' })
    await act('image.groupLayers')
    await act('image.addLayer', { name: 'Paint' })
    await act('image.groupLayers')
    const before = steps()
    const groups = () =>
      allLayers(stack().layers)
        .filter(layer => layer.kind === 'group')
        .map(folded)

    await act('image.foldLayer', { all: true, collapsed: true })
    expect(groups()).toEqual([true, true])
    await act('image.foldLayer', { all: true, collapsed: false })
    expect(groups()).toEqual([false, false])
    expect(steps()).toBe(before)
    // All open already: the stack is not written again, and no row draws again for nothing.
    const open = stack()
    await act('image.foldLayer', { all: true, collapsed: false })
    expect(stack()).toBe(open)
  })

  // Fold all on a stack of plain layers did nothing, and said it had folded.
  it('refuses to fold all where nothing folds, and a layer named beside all', async () => {
    await expect(act('image.foldLayer', { all: true, collapsed: true })).rejects.toThrow(
      'The picture has nothing to fold',
    )
    await expect(
      act('image.foldLayer', { all: true, layerId: 'layer-1', collapsed: true }),
    ).rejects.toThrow('not both')
  })

  it('adds a layer above the active one, arms it, as one undo step', async () => {
    const { layerId } = (await act('image.addLayer', { name: 'Ink' })) as { layerId: string }

    expect(names()).toEqual(['Wall', 'Ink'])
    expect(stack().activeLayerId).toBe(layerId)
    expect(steps()).toBe(1)
    canvasSteps.undo(WALL)
    expect(names()).toEqual(['Wall'])
  })

  // A grading is a layer's adjustment now (image.addAdjustment): the stack gets none of its own.
  // It once took `adjustment`: an agent still passing it learns where it went, nothing added.
  it('adds a pixel layer, and sends an adjustment to image.addAdjustment', async () => {
    await expect(act('image.addLayer', { adjustment: 'exposure' })).rejects.toThrow(
      /image\.addAdjustment/,
    )
    expect(stack().layers).toHaveLength(1)

    await act('image.addLayer')
    expect(stack().layers[1]).toMatchObject({ kind: 'pixel' })
  })

  it('never deletes the last layer with pixels, and gives a deleted one back on undo', async () => {
    await expect(act('image.removeLayer')).rejects.toThrow(/no layer to paint on/)

    await act('image.addLayer', { name: 'Ink' })
    await act('image.removeLayer')
    expect(names()).toEqual(['Wall'])
    canvasSteps.undo(WALL)
    expect(names()).toEqual(['Wall', 'Ink'])
  })

  it('duplicates a layer above itself with its pixels, and arms the copy', async () => {
    const { layerId } = (await act('image.duplicateLayer')) as { layerId: string }

    expect(names()).toEqual(['Wall', i18n.t('layers.copyName', { name: 'Wall' })])
    expect(stack().activeLayerId).toBe(layerId)
    expect(called('copyInto')).toEqual([['layer-1', layerId]])
  })

  it('renames a layer, and pushes nothing for the same name', async () => {
    await act('image.renameLayer', { name: 'Wall' })
    expect(steps()).toBe(0)

    await act('image.renameLayer', { name: 'Brick' })
    expect(names()).toEqual(['Brick'])
    expect(steps()).toBe(1)
  })

  it('moves a layer by a step or to a place, and pushes nothing where it already is', async () => {
    await act('image.addLayer', { name: 'B' })
    await act('image.addLayer', { name: 'C' })
    const before = steps()

    await act('image.moveLayer', { step: 'top' })
    expect(steps()).toBe(before)

    await act('image.moveLayer', { step: 'bottom' })
    expect(names()).toEqual(['C', 'Wall', 'B'])
    await act('image.moveLayer', { step: 'up' })
    expect(names()).toEqual(['Wall', 'C', 'B'])
    await act('image.moveLayer', { index: 2 })
    expect(names()).toEqual(['Wall', 'B', 'C'])
  })

  it('puts a layer from another level on top of the one it goes to', async () => {
    const { layerId: b } = (await act('image.addLayer', { name: 'B' })) as { layerId: string }
    const { layerId: c } = (await act('image.addLayer', { name: 'C' })) as { layerId: string }
    const { layerId: group } = (await act('image.groupLayers', {
      layerIds: ['layer-1', b],
    })) as { layerId: string }
    const inGroup = () => {
      const held = layerById(stack(), group)
      return held?.kind === 'group' ? held.children.map(layer => layer.name) : []
    }

    await act('image.moveLayer', { layerId: c, parentId: group })
    expect(inGroup()).toEqual(['Wall', 'B', 'C'])

    await act('image.moveLayer', { layerId: 'layer-1', parentId: null })
    expect(inGroup()).toEqual(['B', 'C'])
    expect(stack().layers.map(layer => layer.id)).toEqual([group, 'layer-1'])

    // Down into another level is its bottom, never one under its top.
    await act('image.moveLayer', { layerId: 'layer-1', parentId: group, step: 'down' })
    expect(inGroup()).toEqual(['Wall', 'B', 'C'])
  })

  it('takes an index past the top as the top, and pushes nothing when it is there already', async () => {
    await act('image.addLayer', { name: 'B' })
    const before = steps()

    await act('image.moveLayer', { index: 99 })

    expect(names()).toEqual(['Wall', 'B'])
    expect(steps()).toBe(before)
    await act('image.moveLayer', { layerId: 'layer-1', index: 99 })
    expect(names()).toEqual(['B', 'Wall'])
  })

  it('sets several fields of a layer as one undo step, the angle in degrees', async () => {
    await act('image.setLayer', {
      visible: false,
      opacity: 0.5,
      blend: 'multiply',
      locked: { pixels: true },
      rotation: 90,
      x: 3,
    })

    expect(stack().layers[0]).toMatchObject({
      visible: false,
      opacity: 0.5,
      blend: 'multiply',
      locked: { pixels: true, position: false, alpha: false },
      transform: { x: 3, rotation: Math.PI / 2 },
    })
    expect(steps()).toBe(1)
    canvasSteps.undo(WALL)
    expect(stack().layers[0]).toMatchObject({ visible: true, opacity: 1, blend: 'normal' })
  })

  it('makes a slider dragged in a panel one undo step: the calls of one gesture merge', async () => {
    const gesture = newEditGesture()
    await act('image.setLayer', { opacity: 0.8 }, gesture)
    await act('image.setLayer', { opacity: 0.6 }, gesture)
    await act('image.setLayer', { opacity: 0.4 }, gesture)

    expect(steps()).toBe(1)
    expect(stack().layers[0]?.opacity).toBe(0.4)
    canvasSteps.undo(WALL)
    expect(stack().layers[0]?.opacity).toBe(1)
  })

  it('keeps two gestures two undo steps', async () => {
    await act('image.setLayer', { opacity: 0.8 }, newEditGesture())
    await act('image.setLayer', { opacity: 0.6 }, newEditGesture())

    expect(steps()).toBe(2)
  })

  it('arms a layer outside the history', async () => {
    await act('image.addLayer', { name: 'Ink' })
    const before = steps()

    await act('image.selectLayers', { layerIds: ['layer-1'] })

    expect(stack().activeLayerId).toBe('layer-1')
    expect(steps()).toBe(before)
  })

  it('merges a layer down, keeping the lower one’s pixels and its mask’s for the undo', async () => {
    const { layerId } = (await act('image.addLayer', { name: 'Ink' })) as { layerId: string }

    await act('image.mergeDown')

    expect(names()).toEqual(['Wall'])
    // The upper layer leaves the stack: its surface goes to the merge's keep as it leaves.
    expect(called('keepSurfaces')).toEqual([
      [
        ['layer-1', 'layer-1:mask'],
        expect.stringMatching(`^layer:merge-down:${layerId}:`),
        [layerId],
      ],
    ])
    expect(called('mergeInto')).toEqual([['layer-1', [layerId]]])
    canvasSteps.undo(WALL)
    expect(names()).toEqual(['Wall', 'Ink'])
    expect(called('restoreSurfaces')).toEqual([['kept']])
  })

  it('refuses to merge a layer with nothing under it', async () => {
    await expect(act('image.mergeDown')).rejects.toThrow(/nothing to merge into/)
  })

  it('flattens the stack into one layer, and undoes it whole', async () => {
    await act('image.addLayer', { name: 'Ink' })

    const { layerId } = (await act('image.flatten')) as { layerId: string }

    expect(stack().layers.map(layer => layer.id)).toEqual([layerId])
    // Named as reading the PNG names it, so a save needs no `.ora` for it.
    expect(names()).toEqual(['Wall'])
    expect(called('flattenInto')).toEqual([[layerId]])
    canvasSteps.undo(WALL)
    expect(names()).toEqual(['Wall', 'Ink'])
  })

  it('refuses to flatten what already is one plain layer', async () => {
    await expect(act('image.flatten')).rejects.toThrow(/nothing to flatten/)
    expect(steps()).toBe(0)
  })

  it('groups top-level layers and takes them out again', async () => {
    const { layerId } = (await act('image.groupLayers')) as { layerId: string }
    expect(stack().layers).toHaveLength(1)
    expect(allLayers(stack().layers).map(layer => layer.kind)).toEqual(['group', 'pixel'])

    await act('image.ungroupLayer', { layerId })
    expect(names()).toEqual(['Wall'])
  })
})

describe('a step that can no longer be undone', () => {
  // Answered « undone: false » alone, it read as nothing to undo while the list emptied.
  it('is told by image.undo as the log tells it', async () => {
    const layerId = stack().layers[0]?.id ?? ''
    const rename = renameLayer(layerId, 'Paint')
    let failed = false
    const lost: Command<CanvasState> = {
      ...rename,
      revert: state => ((failed = true), state),
      failed: () => failed,
    }
    runCanvasCommand(WALL, lost)

    const answer = await act('image.undo')

    expect(answer).toMatchObject({
      undone: false,
      stopped: i18n.t('undoHistory.stopped', { path: WALL, lng: 'en' }),
    })
    expect(names()).toEqual(['Paint'])
  })
})

describe('the selection of a picture', () => {
  it('selects a rectangle, then adds an ellipse to it', async () => {
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 2, height: 2 })
    expect(selectionOf(useCanvasViews.getState(), WALL)).toEqual({
      kind: 'rect',
      rect: { x: 0, y: 0, width: 2, height: 2 },
    })

    await act('image.select', { shape: 'ellipse', x: 4, y: 0, width: 4, height: 4, mode: 'add' })
    expect(selectionOf(useCanvasViews.getState(), WALL)?.kind).toBe('raster')
    expect(steps()).toBe(0)
  })

  it('selects all, moves the selection, inverts it and drops it', async () => {
    await act('image.selectAll')
    await act('image.moveSelection', { dx: 2, dy: 1 })
    expect(selectionOf(useCanvasViews.getState(), WALL)).toEqual({
      kind: 'rect',
      rect: { x: 2, y: 1, width: 8, height: 4 },
    })

    await act('image.invertSelection')
    expect(selectionOf(useCanvasViews.getState(), WALL)?.kind).toBe('raster')

    await act('image.deselect')
    expect(selectionOf(useCanvasViews.getState(), WALL)).toBeNull()
    await expect(act('image.invertSelection')).rejects.toThrow(/Nothing is selected/)
  })

  // Esc takes the frame off before it deselects (`IN_TURN`); Deselect itself leaves it.
  it('keeps a crop frame through Deselect, which only deselects', async () => {
    const frame = { x: 0, y: 0, width: 4, height: 2 }
    useCanvasViews.getState().setCropFrame(WALL, frame)

    expect(await act('image.deselect')).toMatchObject({ cropFrame: frame })
    expect(await act('image.cancelCrop')).toMatchObject({ cropFrame: null })
  })

  // A marquee left in place would stencil pixels other than those it was drawn around.
  it('lets the selection go when the whole picture turns or mirrors, not when layers do', async () => {
    const select = () =>
      act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 2, height: 2 })
    for (const input of [
      { action: 'image.rotate', turn: 'half' },
      { action: 'image.rotate', turn: 'right' },
      { action: 'image.flip', axis: 'horizontal' },
    ]) {
      await select()
      const { action, ...rest } = input
      expect(await act(action, rest)).toMatchObject({ selection: null })
    }

    await select()
    await act('image.flip', { axis: 'vertical', layers: true })
    expect(selectionOf(useCanvasViews.getState(), WALL)).not.toBeNull()
  })
})

describe('selecting by colour', () => {
  /** The left half of the wall, as the engine's wand answers a click there. */
  const LEFT: RasterSelection = {
    kind: 'raster',
    bounds: { x: 0, y: 0, width: 4, height: 4 },
    width: 4,
    height: 4,
    alpha: new Uint8Array(16).fill(255),
  }

  /** The tab's engine swapped for one whose wand answers `region`. */
  function wandAnswers(region: ReturnType<CanvasHost['wandRegion']>): void {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    releases.push(
      holdCanvasHost(
        held.generation,
        fakeCanvasHost(calls, {
          wandRegion: (...args) => {
            calls.push({ name: 'wandRegion', args })
            return region
          },
        }),
      ),
    )
  }

  it('selects what the wand takes, at the tab’s tolerance unless told', async () => {
    wandAnswers(LEFT)
    await act('image.setTool', { tolerance: 10, contiguous: false })

    const answer = await act('image.selectColor', { x: 1, y: 2 })
    await act('image.selectColor', { x: 1.5, y: 2, tolerance: 0, contiguous: true })

    expect(answer).toMatchObject({ selection: { x: 0, y: 0, width: 4, height: 4 } })
    const wand = { antiAlias: true, sampleAll: false }
    expect(called('wandRegion')).toEqual([
      ['layer-1', { x: 1, y: 2 }, { ...wand, tolerance: 10, contiguous: false }],
      ['layer-1', { x: 1.5, y: 2 }, { ...wand, tolerance: 0, contiguous: true }],
    ])
    expect(steps()).toBe(0)
  })

  it('meets the selection there by its mode', async () => {
    wandAnswers(LEFT)
    await act('image.select', { shape: 'rectangle', x: 2, y: 0, width: 6, height: 4 })

    const answer = await act('image.selectColor', { x: 1, y: 1, mode: 'subtract' })

    expect(answer).toMatchObject({ selection: { x: 4, y: 0, width: 4, height: 4 } })
  })

  it('selects nothing where the wand takes nothing', async () => {
    wandAnswers(null)
    await act('image.selectAll')

    expect(await act('image.selectColor', { x: 1, y: 1 })).toMatchObject({ selection: null })
  })

  it('refuses a point off the picture, and a layer the wand cannot read', async () => {
    wandAnswers('readNoPixels')
    await expect(act('image.selectColor', { x: 8, y: 1 })).rejects.toThrow(/off the picture/)
    await expect(act('image.selectColor', { x: 1, y: 1 })).rejects.toThrow(/no pixels of its own/)
  })

  it('says the layer’s pixels are not read yet, not that nothing was painted', async () => {
    wandAnswers('readBusy')

    const refused = act('image.selectColor', { x: 1, y: 1 })

    await expect(refused).rejects.toThrow(/No colour was read on .*not up in its tab yet/)
  })
})

describe('what the drawing tools do', () => {
  it('fills the active layer with the brush’s colour, or clears it', async () => {
    await act('image.setTool', { color: '#00ff00' })

    await act('image.fill')
    await act('image.fill', { color: 'transparent' })

    expect(called('fillLayer')).toEqual([
      ['layer-1', 0x00ff00, 'pixels'],
      ['layer-1', null, 'pixels'],
    ])
  })

  // As the bucket and the gradient do by hand; a layer named is a layer's pixels, as for a stroke.
  it('fills and grades the active layer’s mask while the tab paints it, unless a layer is named', async () => {
    const line = { from: { x: 0, y: 0 }, to: { x: 8, y: 4 } }
    const { layerId } = (await act('image.addText', { text: 'Hi', x: 0, y: 0 })) as {
      layerId: string
    }
    await act('image.addMask', { layerId })
    await act('image.setTool', { mask: true })

    // A caption takes no paint, but its mask does: neither the action nor its menu row refuses.
    expect(refusalAt(WALL, 'fill')).toBeNull()
    await act('image.fill', { color: '#ff0000' })
    await act('image.gradient', line)
    await expect(act('image.fill', { layerId })).rejects.toThrow(/text or a shape/)

    expect(called('fillLayer')).toEqual([[layerId, 0xff0000, 'mask']])
    expect(called('gradientLayer')).toEqual([
      [layerId, { ...line, kind: 'linear' }, expect.anything(), 'mask'],
    ])
  })

  // A drag by hand in the tab no longer turns an agent away: its call lands once the hand lets go.
  it('waits for the hand to let go before an agent’s stroke or fill lands', async () => {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    const letGo: (() => void)[] = []
    releases.push(
      holdCanvasHost(
        held.generation,
        fakeCanvasHost(calls, {
          handsFree: () => new Promise(resolve => letGo.push(() => resolve(true))),
        }),
      ),
    )

    const stroke = act('image.paintStroke', { points: [{ x: 1, y: 1 }] })
    const fill = act('image.fill')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect([called('strokeAlong'), called('fillLayer')]).toEqual([[], []])

    for (const go of letGo) go()
    await Promise.all([stroke, fill])
    expect(called('strokeAlong')).toHaveLength(1)
    expect(called('fillLayer')).toHaveLength(1)
  })

  it('refuses to fill a layer that takes no paint, as its greyed menu row says', async () => {
    await act('image.setLayer', { locked: { pixels: true } })
    await expect(act('image.fill')).rejects.toThrow(/pixels are locked/)

    const { layerId } = (await act('image.addText', { text: 'Hi', x: 0, y: 0 })) as {
      layerId: string
    }
    await expect(act('image.fill', { layerId })).rejects.toThrow(/text or a shape/)
    expect(called('fillLayer')).toEqual([])
  })

  it('lays a gradient from the tab’s two colours, or the ones it is given', async () => {
    await act('image.setColors', { foreground: '#ff0000', background: '#0000ff' })
    const line = { from: { x: 0, y: 0 }, to: { x: 8, y: 4 } }

    await act('image.gradient', line)
    await act('image.gradient', { ...line, foreground: '#00ff00', opacity: 0.25 })

    const linear = { ...line, kind: 'linear' }
    expect(called('gradientLayer')).toEqual([
      ['layer-1', linear, { from: 0xff0000, to: 0x0000ff, opacity: 1 }, 'pixels'],
      ['layer-1', linear, { from: 0x00ff00, to: 0x0000ff, opacity: 0.25 }, 'pixels'],
    ])
  })

  it('refuses a gradient where it refuses a fill, and one with no direction', async () => {
    const line = { from: { x: 0, y: 0 }, to: { x: 8, y: 0 } }
    await expect(act('image.gradient', { from: line.from, to: line.from })).rejects.toThrow(
      /same point/,
    )
    await act('image.setLayer', { locked: { pixels: true } })
    await expect(act('image.gradient', line)).rejects.toThrow(/pixels are locked/)

    expect(called('gradientLayer')).toEqual([])
  })

  it('clones along a stroke from a source, with the tab’s brush unless given', async () => {
    await act('image.setTool', { size: 6, hardness: 0.5 })
    const points = [
      { x: 1, y: 1 },
      { x: 3, y: 1 },
    ]
    const source = { x: 5, y: 2 }

    await act('image.cloneStroke', { source, points })
    await act('image.cloneStroke', { source, points, layerId: 'layer-1', opacity: 0.5 })

    const brush = { size: 6, hardness: 0.5, opacity: 1 }
    expect(called('cloneAlong')).toEqual([
      [points, source, expect.objectContaining(brush), null],
      [points, source, expect.objectContaining({ ...brush, opacity: 0.5 }), 'layer-1'],
    ])
  })

  it('refuses a clone stroke where it refuses a paint stroke, naming the layer', async () => {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    releases.push(
      holdCanvasHost(held.generation, fakeCanvasHost(calls, { cloneAlong: () => 'paintLocked' })),
    )
    const source = { x: 5, y: 2 }

    await expect(act('image.cloneStroke', { source, points: [{ x: 1, y: 1 }] })).rejects.toThrow(
      /pixels are locked/,
    )
    await expect(
      act('image.cloneStroke', { source, points: [{ x: 100, y: 1 }], size: 4 }),
    ).rejects.toThrow(/x from -4 to 12/)
    await expect(
      act('image.cloneStroke', { source, points: [{ x: 1, y: 1 }], layerId: 'nope' }),
    ).rejects.toThrow(/layer-1/)
  })

  it('heals along a stroke from a source, and spot-heals with none, with the tab’s brush unless given', async () => {
    await act('image.setTool', { size: 6, hardness: 0.5 })
    const points = [
      { x: 1, y: 1 },
      { x: 3, y: 1 },
    ]
    const source = { x: 5, y: 2 }

    await act('image.healStroke', { source, points })
    await act('image.spotHealStroke', { points, layerId: 'layer-1', size: 2, hardness: 1 })

    expect(called('healAlong')).toEqual([
      [points, source, expect.objectContaining({ size: 6, hardness: 0.5 }), null],
    ])
    expect(called('spotHealAlong')).toEqual([
      [points, expect.objectContaining({ size: 2, hardness: 1 }), 'layer-1'],
    ])
  })

  it('refuses a heal where it refuses a paint stroke, naming the layer', async () => {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    releases.push(
      holdCanvasHost(
        held.generation,
        fakeCanvasHost(calls, {
          healAlong: () => 'paintLocked',
          spotHealAlong: () => 'paintLocked',
        }),
      ),
    )
    const source = { x: 5, y: 2 }

    await expect(act('image.healStroke', { source, points: [{ x: 1, y: 1 }] })).rejects.toThrow(
      /pixels are locked/,
    )
    await expect(act('image.spotHealStroke', { points: [{ x: 1, y: 1 }] })).rejects.toThrow(
      /pixels are locked/,
    )
    await expect(
      act('image.spotHealStroke', { points: [{ x: 100, y: 1 }], size: 4 }),
    ).rejects.toThrow(/x from -4 to 12/)
    await expect(
      act('image.healStroke', { source, points: [{ x: 1, y: 1 }], layerId: 'nope' }),
    ).rejects.toThrow(/layer-1/)
    // The healing brush needs its source; the spot healing brush takes none.
    await expect(act('image.healStroke', { points: [{ x: 1, y: 1 }] })).rejects.toThrow()
  })

  // The engine's rule, a stroke by hand's: the source's first read on the layer's own surface.
  it('refuses a heal whose source lies off the layer, saying to move it', async () => {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    releases.push(
      holdCanvasHost(held.generation, fakeCanvasHost(calls, { healAlong: () => 'sourceOff' })),
    )

    await expect(
      act('image.healStroke', { source: { x: 7, y: 1 }, points: [{ x: 1, y: 1 }] }),
    ).rejects.toThrow(/leaves .*’s pixels; give a source further from the layer’s edges/)
  })

  it('blurs and sharpens along a stroke, at the tab’s strength unless given', async () => {
    await act('image.setTool', { size: 6, hardness: 0.5, strength: 0.25 })
    const points = [
      { x: 1, y: 1 },
      { x: 3, y: 1 },
    ]

    await act('image.blurStroke', { points })
    await act('image.sharpenStroke', { points, layerId: 'layer-1', strength: 1, size: 2 })

    expect(called('retouchAlong')).toEqual([
      [points, 'blur', expect.objectContaining({ size: 6, hardness: 0.5 }), 0.25, null],
      [points, 'sharpen', expect.objectContaining({ size: 2, hardness: 0.5 }), 1, 'layer-1'],
    ])
    expect(await act('image.get')).toMatchObject({ strength: 0.25 })
  })

  it('refuses a blur or sharpen stroke where it refuses a paint stroke, naming the layer', async () => {
    const held = canvasEntryOf(WALL)
    if (!held) throw new Error('not held')
    releases.push(
      holdCanvasHost(held.generation, fakeCanvasHost(calls, { retouchAlong: () => 'paintLocked' })),
    )

    await expect(act('image.blurStroke', { points: [{ x: 1, y: 1 }] })).rejects.toThrow(
      /pixels are locked/,
    )
    await expect(
      act('image.sharpenStroke', { points: [{ x: 100, y: 1 }], size: 4 }),
    ).rejects.toThrow(/x from -4 to 12/)
    await expect(
      act('image.blurStroke', { points: [{ x: 1, y: 1 }], layerId: 'nope' }),
    ).rejects.toThrow(/layer-1/)
    await expect(
      act('image.blurStroke', { points: [{ x: 1, y: 1 }], strength: 2 }),
    ).rejects.toThrow()
  })

  it('takes a colour with the eyedropper into the brush', async () => {
    const answer = await act('image.pickColor', { x: 1, y: 1 })

    expect(answer).toMatchObject({ color: '#ff8000' })
    expect(toolOf(useCanvasViews.getState(), WALL).brush.color).toBe(0xff8000)
  })

  it('sets, swaps and resets the colour pair, out of the history', async () => {
    await act('image.setColors', { foreground: '#112233', background: '#445566' })
    expect(await act('image.swapColors')).toMatchObject({
      foreground: '#445566',
      background: '#112233',
    })
    expect(toolOf(useCanvasViews.getState(), WALL).brush.color).toBe(0x445566)

    expect(await act('image.resetColors')).toMatchObject({
      foreground: '#000000',
      background: '#ffffff',
    })
    expect(steps()).toBe(0)
  })

  it('takes a colour with the eyedropper into the background, the foreground kept', async () => {
    await act('image.pickColor', { x: 1, y: 1, into: 'background' })

    const held = toolOf(useCanvasViews.getState(), WALL)
    expect(held.background).toBe(0xff8000)
    expect(held.brush.color).toBe(0x000000)
  })

  it('nudges the active layer, or the selection while a selection tool is armed', async () => {
    await act('image.nudge', { dx: 10, dy: -1 })
    expect(stack().layers[0]?.transform).toMatchObject({ x: 10, y: -1 })
    expect(steps()).toBe(1)

    await act('image.selectAll')
    await act('image.setTool', { tool: 'selectRectangle' })
    await act('image.nudge', { dx: 1, dy: 0 })
    expect(selectionOf(useCanvasViews.getState(), WALL)).toMatchObject({ rect: { x: 1 } })
    expect(steps()).toBe(1)

    // The wand is a selection tool too: the arrows move what it selected.
    await act('image.setTool', { tool: 'selectWand' })
    await act('image.nudge', { dx: 1, dy: 0 })
    expect(selectionOf(useCanvasViews.getState(), WALL)).toMatchObject({ rect: { x: 2 } })
    expect(steps()).toBe(1)
  })

  it('nudges twice when two nudges are in flight at once, each from where the other left it', async () => {
    await Promise.all([act('image.nudge', { dx: 1, dy: 0 }), act('image.nudge', { dx: 1, dy: 0 })])

    expect(stack().layers[0]?.transform).toMatchObject({ x: 2, y: 0 })
  })

  it('refuses to nudge a layer whose position is locked', async () => {
    await act('image.setLayer', { locked: { position: true } })

    await expect(act('image.nudge', { dx: 1, dy: 0 })).rejects.toThrow(/locked/)
  })

  it('adds a caption and sets it', async () => {
    const { layerId } = (await act('image.addText', {
      text: 'Hello',
      x: 1,
      y: 2,
      size: 12,
      color: '#123456',
    })) as { layerId: string }
    await act('image.setText', { width: 40, height: 10, align: 'center', font: 'IBM Plex Mono' })

    expect(layerById(stack(), layerId)).toMatchObject({
      kind: 'text',
      text: 'Hello',
      size: 12,
      color: 0x123456,
      align: 'center',
      font: { source: 'embedded', family: 'IBM Plex Mono' },
      box: { width: 40, height: 10 },
      transform: { x: 1, y: 2 },
    })
    await act('image.setText', { point: true })
    expect(layerById(stack(), layerId)).toMatchObject({ box: null })
    // One side given: the other is the paragraph box the Text panel gives too.
    await act('image.setText', { width: 64 })
    expect(layerById(stack(), layerId)).toMatchObject({
      box: { width: 64, height: PARAGRAPH_BOX.height },
    })
  })

  it('adds a shape filled with the brush’s colour, and never leaves it without paint', async () => {
    await act('image.setTool', { color: '#ff0000' })
    const { layerId } = (await act('image.addShape', {
      shape: 'star',
      from: { x: 0, y: 0 },
      to: { x: 4, y: 4 },
      sides: 6,
    })) as { layerId: string }

    expect(layerById(stack(), layerId)).toMatchObject({
      kind: 'shape',
      // Named as the tool that draws it is labelled.
      name: i18n.t('imageTools.shapeStar'),
      shape: 'star',
      sides: 6,
      fill: 0xff0000,
      stroke: null,
    })
    await expect(act('image.setShape', { fill: null })).rejects.toThrow(/neither fill nor stroke/)
    await act('image.setShape', { stroke: { color: '#000000', width: 3 }, fill: null })
    expect(layerById(stack(), layerId)).toMatchObject({ fill: null, stroke: { width: 3 } })
  })

  // The rule image.setShape keeps: a line or an arrow has no inside, from the start.
  it('refuses to add a line or an arrow with a fill, as it refuses to give one one later', async () => {
    const line = { shape: 'line', from: { x: 0, y: 0 }, to: { x: 4, y: 4 } }

    await expect(act('image.addShape', { ...line, fill: '#ff0000' })).rejects.toThrow(
      /line has no inside to fill/,
    )
    await expect(
      act('image.addShape', { ...line, shape: 'arrow', fill: '#ff0000' }),
    ).rejects.toThrow(/arrow has no inside to fill/)
    expect(names()).toEqual(['Wall'])
    await act('image.addShape', line)
    await expect(act('image.setShape', { fill: '#ff0000' })).rejects.toThrow(/no inside to fill/)
  })

  it('crops to a rectangle held inside the picture, and gives the pixels back on undo', async () => {
    await act('image.crop', { x: 2, y: 1, width: 100, height: 2 })

    expect(stack()).toMatchObject({ width: 6, height: 2 })
    expect(called('keepSurfaces')).toEqual([[null, expect.stringMatching(/^canvas:crop:/), []]])
    expect(called('cropSurfaces')).toEqual([[{ x: 2, y: 1, width: 6, height: 2 }, expect.any(Map)]])
    canvasSteps.undo(WALL)
    expect(stack()).toMatchObject({ width: 8, height: 4 })
    expect(called('restoreSurfaces')).toEqual([['kept']])
  })

  // A crop of five 2048² layers keeps 80 MiB of the GPU: nothing undoes it once its entry is gone.
  it('lets go of what a crop kept once its entry leaves the history, and not before', async () => {
    await act('image.crop', { x: 2, y: 1, width: 4, height: 2 })
    await act('image.addLayer', { name: 'Ink' })
    canvasSteps.undo(WALL)
    expect(called('releaseSteps')).toEqual([])

    // Discard History: what left is swept by id, the crop's own among them.
    DOCUMENT_KIND_SPECS.image.history?.clear(WALL)

    const [[, owner] = []] = called('keepSurfaces')
    expect(called('releaseSteps')).toEqual([[expect.arrayContaining([owner])]])
  })

  // A part keeps under its own id: swept by the entry's alone, what a step of several parts kept
  // stayed on the GPU for good.
  it('lets go of what each part of a step of several kept once the step leaves', () => {
    // Parts that keep something, as a structural edit's do: only those are named.
    const part = (id: string): Command<CanvasState> => ({
      ...renameLayer('layer-1', id),
      id,
      discard: () => undefined,
    })
    runCanvasCommand(WALL, composed('both', [part('part:a'), part('part:b')]))

    DOCUMENT_KIND_SPECS.image.history?.clear(WALL)

    expect(called('releaseSteps')).toEqual([[['both', 'part:a', 'part:b']]])
  })

  // Two crops shared one id: a later crop staying kept the older one's surfaces, and a lost keep
  // cut the history at the first crop rather than at its own.
  it('owns what each crop kept by its own step', async () => {
    await act('image.crop', { x: 1, y: 0, width: 7, height: 4 })
    await act('image.crop', { x: 1, y: 0, width: 6, height: 4 })
    const [first, second] = called('keepSurfaces').map(([, owner]) => owner)

    expect(first).not.toBe(second)
    expect(canvasEntryOf(WALL)?.history.past.map(step => step.id)).toEqual([first, second])
  })

  it('crops at the edges: what lies past them is left out, a rectangle outside refused', async () => {
    await expect(act('image.crop', { x: 8, y: 0, width: 4, height: 4 })).rejects.toThrow(/outside/)
    await expect(act('image.crop', { x: -6, y: 0, width: 5, height: 4 })).rejects.toThrow(/outside/)
    await expect(act('image.crop', { x: -1, y: -1, width: 20, height: 20 })).rejects.toThrow(
      /already that size/,
    )
    expect(steps()).toBe(0)

    await act('image.crop', { x: -3, y: 2.4, width: 5, height: 4 })
    expect(called('cropSurfaces')).toEqual([[{ x: 0, y: 2, width: 2, height: 2 }, expect.any(Map)]])
    expect(stack()).toMatchObject({ width: 2, height: 2 })
  })

  // The frame lives in the session, as the marquee does: image.get reads it, Apply crops to it.
  it('applies the frame drawn with the crop tool as its rectangle branch crops, once', async () => {
    await expect(act('image.crop')).rejects.toThrow(/No crop frame/)
    await expect(act('image.cancelCrop')).rejects.toThrow(/No crop frame/)
    const frame = { x: 1, y: 1, width: 4, height: 2 }

    useCanvasViews.getState().setCropFrame(WALL, frame)
    expect(await act('image.get')).toMatchObject({ cropFrame: frame })
    expect(await act('image.crop')).toMatchObject({ width: 4, height: 2, cropFrame: null })
    expect(called('cropSurfaces')).toEqual([[frame, expect.any(Map)]])
    expect(steps()).toBe(1)
    await expect(act('image.crop')).rejects.toThrow(/No crop frame/)
  })

  it('takes the frame off on Cancel, cropping nothing', async () => {
    useCanvasViews.getState().setCropFrame(WALL, { x: 1, y: 1, width: 4, height: 2 })

    expect(await act('image.cancelCrop')).toMatchObject({ width: 8, height: 4, cropFrame: null })
    expect(steps()).toBe(0)
  })

  it('resizes the frame, as one undo step', async () => {
    await act('image.resizeCanvas', { width: 16, height: 4 })

    expect(stack()).toMatchObject({ width: 16, height: 4 })
    expect(steps()).toBe(1)
  })

  it('clears the guides, refused with none', async () => {
    await expect(act('image.clearGuides')).rejects.toThrow(/no guide/)
    runCanvasCommand(WALL, addGuide({ id: 'g', axis: 'x', position: 2 }))

    await act('image.clearGuides')

    expect(stack().guides).toEqual([])
  })

  it('switches the view’s rulers, guides, snapping and grid, out of the history', async () => {
    const answer = await act('image.setView', { rulers: false, grid: false })

    expect(answer).toMatchObject({ view: { rulers: false, guides: true, snap: true, grid: false } })
    expect(steps()).toBe(0)
  })

  it('arms every tool of the column, with its selection mode and sides', async () => {
    const answer = await act('image.setTool', {
      tool: 'shapePolygon',
      sides: 7,
      selectionMode: 'subtract',
    })

    expect(answer).toMatchObject({ tool: 'shapePolygon', sides: 7, selectionMode: 'subtract' })
  })

  it('arms the magic wand with its tolerance and contiguity, 32 and contiguous at first', async () => {
    expect(await act('image.get')).toMatchObject({ tolerance: 32, contiguous: true })

    const answer = await act('image.setTool', {
      tool: 'selectWand',
      tolerance: 80,
      contiguous: false,
    })

    expect(answer).toMatchObject({ tool: 'selectWand', tolerance: 80, contiguous: false })
    await expect(act('image.setTool', { tolerance: 256 })).rejects.toThrow()
  })
})

describe('a caption typed on the canvas', () => {
  /** A caption reading « A », and the gesture of the field it is typed in. */
  async function caption() {
    const { layerId } = (await act('image.addText', { text: 'A', x: 1, y: 1 })) as {
      layerId: string
    }
    const typing = newEditGesture()
    const type = (text: string) =>
      inEditGesture(typing, () => runCanvasCommand(WALL, setLayerText(layerId, { text })))
    const words = () => {
      const layer = layerById(stack(), layerId)
      return layer?.kind === 'text' ? layer.text : null
    }
    return { layerId, type, words }
  }

  it('is one step per run of keystrokes, a ⌘-drag of its block in between', async () => {
    const { layerId, type, words } = await caption()
    const before = steps()
    const layers = layerPort(() => WALL)

    type('H')
    type('He')
    type('Hel')
    layers.beginDrag()
    layers.translate(layerId, 3, 3)
    layers.translate(layerId, 4, 4)
    layers.endDrag()
    type('Hell')
    type('Hello')

    expect(steps() - before).toBe(3)
    canvasSteps.undo(WALL)
    expect(words()).toBe('Hel')
    canvasSteps.undo(WALL)
    expect(layerById(stack(), layerId)?.transform).toMatchObject({ x: 1, y: 1 })
    canvasSteps.undo(WALL)
    expect(words()).toBe('A')
  })

  it('starts a new step after a ⌘Z made while it is typed', async () => {
    const { type, words } = await caption()
    const before = steps()

    type('H')
    type('He')
    canvasSteps.undo(WALL)
    type('l')
    type('lo')

    expect(steps() - before).toBe(1)
    canvasSteps.undo(WALL)
    expect(words()).toBe('A')
  })

  it('gives a size set while it is typed back with its words on redo', async () => {
    const { layerId, type } = await caption()

    type('Hello')
    await act('image.setText', { size: 40 })
    canvasSteps.undo(WALL)
    canvasSteps.redo(WALL)

    expect(layerById(stack(), layerId)).toMatchObject({ text: 'Hello', size: 40 })
    canvasSteps.undo(WALL)
    expect(layerById(stack(), layerId)).toMatchObject({ text: 'Hello' })
  })

  it('never merges two fields of one gesture into the last one alone', async () => {
    const { layerId } = await caption()
    const gesture = newEditGesture()

    await act('image.setText', { text: 'Hello' }, gesture)
    await act('image.setText', { size: 40 }, gesture)
    canvasSteps.undo(WALL)
    canvasSteps.undo(WALL)
    canvasSteps.redo(WALL)
    canvasSteps.redo(WALL)

    expect(layerById(stack(), layerId)).toMatchObject({ text: 'Hello', size: 40 })
  })
})

describe('the mask of a layer', () => {
  const mask = () => stack().layers[0]?.mask

  it('is given showing everything, filled again on redo, as one undo step', async () => {
    await act('image.addMask')

    expect(mask()).toEqual({ enabled: true, linked: true })
    expect(called('fillMask')).toEqual([['layer-1', 'reveal']])
    expect(steps()).toBe(1)
    canvasSteps.undo(WALL)
    expect(mask()).toBeUndefined()
    canvasSteps.redo(WALL)
    expect(called('fillMask')).toHaveLength(2)
  })

  it('is made from the selection, which it needs, and only once', async () => {
    await expect(act('image.addMask', { fill: 'selection' })).rejects.toThrow(/Nothing is selected/)
    await act('image.select', { shape: 'rectangle', x: 0, y: 0, width: 2, height: 2 })

    await act('image.addMask', { fill: 'selection' })

    expect(called('fillMask')[0]?.[1]).toMatchObject({ kind: 'rect' })
    await expect(act('image.addMask')).rejects.toThrow(/already has a mask/)
  })

  it('is refused to a group, which has no pixels of its own to mask', async () => {
    const { layerId } = (await act('image.groupLayers')) as { layerId: string }

    await expect(act('image.addMask', { layerId })).rejects.toThrow(/take a mask/)
  })

  it('is switched off and unlinked, each one undo step', async () => {
    await act('image.addMask')

    await act('image.setMask', { enabled: false })
    await act('image.setMask', { linked: false })

    expect(mask()).toEqual({ enabled: false, linked: false })
    expect(steps()).toBe(3)
  })

  it('is inverted by the engine as a stroke is recorded, and refused with no mask', async () => {
    await expect(act('image.invertMask')).rejects.toThrow(/has no mask/)
    await act('image.addMask', { fill: 'hide' })

    await act('image.invertMask')

    expect(called('invertMask')).toEqual([['layer-1']])
  })

  it('is applied to the pixels, keeping both for ⌘Z, and refused on a caption', async () => {
    await act('image.addMask')

    await act('image.applyMask')

    expect(mask()).toBeUndefined()
    expect(called('applyMask')).toEqual([['layer-1']])
    expect(called('keepSurfaces').at(-1)?.[0]).toHaveLength(2)
    canvasSteps.undo(WALL)
    expect(mask()).toEqual({ enabled: true, linked: true })
    const { layerId } = (await act('image.addText', { text: 'Hi', x: 0, y: 0 })) as {
      layerId: string
    }
    await act('image.addMask', { layerId })
    await expect(act('image.applyMask', { layerId })).rejects.toThrow(/text or a shape/)
  })

  it('is deleted with its pixels kept, and given back by ⌘Z', async () => {
    await act('image.addMask')

    await act('image.deleteMask')

    expect(mask()).toBeUndefined()
    canvasSteps.undo(WALL)
    expect(mask()).toEqual({ enabled: true, linked: true })
    expect(called('restoreSurfaces')).toEqual([['kept']])
  })

  it('is what the brush paints, and what the view shows alone, only once there is one', async () => {
    await expect(act('image.setTool', { mask: true })).rejects.toThrow(/has no mask/)
    await expect(act('image.setView', { maskAlone: true })).rejects.toThrow(/has no mask/)
    await act('image.addMask')

    const tool = await act('image.setTool', { mask: true })
    const view = await act('image.setView', { maskAlone: true })

    expect(tool).toMatchObject({ paintsMask: true })
    expect(view).toMatchObject({ paintsMask: true, view: { maskAlone: true } })
  })
})

describe('an adjustment layer of the old kind, as a picture saved before holds one', () => {
  const graded = () => {
    const layer = stack().layers.find(one => one.kind === 'adjustment')
    if (layer?.kind !== 'adjustment') throw new Error('no adjustment layer')
    return layer
  }

  // Clipped on Ink, it grades Ink alone: merged down, the wall would be graded with it.
  it('keeps a layer it is clipped on from merging down, saying why', async () => {
    const { layerId: ink } = (await act('image.addLayer', { name: 'Ink' })) as { layerId: string }
    const old = oldAdjustmentLayer('invert')
    await act('image.setLayer', { layerIds: [old], clipped: true })
    const before = steps()

    await expect(act('image.mergeDown', { layerId: ink })).rejects.toThrow(
      /^Wall, Ink: these layers are not seen the same way/,
    )
    expect(refusalAt(WALL, 'mergeDown', [ink])).toBe(i18n.t('layers.mergeLook'))
    expect(steps()).toBe(before)

    await act('image.setLayer', { layerIds: [old], clipped: false })
    await act('image.mergeDown', { layerId: ink })
    expect(names()).toEqual(['Wall', 'invert'])
  })

  it('sets one channel of its levels as one undo step, the others kept', async () => {
    oldAdjustmentLayer('levels')
    const before = steps()

    await act('image.setAdjustment', { channel: 'red', inputWhite: 128, gamma: 1.5 })

    expect(graded().params.levels.red).toMatchObject({ inputWhite: 128, gamma: 1.5 })
    expect(graded().params.levels.rgb.inputWhite).toBe(255)
    expect(steps() - before).toBe(1)
    canvasSteps.undo(WALL)
    expect(graded().params.levels.red.inputWhite).toBe(255)
  })

  it('turns one of the four dials within its range, a slider dragged being one undo step', async () => {
    oldAdjustmentLayer('contrast')
    const before = steps()
    await expect(act('image.setAdjustment', { contrast: 150 })).rejects.toThrow()

    const gesture = newEditGesture()
    for (const contrast of [10, 30, 50]) await act('image.setAdjustment', { contrast }, gesture)

    expect(graded().params.contrast).toBe(50)
    expect(steps() - before).toBe(1)
    canvasSteps.undo(WALL)
    expect(graded().params.contrast).toBe(0)
  })

  it('refuses a field its kind does not read, saying what it reads', async () => {
    oldAdjustmentLayer('threshold')
    await expect(act('image.setAdjustment', { gamma: 2 })).rejects.toThrow(
      /reads threshold, not gamma/,
    )
    await act('image.setAdjustment', { threshold: 90 })
    expect(graded().params.threshold).toBe(90)

    oldAdjustmentLayer('exposure')
    await expect(act('image.setAdjustment', { threshold: 3 })).rejects.toThrow(
      /reads exposure, not threshold/,
    )
    const wall = stack().layers[0]?.id
    await expect(act('image.setAdjustment', { layerId: wall, exposure: 1 })).rejects.toThrow(
      /has no adjustment/,
    )
  })

  it('takes a curve of points', async () => {
    oldAdjustmentLayer('curves')
    const curve = [
      { t: 0, value: 0.1 },
      { t: 0.5, value: 0.7 },
      { t: 1, value: 1 },
    ]

    await act('image.setAdjustment', { curve })

    expect(graded().params.curves.rgb).toEqual(curve)
  })

  it('reads back with image.get what was set, by kind', async () => {
    const added = oldAdjustmentLayer
    const levels = await added('levels')
    await act('image.setAdjustment', { layerId: levels, channel: 'blue', gamma: 2 })
    const curves = await added('curves')
    const curve = [
      { t: 0, value: 0.2 },
      { t: 1, value: 0.9 },
    ]
    await act('image.setAdjustment', { layerId: curves, channel: 'red', curve })
    const hue = await added('hueSaturation')
    await act('image.setAdjustment', { layerId: hue, hue: 120, colorize: true })
    const posterize = await added('posterize')
    await act('image.setAdjustment', { layerId: posterize, tones: 6 })

    const { layers } = (await act('image.get')) as {
      layers: { id: string; adjustment?: string; settings?: Record<string, unknown> }[]
    }
    const settingsOf = (id: string) => layers.find(layer => layer.id === id)?.settings

    expect(settingsOf(levels)).toMatchObject({ levels: { blue: { gamma: 2 }, rgb: { gamma: 1 } } })
    expect(settingsOf(curves)).toMatchObject({ curves: { red: curve } })
    expect(settingsOf(hue)).toEqual({ hue: 120, saturation: 0, lightness: 0, colorize: true })
    expect(settingsOf(posterize)).toEqual({ tones: 6 })
  })
})

describe('the adjustments of a layer', () => {
  type Reported = {
    adjustmentId?: string
    selectedAdjustment: { layerId: string; adjustmentId: string } | null
    layers: { id: string; adjustments?: Record<string, unknown>[]; collapsed?: boolean }[]
  }
  // `as`: actions answer `unknown`; `image.get` reports a picture as `Reported` reads it.
  const get = async () => (await act('image.get')) as Reported
  const wall = () => stack().layers[0]
  const kinds = () => (wall()?.adjustments ?? []).map(one => one.kind)
  const add = async (input: Record<string, unknown>) =>
    // `as`: `image.addAdjustment` answers what `image.get` does, its new adjustment's id beside.
    ((await act('image.addAdjustment', input)) as Reported).adjustmentId ?? ''
  // `as`: an action that makes a layer answers its id (`layerId`) beside what `image.get` does.
  const made = async (name: string, input: Record<string, unknown> = {}) =>
    ((await act(name, input)) as { layerId: string }).layerId

  it('adds one to the active layer — no layer in the stack — and selects it, as one undo step', async () => {
    const id = await add({ kind: 'curves' })

    expect(stack().layers).toHaveLength(1)
    expect(wall()?.adjustments).toEqual([
      expect.objectContaining({ id, kind: 'curves', visible: true, opacity: 1 }),
    ])
    expect((await get()).selectedAdjustment).toEqual({ layerId: wall()?.id, adjustmentId: id })
    expect(steps()).toBe(1)
    canvasSteps.undo(WALL)
    expect(kinds()).toEqual([])
  })

  it('takes its settings as it is added, refusing one its kind does not read', async () => {
    await add({ kind: 'threshold', threshold: 90 })
    expect(wall()?.adjustments?.[0]?.params.threshold).toBe(90)

    await expect(add({ kind: 'exposure', gamma: 2 })).rejects.toThrow(/reads exposure, not gamma/)
  })

  it('sets the one selected — its settings, eye and opacity — a slider dragged being one step', async () => {
    await add({ kind: 'exposure' })
    await act('image.setAdjustment', { exposure: 1 })
    const before = steps()
    const gesture = newEditGesture()
    for (const opacity of [0.2, 0.4, 0.6]) await act('image.setAdjustment', { opacity }, gesture)
    await act('image.setAdjustment', { visible: false })

    expect(steps() - before).toBe(2)
    expect((await get()).layers[0]?.adjustments).toEqual([
      expect.objectContaining({
        kind: 'exposure',
        opacity: 0.6,
        visible: false,
        settings: { exposure: 1 },
      }),
    ])
  })

  it('asks which one when the layer has several and none is selected', async () => {
    await add({ kind: 'curves' })
    const contrast = await add({ kind: 'contrast' })
    await act('image.selectLayers', { layerIds: [wall()?.id] })

    expect((await get()).selectedAdjustment).toBeNull()
    await expect(act('image.setAdjustment', { contrast: 10 })).rejects.toThrow(
      /several adjustments/,
    )
    await act('image.setAdjustment', { adjustmentId: contrast, contrast: 10 })
    expect(wall()?.adjustments?.[1]?.params.contrast).toBe(10)
  })

  it('chains them in their order, moves and deletes one, each one step that ⌘Z takes back', async () => {
    await add({ kind: 'curves' })
    await add({ kind: 'contrast' })
    const invert = await add({ kind: 'invert' })
    expect(kinds()).toEqual(['curves', 'contrast', 'invert'])

    await act('image.moveAdjustment', { adjustmentId: invert, index: 0 })
    expect(kinds()).toEqual(['invert', 'curves', 'contrast'])
    // The one selected, which the Delete key takes.
    await act('image.removeAdjustment')
    expect(kinds()).toEqual(['curves', 'contrast'])
    expect((await get()).selectedAdjustment).toBeNull()

    canvasSteps.undo(WALL)
    expect(kinds()).toEqual(['invert', 'curves', 'contrast'])
  })

  it('refuses a setting it already has, pushing no step', async () => {
    await add({ kind: 'exposure' })
    const before = steps()

    await expect(act('image.setAdjustment', { visible: true })).rejects.toThrow(/already is so/)
    await expect(act('image.setAdjustment', { opacity: 1 })).rejects.toThrow(/already is so/)
    expect(steps()).toBe(before)
  })

  it('keeps the one selected when another of the layer is deleted', async () => {
    const curves = await add({ kind: 'curves' })
    const invert = await add({ kind: 'invert' })
    await act('image.selectAdjustment', { adjustmentId: curves })

    await act('image.removeAdjustment', { adjustmentId: invert })

    expect((await get()).selectedAdjustment).toEqual({
      layerId: wall()?.id,
      adjustmentId: curves,
    })
  })

  // Picked under the layer armed then: armed again by an undo, the layer is what is picked.
  it('lets go of the one selected once another layer is armed, an undo arming its own again', async () => {
    await add({ kind: 'invert' })
    await act('image.addLayer', { name: 'Ink' })
    expect((await get()).selectedAdjustment).toBeNull()

    canvasSteps.undo(WALL)

    expect(stack().activeLayerId).toBe(wall()?.id)
    expect((await get()).selectedAdjustment).toBeNull()
  })

  // They grade what the group composes: taken apart, its layers would no longer show them.
  it('keeps a group that carries one from being ungrouped, saying why', async () => {
    const group = await made('image.groupLayers')
    await add({ layerId: group, kind: 'invert' })
    const before = steps()

    await expect(act('image.ungroupLayer', { layerId: group })).rejects.toThrow(
      /changes how its layers are seen/,
    )
    expect(refusalAt(WALL, 'ungroup', [group])).toBe(i18n.t('layers.ungroupLook'))
    expect(steps()).toBe(before)

    // Switched off, it grades nothing: taken apart, the picture is the same.
    await act('image.setAdjustment', { layerId: group, visible: false })
    expect(refusalAt(WALL, 'ungroup', [group])).toBeNull()
  })

  it('refuses an adjustment layer of the old kind, and greys the row saying why', async () => {
    oldAdjustmentLayer('exposure')

    await expect(add({ kind: 'curves' })).rejects.toThrow(/adjustment layer, a grading itself/)
    expect(refusalAt(WALL, 'addAdjustment')).toBe(i18n.t('adjustment.noneOn'))
  })

  it('sends Delete to the adjustment selected, and to the layers otherwise', async () => {
    expect(removalOf(WALL)).toBe('remove')
    expect(refusalAt(WALL, 'removeAdjustment')).toBe(i18n.t('adjustment.noneSelected'))

    await add({ kind: 'invert' })

    expect(removalOf(WALL)).toBe('removeAdjustment')
    expect(refusalAt(WALL, 'removeAdjustment')).toBeNull()
  })

  it('folds under its layer, and is reported folded', async () => {
    await add({ kind: 'invert' })
    await act('image.foldLayer', { layerId: wall()?.id, collapsed: true })

    expect((await get()).layers[0]?.collapsed).toBe(true)
  })

  // A picture saved flat would lose them: a layer that carries one needs the layered save.
  it('keeps a layer with one from being saved as a plain picture', async () => {
    const layer = wall()
    if (!layer) throw new Error('no wall')
    expect(drawsPlain(layer)).toBe(true)

    await add({ kind: 'invert' })
    expect(drawsPlain(wall() ?? layer)).toBe(false)
  })

  it('merges into the layer below with their grading baked, the merged layer keeping none', async () => {
    await add({ kind: 'invert' })
    const ink = await made('image.addLayer', { name: 'Ink' })
    await add({ kind: 'curves' })
    expect(kinds()).toEqual(['invert'])

    await act('image.mergeDown')

    expect(stack().layers).toHaveLength(1)
    expect(wall()?.adjustments).toBeUndefined()
    expect(called('mergeInto')).toEqual([[wall()?.id, [ink]]])
  })

  // A group's adjustments grade what it composes: no member's pixels carry them.
  it('refuses to merge a layer out from under a graded group, saying why', async () => {
    const ink = await made('image.addLayer', { name: 'Ink' })
    const group = await made('image.groupLayers', { layerIds: [ink] })
    await add({ layerId: group, kind: 'blackWhite' })
    const ids = [wall()?.id ?? '', ink]
    const before = steps()

    await expect(act('image.mergeDown', { layerIds: ids })).rejects.toThrow(
      /these layers are not seen the same way/,
    )
    expect(refusalAt(WALL, 'mergeDown', ids)).toBe(i18n.t('layers.mergeLook'))
    expect(steps()).toBe(before)

    // Switched off, it grades nothing: the merge loses nothing.
    await act('image.setAdjustment', { layerId: group, visible: false })
    expect(refusalAt(WALL, 'mergeDown', ids)).toBeNull()
  })

  describe('on a page without WebGL 2', () => {
    beforeEach(() => {
      const entry = canvasEntryOf(WALL)
      if (!entry) throw new Error('not held')
      releases.push(
        holdCanvasHost(entry.generation, fakeCanvasHost(calls, { gradesPixels: () => false })),
      )
    })

    // Their passes are GLSL ES 3.00: a bake there would write the layer wrong and drop them.
    it('refuses what would draw them into pixels — merges, a flatten, a .psd — saying why', async () => {
      await add({ kind: 'invert' })
      const ink = await made('image.addLayer', { name: 'Ink' })
      const both = [wall()?.id ?? '', ink]
      const noWebGL = i18n.t('layers.gradeNoWebGL')

      await expect(act('image.mergeDown')).rejects.toThrow(/no WebGL 2/)
      await expect(act('image.mergeDown', { layerIds: both })).rejects.toThrow(/no WebGL 2/)
      await expect(act('image.flatten')).rejects.toThrow(/no WebGL 2/)
      await expect(act('image.exportPsd')).rejects.toThrow(/no WebGL 2/)
      expect(refusalAt(WALL, 'mergeDown')).toBe(noWebGL)
      expect(refusalAt(WALL, 'flatten')).toBe(noWebGL)
      expect(refusalAt(WALL, 'exportPsd')).toBe(noWebGL)
      expect(called('mergeInto')).toEqual([])
    })

    // A `.psd` reads every layer alone, hidden ones too, through its adjustments.
    it('refuses a .psd while a hidden layer carries a shown adjustment', async () => {
      const ink = await made('image.addLayer', { name: 'Ink' })
      await add({ layerId: ink, kind: 'invert' })
      await act('image.setLayer', { layerIds: [ink], visible: false })

      expect(refusalAt(WALL, 'exportPsd')).toBe(i18n.t('layers.gradeNoWebGL'))
      expect(refusalAt(WALL, 'flatten')).toBeNull()
      // Named once, though a .psd reads it alone and in the picture too.
      await expect(act('image.exportPsd')).rejects.toThrow(/^Ink carries adjustments/)
    })

    // A flat export is the picture as the screen composes it, its gradings drawn in.
    it('refuses a flat export of a graded picture, drawing nothing', async () => {
      await add({ kind: 'invert' })

      expect(refusalAt(WALL, 'exportJpeg')).toBe(i18n.t('layers.gradeNoWebGL'))
      await expect(act('image.exportPng')).rejects.toThrow(/no WebGL 2/)
      expect(called('flatten')).toEqual([])
    })

    it('lets the same merge run once nothing is graded', async () => {
      await act('image.addLayer', { name: 'Ink' })

      await act('image.mergeDown')

      expect(stack().layers).toHaveLength(1)
    })
  })

  // The new group lands where the topmost stood: a layer taken from under a graded group there
  // would lose its grading, which a drag by hand may do, never a group made of a selection.
  it('refuses to group a layer out from under a graded group, saying why', async () => {
    const ink = await made('image.addLayer', { name: 'Ink' })
    const graded = await made('image.groupLayers', { layerIds: [ink] })
    await add({ layerId: graded, kind: 'hueSaturation' })
    const sky = await made('image.addLayer', { name: 'Sky', above: graded })
    const ids = [ink, sky]
    const before = steps()

    await expect(act('image.groupLayers', { layerIds: ids })).rejects.toThrow(
      /these layers are not seen the same way/,
    )
    expect(refusalAt(WALL, 'group', ids)).toBe(i18n.t('layers.groupLook'))
    expect(steps()).toBe(before)
    // Moved out by hand, it is the hand's choice.
    await act('image.moveLayer', { layerIds: [ink], parentId: null })
    expect(parentIdOf(stack(), ink)).toBeNull()
  })

  // Added under a folded group, its new row is shown: the one picked, which Details shows.
  it('opens every fold over the one it adds', async () => {
    const ink = await made('image.addLayer', { name: 'Ink' })
    const outer = await made('image.groupLayers', { layerIds: [ink] })
    await act('image.addAdjustment', { layerId: ink, kind: 'invert' })
    await act('image.foldLayer', { layerId: ink, collapsed: true })
    await act('image.foldLayer', { layerId: outer, collapsed: true })

    await act('image.addAdjustment', { layerId: ink, kind: 'curves' })

    const folds = (id: string) => {
      const layer = layerById(stack(), id)
      return layer && folded(layer)
    }
    expect(folds(outer)).toBe(false)
    expect(folds(ink)).toBe(false)
  })

  // Read back from the stack, a redo would bring back the pick its undo had left behind.
  it('lets go of the one selected once an undo takes it away, a redo leaving none', async () => {
    await add({ kind: 'invert' })
    expect((await get()).selectedAdjustment).not.toBeNull()

    canvasSteps.undo(WALL)
    expect((await get()).selectedAdjustment).toBeNull()
    canvasSteps.redo(WALL)

    expect(kinds()).toEqual(['invert'])
    expect((await get()).selectedAdjustment).toBeNull()
  })
})

describe('several layers picked', () => {
  /** Ink and Sky added over the wall, Sky armed: `ids` by name, bottom first. */
  async function threeLayers(): Promise<Record<string, string>> {
    const { layerId: ink } = (await act('image.addLayer', { name: 'Ink' })) as { layerId: string }
    const { layerId: sky } = (await act('image.addLayer', { name: 'Sky' })) as { layerId: string }
    const wall = stack().layers[0]?.id ?? ''
    return { wall, ink, sky }
  }

  const picked = async () =>
    ((await act('image.get')) as { selectedLayerIds: string[] }).selectedLayerIds

  it('picks, adds, takes away, runs a range and picks all — the last one armed, no step', async () => {
    const { wall, ink, sky } = await threeLayers()
    const before = steps()

    await act('image.selectLayers', { layerIds: [wall, ink] })
    expect(await picked()).toEqual([wall, ink])
    expect(stack().activeLayerId).toBe(ink)

    await act('image.selectLayers', { layerIds: [sky], mode: 'add' })
    expect(await picked()).toEqual([wall, ink, sky])

    await act('image.selectLayers', { layerIds: [sky], mode: 'remove' })
    expect(await picked()).toEqual([wall, ink])

    // From the armed layer to the one named, as the list runs: top first.
    await act('image.selectLayers', { layerIds: [ink] })
    await act('image.selectLayers', { layerIds: [wall], mode: 'range' })
    expect(await picked()).toEqual([ink, wall])

    await act('image.selectLayers', { mode: 'all' })
    expect(await picked()).toEqual([sky, ink, wall])
    expect(stack().activeLayerId).toBe(wall)
    expect(steps()).toBe(before)
  })

  it('keeps one layer armed, and drops the pick once another is armed', async () => {
    const { wall, ink } = await threeLayers()
    await act('image.selectLayers', { layerIds: [ink] })

    await expect(act('image.selectLayers', { layerIds: [ink], mode: 'remove' })).rejects.toThrow(
      /keeps one layer active/,
    )
    await act('image.selectLayers', { layerIds: [wall, ink] })
    await act('image.addLayer', { name: 'New' })
    expect(await picked()).toEqual([stack().activeLayerId])
  })

  it('deletes them in one step, and never every layer to paint on', async () => {
    const { wall, ink, sky } = await threeLayers()
    await act('image.selectLayers', { layerIds: [ink, sky] })
    const before = steps()

    await act('image.removeLayer')
    expect(names()).toEqual(['Wall'])
    expect(steps()).toBe(before + 1)
    canvasSteps.undo(WALL)
    expect(names()).toEqual(['Wall', 'Ink', 'Sky'])

    await expect(act('image.removeLayer', { layerIds: [wall, ink, sky] })).rejects.toThrow(
      /Deleting Wall, Ink, Sky would leave no layer to paint on/,
    )
  })

  it('duplicates each above itself in one step, the copies picked, the top one armed', async () => {
    const { ink, sky } = await threeLayers()
    await act('image.selectLayers', { layerIds: [ink, sky] })

    const { layerIds } = (await act('image.duplicateLayer')) as { layerIds: string[] }
    const copy = (name: string) => i18n.t('layers.copyName', { name })
    expect(names()).toEqual(['Wall', 'Ink', copy('Ink'), 'Sky', copy('Sky')])
    expect(await picked()).toEqual(layerIds)
    expect(stack().activeLayerId).toBe(layerIds.at(-1))
    expect(called('copyInto')).toHaveLength(2)
    await expect(act('image.duplicateLayer', { name: 'Twin' })).rejects.toThrow(/names one copy/)
  })

  it('groups layers from different levels where the topmost stood, and takes groups apart', async () => {
    const { wall, ink, sky } = await threeLayers()
    const { layerId: inner } = (await act('image.groupLayers', { layerIds: [ink] })) as {
      layerId: string
    }

    // Ink sits in a group, Wall at the top level: both go into one group, where Ink stood.
    const { layerId: outer } = (await act('image.groupLayers', { layerIds: [wall, ink] })) as {
      layerId: string
    }
    expect(stack().layers.map(layer => layer.id)).toEqual([inner, sky])
    expect(allLayers(stack().layers).map(layer => layer.id)).toEqual([inner, outer, wall, ink, sky])

    await expect(act('image.ungroupLayer', { layerIds: [outer, sky] })).rejects.toThrow(
      /Sky is not a group/,
    )
    await act('image.ungroupLayer', { layerIds: [outer, inner] })
    expect(names()).toEqual(['Wall', 'Ink', 'Sky'])
  })

  // Édition › Dégrouper and ⇧⌘G read the picks, the panel's menu names them: all three offer it,
  // and take the group apart, the layer picked inside it coming out with the rest.
  it('ungroups a group picked with a layer inside it, from Édition and from the panel', async () => {
    const { ink } = await threeLayers()
    const { layerId: group } = (await act('image.groupLayers', { layerIds: [ink] })) as {
      layerId: string
    }
    await act('image.selectLayers', { layerIds: [group, ink] })

    expect(refusalAt(WALL, 'ungroup')).toBeNull()
    await act('image.ungroupLayer')
    expect(names()).toEqual(['Wall', 'Ink', 'Sky'])

    await act('image.undo')
    expect(refusalAt(WALL, 'ungroup', [group, ink])).toBeNull()
    await act('image.ungroupLayer', { layerIds: [group, ink] })
    expect(names()).toEqual(['Wall', 'Ink', 'Sky'])
    expect(refusalAt(WALL, 'ungroup', [ink])).toBe(i18n.t('layers.ungroupNone'))
  })

  it('merges several into the bottom one, where and as the topmost was, in one step', async () => {
    const { wall, ink, sky } = await threeLayers()
    await act('image.selectLayers', { layerIds: [wall, sky] })
    const before = steps()

    await act('image.mergeDown')
    expect(names()).toEqual(['Ink', 'Sky'])
    expect(stack().layers[1]?.id).toBe(wall)
    expect(called('mergeInto')).toEqual([[wall, [sky]]])
    expect(steps()).toBe(before + 1)
    canvasSteps.undo(WALL)
    expect(stack().layers.map(layer => layer.id)).toEqual([wall, ink, sky])
  })

  it('refuses to merge a group or an adjustment among them, naming it', async () => {
    const { ink } = await threeLayers()
    const grade = oldAdjustmentLayer('invert')

    await expect(act('image.mergeDown', { layerIds: [ink, grade] })).rejects.toThrow(
      /is a group or an adjustment layer/,
    )
  })

  // Merged, a hidden layer would show, or leave the stack unseen: it stays where it is, as it is.
  it('leaves a hidden one out of the merge, in the stack as it was', async () => {
    const { wall, ink, sky } = await threeLayers()
    await act('image.setLayer', { layerIds: [sky], visible: false })

    await act('image.mergeDown', { layerIds: [wall, ink, sky] })

    expect(stack().layers.map(layer => [layer.id, layer.visible])).toEqual([
      [wall, true],
      [sky, false],
    ])
    expect(called('mergeInto')).toEqual([[wall, [ink]]])
  })

  it('refuses a merge with fewer than two shown, saying why', async () => {
    const { wall, ink } = await threeLayers()
    await act('image.setLayer', { layerIds: [ink], visible: false })
    const before = steps()

    await expect(act('image.mergeDown', { layerIds: [wall, ink] })).rejects.toThrow(
      /a hidden one never goes into it/,
    )
    await expect(act('image.mergeDown', { layerId: ink })).rejects.toThrow(
      /a hidden one never goes into it/,
    )
    expect(refusalAt(WALL, 'mergeDown', [ink])).toBe(i18n.t('layers.mergeHidden'))
    expect(steps()).toBe(before)
    expect(called('mergeInto')).toEqual([])
  })

  it('refuses to merge into a layer whose pixels are locked, naming it', async () => {
    const { wall, ink } = await threeLayers()
    await act('image.setLayer', { layerIds: [wall], locked: { pixels: true } })

    await expect(act('image.mergeDown', { layerId: ink })).rejects.toThrow(
      /^Wall, the layer the merge draws into, has its pixels locked/,
    )
    expect(refusalAt(WALL, 'mergeDown', [ink])).toBe(i18n.t('layers.mergeLocked'))
    expect(called('mergeInto')).toEqual([])
  })

  // Its look depends on what is under it, which the pixels its look is baked into cannot keep.
  it('refuses to merge into a layer in another blend, naming it', async () => {
    const { wall, ink } = await threeLayers()
    await act('image.setLayer', { layerIds: [wall], blend: 'multiply' })

    await expect(act('image.mergeDown', { layerId: ink })).rejects.toThrow(
      /^Wall, the layer the merge draws into, is in a blend other than normal/,
    )
    expect(refusalAt(WALL, 'mergeDown', [ink])).toBe(i18n.t('layers.mergeBlend'))
    expect(called('mergeInto')).toEqual([])
  })

  // Its pixels drawn into a line, the merge would have nowhere to lay the others.
  it('refuses to merge into a layer scaled to nothing, naming it', async () => {
    const { wall, ink } = await threeLayers()
    const crushed = layerById(stack(), wall)
    if (!crushed) throw new Error('no wall')
    runCanvasCommand(WALL, setLayerTransform(wall, { ...crushed.transform, scaleY: 0 }))

    await expect(act('image.mergeDown', { layerId: ink })).rejects.toThrow(
      /^Wall, the layer the merge draws into, .*scaled to nothing/,
    )
    await expect(act('image.mergeDown', { layerIds: [wall, ink] })).rejects.toThrow(/^Wall, the/)
    expect(refusalAt(WALL, 'mergeDown', [ink])).toBe(i18n.t('layers.mergeCrushed'))
    expect(called('mergeInto')).toEqual([])
  })

  it('sets a field on all of them as one step', async () => {
    const { ink, sky } = await threeLayers()
    const before = steps()

    await act('image.setLayer', { layerIds: [ink, sky], opacity: 0.5, blend: 'multiply' })
    const set = [ink, sky].map(id => layerById(stack(), id))
    expect(set.map(layer => [layer?.opacity, layer?.blend])).toEqual([
      [0.5, 'multiply'],
      [0.5, 'multiply'],
    ])
    expect(steps()).toBe(before + 1)
  })

  it('moves them as one block, in their order, and leaves a block already there alone', async () => {
    const { wall, ink, sky } = await threeLayers()

    await act('image.moveLayer', { layerIds: [wall, ink], parentId: null })
    expect(stack().layers.map(layer => layer.id)).toEqual([sky, wall, ink])

    const before = steps()
    await act('image.moveLayer', { layerIds: [wall, ink], parentId: null, index: 1 })
    expect(steps()).toBe(before)
    await expect(act('image.moveLayer', { layerIds: [wall], step: 'up' })).rejects.toThrow(
      /step moves one layer/,
    )
  })

  it('nudges them together, and names a locked one rather than leave it behind', async () => {
    const { ink, sky } = await threeLayers()
    await act('image.selectLayers', { layerIds: [ink, sky] })

    await act('image.nudge', { dx: 2, dy: -1 })
    const at = (id: string) => layerById(stack(), id)?.transform
    expect([at(ink)?.x, at(ink)?.y, at(sky)?.x, at(sky)?.y]).toEqual([2, -1, 2, -1])

    await act('image.setLayer', { layerId: ink, locked: { position: true } })
    await expect(act('image.nudge', { dx: 1, dy: 0 })).rejects.toThrow(/Ink’s position is locked/)
  })

  it('carries every picked layer with the move tool, one step for the drag', async () => {
    const { wall, ink, sky } = await threeLayers()
    await act('image.selectLayers', { layerIds: [ink, sky] })
    const before = steps()
    const layers = layerPort(() => WALL)

    layers.beginDrag()
    layers.translate(sky, 3, 1)
    layers.translate(sky, 5, 2)
    layers.endDrag()

    const at = (id: string) => {
      const transform = layerById(stack(), id)?.transform
      return [transform?.x, transform?.y]
    }
    expect([at(ink), at(sky), at(wall)]).toEqual([
      [5, 2],
      [5, 2],
      [0, 0],
    ])
    expect(steps()).toBe(before + 1)
  })

  it('moves nothing with the move tool over a padlocked layer, and says which', async () => {
    const { wall, sky } = await threeLayers()
    await act('image.setLayer', { layerId: wall, locked: { position: true } })
    await act('image.selectLayers', { layerIds: [wall, sky] })
    const before = steps()
    const layers = layerPort(() => WALL)

    layers.beginDrag()
    layers.translate(sky, 3, 1)
    layers.endDrag()

    expect(steps()).toBe(before)
    expect(useLogStore.getState().entries[0]?.text).toContain('Wall')
    expect(useLogStore.getState().entries[0]?.text).toContain(i18n.t('layers.moveLocked'))
  })

  /** Where the corner of a layer's own pixels is seen in the picture, under its groups. */
  const cornerOf = (id: string): Point => {
    const layer = layerById(stack(), id)
    if (!layer) throw new Error(`no layer ${id}`)
    return applyTo(placementOf(stack(), layer), { x: 0, y: 0 })
  }

  /** How far a layer was seen to move since `before`, rounded off the float's drift. */
  const movedSince = (id: string, before: Point): number[] => {
    const after = cornerOf(id)
    return [after.x - before.x, after.y - before.y].map(step => Math.round(step * 1e6) / 1e6 + 0)
  }

  /** `sky` alone in a group set as `group`, armed again. */
  async function skyInGroup(sky: string, group: Record<string, unknown>): Promise<void> {
    const { layerId } = (await act('image.groupLayers', { layerIds: [sky] })) as {
      layerId: string
    }
    await act('image.setLayer', { layerId, ...group })
  }

  // The engine hands the dragged layer's place in ITS groups' space: a layer at the top and one in
  // a turned group parted ways when the same step was added to both.
  it('carries picked layers by the same step on screen, whatever their groups do', async () => {
    const { ink, sky } = await threeLayers()
    await skyInGroup(sky, { rotation: 90 })
    const layers = layerPort(() => WALL)

    await act('image.selectLayers', { layerIds: [sky, ink] })
    let starts = [cornerOf(ink), cornerOf(sky)]
    layers.beginDrag()
    layers.translate(ink, 3, 1)
    layers.endDrag()
    expect([movedSince(ink, starts[0]), movedSince(sky, starts[1])]).toEqual([
      [3, 1],
      [3, 1],
    ])

    // Dragged by the one in the group: a step along its x is a step down the picture.
    await act('image.selectLayers', { layerIds: [ink, sky] })
    starts = [cornerOf(ink), cornerOf(sky)]
    const from = layerById(stack(), sky)?.transform ?? { x: 0, y: 0 }
    layers.beginDrag()
    layers.translate(sky, from.x + 2, from.y)
    layers.endDrag()
    expect([movedSince(ink, starts[0]), movedSince(sky, starts[1])]).toEqual([
      [0, 2],
      [0, 2],
    ])
  })

  // The arrows promise picture pixels: under a turned or scaled group, its own x/y are not those.
  it.each([
    ['turned', { rotation: 90 }],
    ['halved', { scaleX: 0.5, scaleY: 0.5 }],
  ])('nudges a layer of a %s group by picture pixels', async (_, group) => {
    const { sky } = await threeLayers()
    await skyInGroup(sky, group)
    await act('image.selectLayers', { layerIds: [sky] })
    const before = cornerOf(sky)

    await act('image.nudge', { dx: 2, dy: -1 })

    expect(movedSince(sky, before)).toEqual([2, -1])
  })
})

describe('turning, mirroring and resampling a picture', () => {
  it('turns a quarter left and right through the engine, and half a turn without it', async () => {
    await act('image.rotate', { turn: 'right' })
    expect([stack().width, stack().height]).toEqual([4, 8])
    expect(called('turnQuarter')).toEqual([[true]])

    await act('image.rotate', { turn: 'left' })
    expect([stack().width, stack().height]).toEqual([8, 4])

    await act('image.rotate', { turn: 'half' })
    const transform = stack().layers[0]?.transform
    expect([transform?.scaleX, transform?.scaleY]).toEqual([-1, -1])
    expect(called('turnQuarter')).toHaveLength(2)
    canvasSteps.undo(WALL)
    expect(stack().layers[0]?.transform.scaleX).toBe(1)
  })

  it('turns the guides with the picture', async () => {
    runCanvasCommand(WALL, addGuide({ id: 'g', axis: 'x', position: 2 }))

    await act('image.rotate', { turn: 'right' })
    expect(stack().guides).toEqual([{ id: 'g', axis: 'y', position: 2 }])
  })

  it('mirrors the picture, or the selected layers each in place, refusing a locked one', async () => {
    await act('image.flip', { axis: 'horizontal' })
    expect(stack().layers[0]?.transform.scaleX).toBe(-1)

    const { layerId } = (await act('image.addLayer', { name: 'Ink' })) as { layerId: string }
    await act('image.flip', { axis: 'vertical', layers: true })
    expect(layerById(stack(), layerId)?.transform.scaleY).toBe(-1)
    expect(stack().layers[0]?.transform.scaleY).toBe(1)

    await act('image.setLayer', { layerId, locked: { position: true } })
    await expect(act('image.flip', { axis: 'vertical', layers: true })).rejects.toThrow(
      /Ink’s position is locked/,
    )
  })

  it('resamples to a size, the other side in proportion, the pixels through the engine', async () => {
    await act('image.resizeImage', { width: 16 })
    expect([stack().width, stack().height]).toEqual([16, 8])
    expect(called('resampleSurfaces')).toEqual([[{ width: 16, height: 8 }]])

    await act('image.resizeImage', { scale: 0.5 })
    expect([stack().width, stack().height]).toEqual([8, 4])
    await expect(act('image.resizeImage', { scale: 10000 })).rejects.toThrow(/1 to 2048/)
    await expect(act('image.resizeImage', {})).rejects.toThrow(/Name the new size/)
  })

  it('keeps the side worked out in proportion a pixel at least, as Details shows it', async () => {
    await act('image.resizeImage', { width: 64, height: 4 })
    await act('image.resizeImage', { width: 1 })

    expect([stack().width, stack().height]).toEqual([1, 1])
  })
})
