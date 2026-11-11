import { describe, expect, it } from 'vitest'
import type { BlendMode } from '@shared/domain/canvasBlend'
import { emptyHistory, redo, run, runCoalescing, undo } from '@/core/history'
import type { Command } from '@/core/history'
import {
  addLayer,
  groupLayers,
  moveBlock,
  outlineOnPage,
  removeLayer,
  renameLayer,
  selectLayer,
  setLayerBlend,
  setLayerMask,
  setLayerStyles,
  setLayerOpacity,
  setLayerVisible,
  setShapeOutline,
  ungroupLayer,
  maskShiftPort,
  type MaskShiftPort,
} from './commands'
import {
  cropToRect,
  duplicateLayer,
  flatten,
  mergeDown,
  mergeLayers,
  resizeCanvas,
  resizeImage,
} from './commandsStructure'
import { layerFixture } from './canvas-fixtures'
import { defaultStyle } from './layerStyles'
import {
  allLayers,
  DEFAULT_CANVAS,
  groupLayer,
  IDENTITY,
  layerById,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
} from './canvasState'
import { cornerAt, movedAnchors } from './vectorPath'
import { applyTo, layerMatrix } from './layerSpace'
import type { Point } from '../core/geometry'

const second = layerFixture()

const withTwo: CanvasState = addLayer(second).apply(DEFAULT_CANVAS)

describe('addLayer', () => {
  it('stacks the layer on top and makes it active', () => {
    expect(withTwo.layers.at(-1)?.id).toBe('layer-2')
    expect(withTwo.activeLayerId).toBe('layer-2')
  })

  it('reverts to the stack without it', () => {
    const command = addLayer(second)
    expect(command.revert(command.apply(DEFAULT_CANVAS)).layers).toHaveLength(1)
  })

  // A caption drawn on the canvas and one added by call land in the same place.
  it('lands above the active layer, and there again on a redo', () => {
    const lower = selectLayer(withTwo, 'layer-1')
    const command = addLayer(layerFixture({ id: 'layer-3' }))
    const once = command.apply(lower)
    const again = command.apply(selectLayer(command.revert(once), 'layer-2'))

    expect(once.layers.map(layer => layer.id)).toEqual(['layer-1', 'layer-3', 'layer-2'])
    expect(again.layers.map(layer => layer.id)).toEqual(['layer-1', 'layer-3', 'layer-2'])
  })
})

describe('removeLayer', () => {
  it('drops the layer', () => {
    expect(removeLayer('layer-2').apply(withTwo).layers).toHaveLength(1)
  })

  it('refuses to remove the last one, because a canvas needs something to paint on', () => {
    expect(removeLayer('layer-1').apply(DEFAULT_CANVAS)).toEqual(DEFAULT_CANVAS)
  })

  /**
   * A group carries its subtree out with it, so counting the document's paintable layers is not
   * the question — what stays is. A folder holding every pixel layer answers "two paintable" and
   * empties the stack, which `deserializeCanvas` reads back as a blank default: the size, the
   * colour mode and the bit depth of the picture go with it.
   */
  it('refuses a group that would take everything paintable with it', () => {
    const folded = groupLayers(['layer-1', 'layer-2'], 'g', 'Group').apply(withTwo)

    expect(removeLayer('g').apply(folded)).toBe(folded)
  })

  it('removes a group the stack can do without', () => {
    const three = addLayer(layerFixture({ id: 'layer-3' })).apply(withTwo)
    const folded = groupLayers(['layer-1'], 'g', 'Group').apply(three)

    expect(allLayers(removeLayer('g').apply(folded).layers).map(layer => layer.id)).toEqual([
      'layer-2',
      'layer-3',
    ])
  })

  it('moves the selection to a neighbour rather than leaving it dangling', () => {
    const state = removeLayer('layer-2').apply(withTwo)
    expect(state.activeLayerId).toBe('layer-1')
  })

  it('puts the layer back at its original index', () => {
    const three = addLayer({ ...second, id: 'layer-3' }).apply(withTwo)
    const command = removeLayer('layer-2')
    const restored = command.revert(command.apply(three))
    expect(restored.layers.map(layer => layer.id)).toEqual(['layer-1', 'layer-2', 'layer-3'])
  })

  it('gives the selection back on undo', () => {
    const command = removeLayer('layer-2')
    expect(command.revert(command.apply(withTwo)).activeLayerId).toBe('layer-2')
  })
})

describe('moveBlock of one layer', () => {
  it('moves a layer down the stack', () => {
    const state = moveBlock(['layer-2'], null, 0).apply(withTwo)
    expect(state.layers.map(layer => layer.id)).toEqual(['layer-2', 'layer-1'])
  })

  it('puts the order back on revert', () => {
    const command = moveBlock(['layer-2'], null, 0)
    const back = command.revert(command.apply(withTwo))
    expect(back.layers.map(layer => layer.id)).toEqual(['layer-1', 'layer-2'])
  })

  // A negative index is the case that bites: `splice` would count it from the end of the stack.
  it('holds an index outside the stack at its edges', () => {
    const withThree = addLayer(layerFixture({ id: 'layer-3' })).apply(withTwo)

    expect(
      moveBlock(['layer-1'], null, -1)
        .apply(withThree)
        .layers.map(layer => layer.id),
    ).toEqual(['layer-1', 'layer-2', 'layer-3'])
    expect(
      moveBlock(['layer-1'], null, 99)
        .apply(withThree)
        .layers.map(layer => layer.id),
    ).toEqual(['layer-2', 'layer-3', 'layer-1'])
  })
})

describe('single-field edits', () => {
  it('sets and reverts opacity', () => {
    const command = setLayerOpacity('layer-2', 0.25)
    const applied = command.apply(withTwo)
    expect(layerById(applied, 'layer-2')?.opacity).toBe(0.25)
    expect(layerById(command.revert(applied), 'layer-2')?.opacity).toBe(1)
  })

  it('bounds an opacity out of range', () => {
    expect(layerById(setLayerOpacity('layer-2', 5).apply(withTwo), 'layer-2')?.opacity).toBe(1)
  })

  it('toggles visibility', () => {
    expect(layerById(setLayerVisible('layer-2', false).apply(withTwo), 'layer-2')?.visible).toBe(
      false,
    )
  })

  it('renames', () => {
    expect(layerById(renameLayer('layer-2', 'Sky').apply(withTwo), 'layer-2')?.name).toBe('Sky')
  })
})

describe('selectLayer', () => {
  it('selects without touching the stack', () => {
    expect(selectLayer(withTwo, 'layer-1').layers).toEqual(withTwo.layers)
    expect(selectLayer(withTwo, 'layer-1').activeLayerId).toBe('layer-1')
  })
})

describe('through the shared history', () => {
  it('undoes a rename back to the previous name', () => {
    const [applied, history] = run(withTwo, emptyHistory(), renameLayer('layer-2', 'Sky'))
    const [back] = undo(applied, history)
    expect(layerById(back, 'layer-2')?.name).toBe('Paint')
  })
})

const stack = (...names: string[]): CanvasState => ({
  ...DEFAULT_CANVAS,
  layers: names.map(name => pixelLayer(name, name)),
  activeLayerId: names[0] ?? null,
})

const namesOf = (state: CanvasState): string[] => state.layers.map(layer => layer.id)

/** Counted rather than random, so a duplicated subtree reads the same on every run. */
function ids(): () => string {
  let next = 0
  return () => `copy-${(next += 1)}`
}

/** Runs a command and gives back both sides, so every test can check the undo too. */
function roundTrip(state: CanvasState, command: Command<CanvasState>): [CanvasState, CanvasState] {
  const applied = command.apply(state)
  return [applied, command.revert(applied)]
}

describe('groupLayers', () => {
  it('wraps the chosen layers where the topmost of them stood', () => {
    const [after] = roundTrip(stack('a', 'b', 'c'), groupLayers(['a', 'b'], 'g', 'Group'))

    expect(namesOf(after)).toEqual(['g', 'c'])
    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'a', 'b', 'c'])
  })

  it('keeps the group under what already covered it', () => {
    const [after] = roundTrip(stack('a', 'b', 'c'), groupLayers(['b', 'c'], 'g', 'Group'))

    expect(namesOf(after)).toEqual(['a', 'g'])
  })

  /**
   * A group holds no pixels, so `paintTarget` refuses it: arming one left the brush drawing
   * nothing at all, silently, which is the state `deserializeCanvas` refuses to even load.
   */
  it('arms the topmost layer it wrapped rather than the group itself', () => {
    const [after] = roundTrip(stack('a', 'b'), groupLayers(['a'], 'g', 'Group'))

    expect(after.activeLayerId).toBe('a')
  })

  it('reaches into a nested group for something to arm', () => {
    const nested = groupLayer('inner', 'Inner', [pixelLayer('deep', 'Deep')])
    const before: CanvasState = { ...DEFAULT_CANVAS, layers: [nested], activeLayerId: 'deep' }
    const [after] = roundTrip(before, groupLayers(['inner'], 'g', 'Group'))

    expect(after.activeLayerId).toBe('deep')
  })

  it('does nothing when no named layer is there', () => {
    const before = stack('a')
    const [after] = roundTrip(before, groupLayers(['missing'], 'g', 'Group'))

    expect(after).toBe(before)
  })

  it('puts the stack back on undo', () => {
    const before = stack('a', 'b', 'c')
    const [, reverted] = roundTrip(before, groupLayers(['a', 'b'], 'g', 'Group'))

    expect(reverted.layers).toEqual(before.layers)
    expect(reverted.activeLayerId).toBe(before.activeLayerId)
  })
})

describe('groupLayers on layers from several levels', () => {
  it('takes each from where it hung, into one group where the topmost stood', () => {
    const before: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [
        pixelLayer('a', 'a'),
        groupLayer('g', 'G', [pixelLayer('b', 'b')]),
        pixelLayer('c', 'c'),
      ],
      activeLayerId: 'a',
    }
    const [after, reverted] = roundTrip(before, groupLayers(['a', 'b'], 'n', 'New'))

    const g = layerById(after, 'g')
    expect(namesOf(after)).toEqual(['g', 'c'])
    expect(g?.kind === 'group' && g.children.map(layer => layer.id)).toEqual(['n'])
    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'n', 'a', 'b', 'c'])
    expect(reverted).toEqual(before)
  })

  it('leaves a layer inside a group named with it to that group', () => {
    const before: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [groupLayer('g', 'G', [pixelLayer('b', 'b')]), pixelLayer('c', 'c')],
      activeLayerId: 'b',
    }
    const [after] = roundTrip(before, groupLayers(['b', 'g'], 'n', 'New'))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['n', 'g', 'b', 'c'])
  })
})

describe('a layer that changes group', () => {
  const moved = { ...IDENTITY, x: 30, y: 40 }
  const inMovedGroup = (): CanvasState => ({
    ...DEFAULT_CANVAS,
    width: 100,
    height: 100,
    layers: [
      pixelLayer('a', 'a'),
      { ...groupLayer('g', 'G', [pixelLayer('b', 'b')]), transform: moved },
    ],
    activeLayerId: 'b',
  })
  const xy = (state: CanvasState, id: string) => {
    const transform = layerById(state, id)?.transform
    return [transform?.x, transform?.y]
  }

  it('keeps the offset of the group it leaves, so it stays where it is seen', () => {
    const [out, back] = roundTrip(inMovedGroup(), moveBlock(['b'], null, 2))

    expect(xy(out, 'b')).toEqual([30, 40])
    expect(xy(back, 'b')).toEqual([0, 0])
  })

  it('gives the offset back to the group it joins', () => {
    const [into] = roundTrip(inMovedGroup(), moveBlock(['a'], 'g', 0))

    expect(xy(into, 'a')).toEqual([-30, -40])
  })

  it('keeps every child of a moved group where it was when the group is taken apart', () => {
    const [apart] = roundTrip(inMovedGroup(), ungroupLayer('g'))

    expect(xy(apart, 'b')).toEqual([30, 40])
  })

  it('keeps a turned group’s turn in the layer it lets go', () => {
    const turned = inMovedGroup()
    const group = turned.layers[1]
    if (!group) throw new Error('no group')
    turned.layers[1] = { ...group, transform: { ...IDENTITY, rotation: Math.PI / 2 } }
    const [out] = roundTrip(turned, moveBlock(['b'], null, 2))

    expect(layerById(out, 'b')?.transform.rotation).toBeCloseTo(Math.PI / 2)
  })
})

describe('mergeLayers', () => {
  it('keeps the bottom one, at the topmost one’s place and under its name', () => {
    const [after, reverted] = roundTrip(stack('a', 'b', 'c', 'd'), mergeLayers(['a', 'c']))

    expect(namesOf(after)).toEqual(['b', 'a', 'd'])
    expect(layerById(after, 'a')?.name).toBe('c')
    expect(after.activeLayerId).toBe('a')
    expect(namesOf(reverted)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('does nothing with fewer than two layers', () => {
    const before = stack('a', 'b')
    expect(mergeLayers(['a']).apply(before)).toBe(before)
  })
})

describe('moveBlock', () => {
  it('moves several as one block in their order, the index counted once all have left', () => {
    const [after, reverted] = roundTrip(stack('a', 'b', 'c', 'd'), moveBlock(['d', 'a'], null, 1))

    expect(namesOf(after)).toEqual(['b', 'a', 'd', 'c'])
    expect(namesOf(reverted)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('refuses to put a group into itself', () => {
    const before: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [groupLayer('g', 'G', [pixelLayer('b', 'b')]), pixelLayer('c', 'c')],
      activeLayerId: 'b',
    }
    const command = moveBlock(['g', 'c'], 'g', 0)

    expect(command.refuses?.(before)).toBe(true)
    expect(command.apply(before)).toBe(before)
  })
})

describe('ungroupLayer', () => {
  it('leaves the children where the group stood', () => {
    const grouped = groupLayers(['a', 'b'], 'g', 'Group').apply(stack('a', 'b', 'c'))
    const [after] = roundTrip(grouped, ungroupLayer('g'))

    expect(namesOf(after)).toEqual(['a', 'b', 'c'])
  })

  it('leaves a layer that is not a group alone', () => {
    const before = stack('a', 'b')
    const [after] = roundTrip(before, ungroupLayer('a'))

    expect(after).toBe(before)
  })
})

describe('mergeDown', () => {
  it('keeps the lower layer, which is the texture the merge is composited into', () => {
    const [after] = roundTrip(stack('a', 'b', 'c'), mergeDown('b'))

    expect(namesOf(after)).toEqual(['a', 'c'])
    expect(after.activeLayerId).toBe('a')
  })

  // Nothing to merge into: the gesture is a no-op rather than a layer quietly lost.
  it('leaves the bottom layer alone', () => {
    const before = stack('a', 'b')
    const [after] = roundTrip(before, mergeDown('a'))

    expect(after).toBe(before)
  })
})

describe('flatten', () => {
  it('leaves one layer, armed', () => {
    const [after, reverted] = roundTrip(stack('a', 'b', 'c'), flatten('flat', 'Background'))

    expect(namesOf(after)).toEqual(['flat'])
    expect(after.activeLayerId).toBe('flat')
    expect(namesOf(reverted)).toEqual(['a', 'b', 'c'])
  })
})

describe('duplicateLayer', () => {
  it('drops the copy directly above its source and arms it', () => {
    const [after] = roundTrip(stack('a', 'b'), duplicateLayer('a', 'a-copy', 'a copy', ids()))

    expect(namesOf(after)).toEqual(['a', 'a-copy', 'b'])
    expect(after.activeLayerId).toBe('a-copy')
  })

  it('copies what the layer looked like, not just its name', () => {
    const before: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [{ ...pixelLayer('a', 'A'), opacity: 0.25, blend: 'multiply' }],
      activeLayerId: 'a',
    }
    const [after] = roundTrip(before, duplicateLayer('a', 'copy', 'A copy', ids()))
    const copy = layerById(after, 'copy')

    expect(copy?.opacity).toBe(0.25)
    expect(copy?.blend).toBe('multiply')
  })
})

/**
 * The distinction the whole model turns on: the canvas is a window onto layers that may be
 * larger than it. Changing the window is not resampling what is behind it.
 */
describe('resizeCanvas against resizeImage', () => {
  it('changes the frame without scaling or moving anything', () => {
    const [after] = roundTrip(stack('a'), resizeCanvas(400, 300))

    expect([after.width, after.height]).toEqual([400, 300])
    expect(layerById(after, 'a')?.transform).toMatchObject({ scaleX: 1, x: 0, y: 0 })
  })

  // A size field commits on every blur, and a scrub that came back is one of those.
  it('refuses the size the document already has', () => {
    expect(resizeCanvas(1024, 1024).refuses?.(DEFAULT_CANVAS)).toBe(true)
    expect(resizeImage(1024, 1024).refuses?.(DEFAULT_CANVAS)).toBe(true)
  })

  // The engine resamples the pixels themselves (`resampleKeeping`): a layer keeps its own scale.
  it('leaves the scale of a layer of pixels to its pixels', () => {
    const [after] = roundTrip({ ...stack('a'), width: 100, height: 100 }, resizeImage(200, 50))

    expect([after.width, after.height]).toEqual([200, 50])
    expect(layerById(after, 'a')?.transform.scaleX).toBe(1)
    expect(layerById(after, 'a')?.transform.scaleY).toBe(1)
  })

  /** The resampled surface fills the new frame: its corners land on the frame's own. */
  it('lands the pixels on the frame they were resampled onto', () => {
    const before = { ...stack('a'), width: 100, height: 100 }
    const [after] = roundTrip(before, resizeImage(200, 200))
    const transform = layerById(after, 'a')?.transform
    if (!transform) throw new Error('the fixture has no layer')
    const matrix = layerMatrix(transform, { width: after.width, height: after.height })

    expect(applyTo(matrix, { x: 0, y: 0 })).toMatchObject({
      x: expect.closeTo(0, 6),
      y: expect.closeTo(0, 6),
    })
    expect(applyTo(matrix, { x: 200, y: 200 })).toMatchObject({
      x: expect.closeTo(200, 6),
      y: expect.closeTo(200, 6),
    })
  })

  // A caption is drawn again from its settings: they scale, its transform keeps its own scale.
  it('draws a caption again at the resampled size', () => {
    const caption = { ...textLayer('t', 'Hello', { x: 10, y: 10 }), size: 20 }
    const before = { ...stack('a'), width: 100, height: 100, layers: [caption] }
    const [after] = roundTrip(before, resizeImage(200, 200))
    const resampled = layerById(after, 't')

    expect(resampled?.kind === 'text' && resampled.size).toBe(40)
    expect([resampled?.transform.x, resampled?.transform.scaleX]).toEqual([20, 1])
  })

  it('carries a displaced layer to the place the resample sends it', () => {
    const before = {
      ...stack('a'),
      width: 100,
      height: 100,
      layers: [{ ...pixelLayer('a', 'A'), transform: { ...IDENTITY, x: 10, y: 20 } }],
    }
    const [after] = roundTrip(before, resizeImage(200, 200))
    const transform = layerById(after, 'a')?.transform
    if (!transform) throw new Error('the fixture has no layer')

    expect(
      applyTo(layerMatrix(transform, { width: after.width, height: after.height }), {
        x: 0,
        y: 0,
      }),
    ).toMatchObject({ x: expect.closeTo(20, 6), y: expect.closeTo(40, 6) })
  })

  it('refuses a frame with no surface rather than producing one', () => {
    const [after] = roundTrip(stack('a'), resizeCanvas(0, -5))

    expect([after.width, after.height]).toEqual([1, 1])
  })

  it('gives the frame back on undo', () => {
    const before = { ...stack('a'), width: 100, height: 100 }
    const [, reverted] = roundTrip(before, resizeImage(200, 200))

    expect(reverted.layers).toEqual(before.layers)
  })
})

describe('cropToRect', () => {
  it('brings the frame onto the rectangle', () => {
    const [after] = roundTrip(stack('a'), cropToRect({ x: 30, y: 40, width: 100, height: 80 }))

    expect([after.width, after.height]).toEqual([100, 80])
  })

  /**
   * The pixels move, the layers do not. A surface is document-sized and `CanvasEngine.resurface`
   * recuts it to the kept region, so the picture already starts where the new frame expects it —
   * sliding the transforms as well would displace it twice and empty one side of the document.
   */
  it('leaves the layer transforms where they were, since the surfaces carry the move', () => {
    const before = stack('a')
    const [after] = roundTrip(before, cropToRect({ x: 30, y: 40, width: 100, height: 80 }))

    expect(layerById(after, 'a')?.transform).toEqual(layerById(before, 'a')?.transform)
  })

  it('gives the frame back on undo', () => {
    const before = { ...stack('a'), width: 100, height: 100 }
    const [, reverted] = roundTrip(before, cropToRect({ x: 30, y: 40, width: 50, height: 50 }))

    expect([reverted.width, reverted.height]).toEqual([100, 100])
  })
})

/**
 * Grouping is what turned the stack into a tree, and every operation below used to read only its
 * root. Each of these reproduces a bug that shipped in the first cut of the model.
 */

describe('the blend of a layer of a float picture', () => {
  // However the command comes — an action, a step replayed — a blend of tones under 1 never lands.
  it('takes the blends that hold past 1, and leaves the others unset', () => {
    const layer = pixelLayer('sky', 'Sky')
    const sky: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [layer],
      activeLayerId: 'sky',
      depth: 'float',
    }

    expect(setLayerBlend('sky', 'screen').apply(sky)).toBe(sky)
    expect(setLayerBlend('sky', 'darken').apply(sky).layers[0]?.blend).toBe('darken')
    const bytes = { ...sky, depth: undefined }
    expect(setLayerBlend('sky', 'screen').apply(bytes).layers[0]?.blend).toBe('screen')
  })

  // A colour overlay in screen, pasted or replayed, would cut the light as the layer's would.
  it('takes no style whose own blend would cut its light', () => {
    const sky: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [pixelLayer('sky', 'Sky')],
      activeLayerId: 'sky',
      depth: 'float',
    }
    const overlay = (blend: BlendMode) => ({
      colorOverlay: { ...defaultStyle('colorOverlay'), blend },
    })

    expect(setLayerStyles('sky', overlay('screen'), 'colorOverlay', {}).apply(sky)).toBe(sky)
    const kept = setLayerStyles('sky', overlay('multiply'), 'colorOverlay', {}).apply(sky)
    expect(kept.layers[0]?.styles?.colorOverlay?.blend).toBe('multiply')
    const bytes = { ...sky, depth: undefined }
    const screened = setLayerStyles('sky', overlay('screen'), 'colorOverlay', {}).apply(bytes)
    expect(screened.layers[0]?.styles?.colorOverlay?.blend).toBe('screen')
  })

  // A picture that came with one — opened so — is never stuck with it.
  it('lets an old style in screen be edited, switched off and on, and removed, its mode never brought in', () => {
    const blend: BlendMode = 'screen'
    const screen = { ...defaultStyle('colorOverlay'), blend }
    const old: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [{ ...pixelLayer('sky', 'Sky'), styles: { colorOverlay: screen } }],
      activeLayerId: 'sky',
      depth: 'float',
    }
    const refuses = (styles: Parameters<typeof setLayerStyles>[1], on = old) =>
      setLayerStyles('sky', styles, 'colorOverlay', {}).refuses?.(on)
    const off = {
      ...old,
      layers: [
        { ...pixelLayer('sky', 'Sky'), styles: { colorOverlay: { ...screen, enabled: false } } },
      ],
    }

    expect(refuses({ colorOverlay: screen, dropShadow: defaultStyle('dropShadow') })).toBe(false)
    expect(refuses({ colorOverlay: { ...screen, opacity: 0.5 } })).toBe(false)
    expect(refuses({ colorOverlay: { ...screen, enabled: false } })).toBe(false)
    expect(refuses({ colorOverlay: screen }, off)).toBe(false)
    expect(refuses(undefined)).toBe(false)
    // Brought in: its mode changed to one that cuts, or a style added with one.
    expect(refuses({ colorOverlay: { ...screen, blend: 'color-dodge' } })).toBe(true)
    expect(refuses({ colorOverlay: screen }, { ...old, layers: [pixelLayer('sky', 'Sky')] })).toBe(
      true,
    )
  })

  // Refused as it is asked, never an entry: no ⌘Z doing nothing, no gesture rewound past its start.
  it('leaves no step for a refused blend, so ⌘Z undoes the step before it', () => {
    const sky: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [pixelLayer('sky', 'Sky')],
      activeLayerId: 'sky',
      depth: 'float',
    }
    const overlay = (blend: BlendMode) => ({
      colorOverlay: { ...defaultStyle('colorOverlay'), blend },
    })
    let [state, history] = run(sky, emptyHistory<CanvasState>(), setLayerOpacity('sky', 0.5))

    for (const refused of [
      setLayerBlend('sky', 'screen'),
      setLayerStyles('sky', overlay('screen'), 'colorOverlay', { blend: 'screen' }),
    ])
      expect(run(state, history, refused)).toEqual([state, history])
    ;[state, history] = undo(state, history)
    expect(state.layers[0]?.opacity).toBe(1)

    // A blend picked in a gesture, then one refused: the gesture keeps its first pick.
    const pick = (blend: BlendMode) =>
      setLayerStyles('sky', overlay(blend), 'colorOverlay', { blend })
    ;[state, history] = runCoalescing(sky, emptyHistory<CanvasState>(), pick('multiply'))
    ;[state, history] = runCoalescing(state, history, pick('screen'))
    ;[state, history] = redo(...undo(state, history))
    expect(state.layers[0]?.styles?.colorOverlay?.blend).toBe('multiply')
  })
})

describe('setShapeOutline', () => {
  const box = shapeLayer(
    'box',
    'Box',
    { x: 10, y: 20 },
    {
      shape: 'rectangle',
      from: { x: 0, y: 0 },
      to: { x: 40, y: 20 },
      sides: 5,
      fill: 0xff0000,
      stroke: null,
    },
  )
  const state = addLayer(box).apply(DEFAULT_CANVAS)
  const shape = (at: CanvasState) => {
    const layer = layerById(at, 'box')
    if (layer?.kind !== 'shape') throw new Error('no shape')
    return layer
  }

  // A corner pulled past the box's own: the layer's corner moves, the rest stays on the page.
  it('makes a live shape a path, its anchors where they were drawn, from its box’s corner again', () => {
    const page = outlineOnPage(state, shape(state))
    expect(page[0]?.anchors.map(({ x, y }) => [x, y])).toEqual([
      [10, 20],
      [50, 20],
      [50, 40],
      [10, 40],
    ])
    const pulled = movedAnchors(page, [{ subpath: 0, index: 0 }], -6, 0)

    const after = setShapeOutline('box', pulled).apply(state)

    const outlined = shape(after)
    expect(outlined).toMatchObject({
      shape: 'path',
      transform: { x: 3, y: 19 },
      to: { x: 48, y: 22 },
    })
    expect(outlineOnPage(after, outlined)).toEqual(pulled)
  })

  it('gives the live shape back on its undo', () => {
    const command = setShapeOutline('box', outlineOnPage(state, shape(state)))
    expect(shape(command.revert(command.apply(state)))).toEqual(box)
  })

  // Placed by the layer's place, a linked mask is moved the other way by the engine (`shiftMask`):
  // in whole pixels, and only outwards — moved inwards, the pixels under the shape left the
  // surface.
  describe('under a linked mask', () => {
    const masked = setLayerMask('box', { enabled: true, linked: true }).apply(state)
    const page = outlineOnPage(masked, shape(masked))
    /**
     * Where the engine is asked to move the mask from and to, each time — offsets from how the
     * gesture found it —, all for the one entry the gesture's steps merge into.
     */
    const shifts = ({ holds = true, taken = true } = {}) => {
      const moves: { from: Point; to: Point }[] = []
      const owners = new Set<string>()
      const port = maskShiftPort(1, {
        shiftMask: (_, layerId, { owner, from, to }) => {
          expect(layerId).toBe('box')
          owners.add(owner)
          moves.push({ from, to })
          return taken
        },
        holdsMask: () => holds,
      })
      return { moves, owners, port }
    }
    /** A drag of two moves, merged into one entry. */
    const dragged = (port: MaskShiftPort) => {
      let [now, history] = runCoalescing(
        masked,
        emptyHistory<CanvasState>(),
        setShapeOutline('box', pulledBy(-3, -2), port),
      )
      ;[now, history] = runCoalescing(
        now,
        history,
        setShapeOutline('box', pulledBy(-6.5, -3), port),
      )
      return { now, history }
    }
    const pulledBy = (dx: number, dy: number) =>
      movedAnchors(page, [{ subpath: 0, index: 0 }], dx, dy)

    it('moves its corner out to the whole pixel an anchor pulled past it reaches, the mask back', () => {
      const { moves, port } = shifts()
      const command = setShapeOutline('box', pulledBy(-6.5, -3), port)

      const after = command.apply(masked)

      expect(shape(after)).toMatchObject({ transform: { x: 2, y: 16 }, to: { x: 49, y: 25 } })
      expect(outlineOnPage(after, shape(after))).toEqual(pulledBy(-6.5, -3))
      const nought = { x: 0, y: 0 }
      expect(moves).toEqual([{ from: nought, to: { x: 8, y: 4 } }])
      expect(shape(command.revert(after))).toEqual(shape(masked))
      expect(moves).toEqual([
        { from: nought, to: { x: 8, y: 4 } },
        { from: { x: 8, y: 4 }, to: nought },
      ])
    })

    // A drag is one step: its first revert and its last apply each lay the mask the whole way, from
    // where the gesture found it.
    it('holds the mask on the shape through a drag merged into one step, undone and redone', () => {
      const { moves, owners, port } = shifts()
      let [now, history] = runCoalescing(
        masked,
        emptyHistory<CanvasState>(),
        setShapeOutline('box', pulledBy(-3, -2), port),
      )
      ;[now, history] = runCoalescing(
        now,
        history,
        setShapeOutline('box', pulledBy(-6.5, -3), port),
      )
      expect(history.past).toHaveLength(1)

      ;[now, history] = undo(now, history)
      expect(shape(now)).toEqual(shape(masked))
      ;[now] = redo(now, history)

      expect(shape(now)).toMatchObject({ transform: { x: 2, y: 16 } })
      const nought = { x: 0, y: 0 }
      expect(moves).toEqual([
        { from: nought, to: { x: 4, y: 3 } },
        { from: { x: 4, y: 3 }, to: { x: 8, y: 4 } },
        { from: { x: 8, y: 4 }, to: nought },
        { from: nought, to: { x: 8, y: 4 } },
      ])
      // The entry's own: what the engine kept for it goes with it, and no other drag's.
      expect([...owners]).toEqual([history.future[0]?.id])
    })

    // Laid back from where the drag left it, without the copy its entry kept, the pixels the move
    // pushed past the far edge came back white.
    it('stops the history at a drag whose mask copy is gone, still merged into one step', () => {
      const { moves, port } = shifts({ holds: false })
      const { now, history } = dragged(port)
      const [entry] = history.past
      expect(history.past).toHaveLength(1)

      const [undone, after] = undo(now, history)

      expect(undone).toBe(now)
      expect(after).toMatchObject({ past: [], future: [], dropped: entry })
      expect(moves).toHaveLength(2)
    })

    // No engine took its moves: refused, the undo dropped every step under it for nothing.
    it('undoes a drag no engine moved the mask for, asking for no copy', () => {
      const { moves, port } = shifts({ holds: false, taken: false })
      const { now, history } = dragged(port)

      const [undone, after] = undo(now, history)

      expect(shape(undone)).toEqual(shape(masked))
      expect(after.future).toHaveLength(1)
      expect(moves).toHaveLength(3)
    })

    it('keeps its corner where an anchor is pulled in, the mask left where it is', () => {
      const laid = shapeLayer(
        'box',
        'Box',
        { x: 10, y: 20 },
        {
          shape: 'path',
          from: { x: 0, y: 0 },
          to: { x: 42, y: 22 },
          sides: 5,
          fill: 0xff0000,
          stroke: null,
          subpaths: [
            {
              anchors: [
                { x: 1, y: 1 },
                { x: 41, y: 1 },
                { x: 41, y: 21 },
                { x: 1, y: 21 },
              ].map(cornerAt),
              closed: true,
            },
          ],
        },
      )
      const bare = addLayer(laid).apply(DEFAULT_CANVAS)
      const linked = setLayerMask('box', { enabled: true, linked: true }).apply(bare)
      const pulledIn = (at: CanvasState) =>
        movedAnchors(
          outlineOnPage(at, shape(at)),
          [
            { subpath: 0, index: 0 },
            { subpath: 0, index: 3 },
          ],
          10,
          0,
        )
      const { moves, port } = shifts()

      const kept = setShapeOutline('box', pulledIn(linked), port).apply(linked)

      expect(shape(kept)).toMatchObject({ transform: { x: 10, y: 20 }, to: { x: 42, y: 22 } })
      expect(outlineOnPage(kept, shape(kept))).toEqual(pulledIn(linked))
      expect(moves).toEqual([])
      // Without a mask the box closes in on the shape.
      const closed = setShapeOutline('box', pulledIn(bare)).apply(bare)
      expect(shape(closed)).toMatchObject({ transform: { x: 20, y: 20 }, to: { x: 32, y: 22 } })
    })
  })
})
