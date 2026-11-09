import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { registerActions, runAction } from '@/core/actions/registry'
import { newEditGesture } from '@/core/gesture'
import { groupLayer, layerById, pixelLayer, type CanvasState } from '@/engines/canvas/canvasState'
import { defaultStyle } from '@/engines/canvas/layerStyles'
import { i18n } from '@/i18n/i18n'
import {
  canvasEntryOf,
  canvasSteps,
  forgetCanvas,
  holdCanvas,
  markCanvasReady,
} from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useFrontDocument, documentId } from '@/features/shell/documents'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'
import { refusalAt } from './imageMenus'

const WALL = 'Textures/Wall.png'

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

const wall = () => layerById(stack(), 'layer-1')
const steps = () => canvasEntryOf(WALL)?.history.past.length ?? 0

/** The wall held with `layers`, its engine a double and its pixels read. */
function holding(layers: CanvasState['layers'], active = 'layer-1'): void {
  holdCanvas(WALL, { ...stack(), layers, activeLayerId: active }, [])
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  releases.push(holdCanvasHost(entry.generation, fakeCanvasHost()))
  markCanvasReady(entry.generation)
}

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  const pixels = new Uint8ClampedArray(8 * 4 * 4).fill(255)
  const png = new Uint8Array(encodePng({ width: 8, height: 4, pixels }))
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: png }), roles: {} })
  await ensurePicture(WALL)
  holding([pixelLayer('layer-1', 'Wall')])
  useFrontDocument.setState({ id: documentId('image', WALL) })
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
  useFrontDocument.setState({ id: null })
})

describe('setting a layer style', () => {
  it('adds a missing style at Photoshop’s defaults, switched on, then what the call names, as one step', async () => {
    await act('image.setLayerStyle', { style: 'dropShadow', distance: 12, color: '#ff0000' })

    expect(wall()?.styles?.dropShadow).toEqual({
      ...defaultStyle('dropShadow'),
      distance: 12,
      color: 0xff0000,
    })
    expect(steps()).toBe(1)
    canvasSteps.undo(WALL)
    expect(wall()?.styles).toBeUndefined()
  })

  it('keeps what a call leaves out, and switches a style off without losing it', async () => {
    await act('image.setLayerStyle', { style: 'stroke', size: 8, position: 'inside' })
    await act('image.setLayerStyle', { style: 'stroke', enabled: false })

    expect(wall()?.styles?.stroke).toMatchObject({ enabled: false, size: 8, position: 'inside' })
  })

  it('merges a slider dragged into one step', async () => {
    const gesture = newEditGesture()
    for (const opacity of [0.2, 0.4, 0.6])
      await act('image.setLayerStyle', { style: 'outerGlow', opacity }, gesture)

    expect(steps()).toBe(1)
    expect(wall()?.styles?.outerGlow?.opacity).toBe(0.6)
  })

  it('refuses a field the kind does not read, and a value out of its range', async () => {
    await expect(act('image.setLayerStyle', { style: 'stroke', angle: 30 })).rejects.toThrow(
      'A stroke reads size, position, color, opacity, not angle',
    )
    await expect(act('image.setLayerStyle', { style: 'dropShadow', opacity: 2 })).rejects.toThrow()
    // A shadow may have no size; a stroke of none would draw nothing.
    await expect(act('image.setLayerStyle', { style: 'stroke', size: 0 })).rejects.toThrow(
      "A stroke's size is 1 to 250, not 0",
    )
    expect(wall()?.styles).toBeUndefined()
  })

  it('refuses a layer with no pixels of its own, in the words of the rule', async () => {
    holding([groupLayer('g', 'Group', [pixelLayer('layer-1', 'Wall')])])

    await expect(act('image.setLayerStyle', { layerId: 'g', style: 'stroke' })).rejects.toThrow(
      'Group is a group or an adjustment layer: only pixel, text and shape layers wear styles',
    )
  })

  it('is reported by image.get, each kind with its switch and the settings it reads', async () => {
    await act('image.setLayerStyle', { style: 'colorOverlay', blend: 'multiply' })
    // `as`: image.get answers the picture's report, read here as its layers' fields.
    const got = (await act('image.get')) as { layers: Record<string, unknown>[] }

    expect(got.layers[0]).toMatchObject({
      fillOpacity: 1,
      styles: {
        colorOverlay: { enabled: true, color: '#ff0000', blend: 'multiply', opacity: 1 },
      },
    })
    // `as`: a layer's report holds its styles by kind, each an object of its settings.
    const overlay = (got.layers[0]?.styles as Record<string, object>).colorOverlay
    expect(Object.keys(overlay ?? {})).toEqual(['enabled', 'color', 'blend', 'opacity'])
  })
})

describe('removing a layer style', () => {
  it('takes one style away, or all of them, each as one step', async () => {
    await act('image.setLayerStyle', { style: 'stroke' })
    await act('image.setLayerStyle', { style: 'innerGlow' })
    await act('image.setLayerStyle', { style: 'dropShadow' })

    await act('image.removeLayerStyle', { style: 'stroke' })
    expect(Object.keys(wall()?.styles ?? {})).toEqual(['innerGlow', 'dropShadow'])
    await act('image.removeLayerStyle', { all: true })
    expect(wall()?.styles).toBeUndefined()
    canvasSteps.undo(WALL)
    expect(Object.keys(wall()?.styles ?? {})).toEqual(['innerGlow', 'dropShadow'])
  })

  it('takes the style selected when none is named, else the only one, else asks', async () => {
    await act('image.setLayerStyle', { style: 'stroke' })
    await act('image.setLayerStyle', { style: 'innerGlow' })
    await act('image.selectLayerStyle', { style: 'stroke' })

    await act('image.removeLayerStyle')
    expect(Object.keys(wall()?.styles ?? {})).toEqual(['innerGlow'])
    // The pick went with it: the layer's only style is meant now.
    expect(useCanvasViews.getState().sessions[WALL]?.part).toBeUndefined()
    await act('image.setLayerStyle', { style: 'dropShadow' })
    await act('image.selectLayers', { layerIds: ['layer-1'] })
    await expect(act('image.removeLayerStyle')).rejects.toThrow('Wall wears several styles')
    await act('image.removeLayerStyle', { style: 'dropShadow' })
    await act('image.removeLayerStyle')
    expect(wall()?.styles).toBeUndefined()
  })

  it('refuses a style the layer does not have, and a layer with none', async () => {
    await expect(act('image.removeLayerStyle')).rejects.toThrow('Wall has no style')
    await act('image.setLayerStyle', { style: 'stroke' })
    await expect(act('image.removeLayerStyle', { style: 'dropShadow' })).rejects.toThrow(
      'Wall has no such style',
    )
    await expect(act('image.removeLayerStyle', { style: 'stroke', all: true })).rejects.toThrow(
      'not both',
    )
  })
})

describe('selecting a layer style', () => {
  it('picks a style added, as Details then shows it, and one named; the layer again lets it go', async () => {
    await act('image.setLayerStyle', { style: 'stroke' })
    expect(useCanvasViews.getState().sessions[WALL]?.part).toEqual({ kind: 'style', id: 'stroke' })
    // Setting one held already leaves the pick where it is.
    await act('image.selectLayers', { layerIds: ['layer-1'] })
    await act('image.setLayerStyle', { style: 'stroke', size: 6 })
    expect(useCanvasViews.getState().sessions[WALL]?.part).toBeUndefined()

    // `as`: image.get answers the picture's report, read here for what is selected.
    const got = (await act('image.selectLayerStyle', { style: 'stroke' })) as {
      selectedStyle: unknown
      selectedAdjustment: unknown
    }
    expect(got).toMatchObject({ selectedStyle: 'stroke', selectedAdjustment: null })
    await expect(act('image.selectLayerStyle', { style: 'dropShadow' })).rejects.toThrow(
      'Wall has no such style',
    )
    expect(steps()).toBe(2)
  })

  it('folds the style rows with the layer, the fold going with the last of them', async () => {
    await act('image.setLayerStyle', { style: 'stroke' })
    await act('image.foldLayer', { layerId: 'layer-1', collapsed: true })
    expect(wall()?.adjustmentsFolded).toBe(true)

    await act('image.removeLayerStyle', { style: 'stroke' })
    expect(wall()?.adjustmentsFolded).toBeUndefined()
    // Undone, the style comes back folded away as it was.
    canvasSteps.undo(WALL)
    expect(wall()?.adjustmentsFolded).toBe(true)
  })
})

describe('the rows that add a style', () => {
  it('grey where the style is drawn already, and where the layer wears none', async () => {
    expect(refusalAt(WALL, 'styleStroke')).toBeNull()
    expect(refusalAt(WALL, 'clearStyles')).toBe(i18n.t('layers.unstyled'))

    await act('image.setLayerStyle', { style: 'stroke' })
    expect(refusalAt(WALL, 'styleStroke')).toBe(i18n.t('layers.styleOn'))
    expect(refusalAt(WALL, 'clearStyles')).toBeNull()

    // Switched off, its row switches it back on.
    await act('image.setLayerStyle', { style: 'stroke', enabled: false })
    expect(refusalAt(WALL, 'styleStroke')).toBeNull()

    holding([groupLayer('g', 'Group', [pixelLayer('layer-1', 'Wall')])], 'g')
    expect(refusalAt(WALL, 'styleStroke')).toBe(i18n.t('layers.styleless'))
  })
})
