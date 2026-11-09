import { describe, expect, it } from 'vitest'
import {
  adjustmentsOf,
  DEFAULT_CANVAS,
  folded,
  groupLayer,
  layerAdjustment,
  layerById,
  pixelLayer,
  serializeCanvas,
  textLayer,
  type CanvasState,
  type Layer,
  type LayerAdjustment,
} from './canvasState'
import { adjustmentLayer } from './canvas-fixtures'
import { deserializeCanvas } from './canvasStatePersistence'
import {
  addLayerAdjustment,
  changeLayerAdjustment,
  moveLayerAdjustment,
  removeLayerAdjustment,
} from './commandsAdjustments'
import {
  collapseLayers,
  duplicateLayer,
  groupLayers,
  mergeDown,
  mergeLayers,
  ungroupLayer,
} from './commandsStructure'
import { composite, placement } from './compositor'
import { canvasFromOra, oraStackOf } from './oraDocument'

const curves = layerAdjustment('curves', 'curves')
const invert = layerAdjustment('invert', 'invert')

/** A wall carrying `adjustments`, under an ink layer. */
function picture(adjustments = [curves, invert]): CanvasState {
  return {
    ...DEFAULT_CANVAS,
    layers: [{ ...pixelLayer('wall', 'Wall'), adjustments }, pixelLayer('ink', 'Ink')],
    activeLayerId: 'wall',
  }
}

const kindsOn = (state: CanvasState, id: string) =>
  adjustmentsOf(layerById(state, id) ?? pixelLayer(id, id)).map(one => one.kind)

describe('the adjustments of a layer', () => {
  it('lays one on top of the layer’s, and takes it off again on undo', () => {
    const command = addLayerAdjustment('wall', layerAdjustment('grey', 'blackWhite'))
    const before = picture()
    const after = command.apply(before)

    expect(kindsOn(after, 'wall')).toEqual(['curves', 'invert', 'blackWhite'])
    expect(kindsOn(after, 'ink')).toEqual([])
    expect(after.layers).toHaveLength(2)
    expect(kindsOn(command.revert(after), 'wall')).toEqual(['curves', 'invert'])
  })

  it('refuses a step that would change nothing: no such layer, no such adjustment, the same place', () => {
    const state = picture()

    expect(addLayerAdjustment('nobody', curves).refuses?.(state)).toBe(true)
    expect(removeLayerAdjustment('wall', 'gone').refuses?.(state)).toBe(true)
    expect(moveLayerAdjustment('wall', 'curves', 0).refuses?.(state)).toBe(true)
    expect(moveLayerAdjustment('wall', 'curves', 1).refuses?.(state)).toBe(false)
  })

  // An adjustment layer of the old kind is a grading itself: it carries none.
  it('never lays one on an adjustment layer of the old kind', () => {
    const state = { ...DEFAULT_CANVAS, layers: [adjustmentLayer('old', 'Old', 'exposure')] }

    expect(addLayerAdjustment('old', curves).refuses?.(state)).toBe(true)
  })

  it('moves one to a place of the list, and back on undo', () => {
    const command = moveLayerAdjustment('wall', 'invert', 0)
    const after = command.apply(picture())

    expect(kindsOn(after, 'wall')).toEqual(['invert', 'curves'])
    expect(kindsOn(command.revert(after), 'wall')).toEqual(['curves', 'invert'])
  })

  // A fold of no row left would fold the next one added out of sight.
  it('leaves neither list nor fold once the last goes, and gives both back on undo', () => {
    const command = removeLayerAdjustment('wall', 'curves')
    const after = command.apply(collapseLayers(picture([curves]), new Set(['wall']), true))
    const bare = layerById(after, 'wall') ?? pixelLayer('x', 'x')

    expect('adjustments' in bare || 'adjustmentsFolded' in bare).toBe(false)
    expect(layerById(command.revert(after), 'wall')).toMatchObject({
      adjustments: [curves],
      adjustmentsFolded: true,
    })
  })

  it('deletes one, the others kept in their order', () => {
    const command = removeLayerAdjustment('wall', 'curves')
    const after = command.apply(picture())

    expect(kindsOn(after, 'wall')).toEqual(['invert'])
    expect(kindsOn(command.revert(after), 'wall')).toEqual(['curves', 'invert'])
  })

  it('sets one’s eye and opacity, held to its range, and names the step by what it sets', () => {
    const command = changeLayerAdjustment('wall', 'invert', { visible: false, opacity: 3 })
    const after = command.apply(picture())
    const set = adjustmentsOf(after.layers[0] ?? pixelLayer('x', 'x'))[1]

    expect(set).toMatchObject({ visible: false, opacity: 1 })
    expect(command.id).not.toBe(changeLayerAdjustment('wall', 'invert', { opacity: 0.5 }).id)
  })

  // A step that changes nothing would be a ⌘Z that visibly does nothing.
  it('refuses a setting it already has, held to its range first', () => {
    const state = picture()
    const refused = (changes: Parameters<typeof changeLayerAdjustment>[2]) =>
      changeLayerAdjustment('wall', 'curves', changes).refuses?.(state)

    expect(refused({ visible: true })).toBe(true)
    expect(refused({ opacity: 1 })).toBe(true)
    expect(refused({ opacity: 3 })).toBe(true)
    expect(refused({ params: curves.params })).toBe(true)
    expect(refused({ opacity: 0.5 })).toBe(false)
    expect(changeLayerAdjustment('wall', 'gone', { opacity: 0.5 }).refuses?.(state)).toBe(true)
  })
})

describe('a layer’s adjustments through the stack’s other edits', () => {
  it('copies them with the layer, under fresh ids', () => {
    let made = 0
    const command = duplicateLayer('wall', 'copy', 'Wall copy', () => `fresh-${(made += 1)}`)
    const copy = layerById(command.apply(picture()), 'copy')
    const ids = adjustmentsOf(copy ?? pixelLayer('x', 'x')).map(one => one.id)

    expect(kindsOn(command.apply(picture()), 'copy')).toEqual(['curves', 'invert'])
    expect(ids.some(id => id === 'curves' || id === 'invert')).toBe(false)
  })

  // The merge bakes them into the kept layer's pixels (`mergeInto`): left on, they grade twice.
  it('leaves none on the layer a merge keeps, nor their fold', () => {
    const under = { ...collapseLayers(picture(), new Set(['wall']), true), activeLayerId: 'ink' }
    const merged = mergeDown('ink').apply(under)
    const several = mergeLayers(['wall', 'ink']).apply(under)

    for (const state of [merged, several]) {
      const kept = layerById(state, 'wall') ?? pixelLayer('x', 'x')
      expect('adjustments' in kept || 'adjustmentsFolded' in kept).toBe(false)
    }
  })

  // A group's grade is of what it composes: no member's pixels carry it.
  it('refuses a merge or a group that would take a layer out from under a graded group, or put one under it', () => {
    const grouped = (adjustments: LayerAdjustment[]): CanvasState => ({
      ...DEFAULT_CANVAS,
      layers: [
        pixelLayer('wall', 'Wall'),
        { ...groupLayer('g', 'G', [pixelLayer('a', 'A'), pixelLayer('b', 'B')]), adjustments },
      ],
      activeLayerId: 'b',
    })

    expect(mergeLayers(['wall', 'a']).refuses?.(grouped([curves]))).toBe(true)
    expect(mergeLayers(['wall', 'a']).apply(grouped([curves])).layers).toHaveLength(2)
    // Both under it, the merged layer staying there: nothing regraded.
    expect(mergeLayers(['a', 'b']).refuses?.(grouped([curves]))).toBe(false)
    expect(mergeLayers(['wall', 'a']).refuses?.(grouped([{ ...curves, visible: false }]))).toBe(
      false,
    )
    expect(mergeLayers(['wall', 'a']).refuses?.(grouped([]))).toBe(false)
    // A group made of a selection gathers it where the topmost stood, as a merge does.
    expect(groupLayers(['wall', 'a'], 'new', 'New').refuses?.(grouped([curves]))).toBe(true)
    expect(groupLayers(['a', 'b'], 'new', 'New').refuses?.(grouped([curves]))).toBe(false)
  })

  // An adjustment layer of the old kind grades everything under it at its level.
  it('refuses what would move a layer from under an adjustment layer, or under one', () => {
    const old = adjustmentLayer('old', 'Old', 'invert')
    const state: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [pixelLayer('l1', 'L1'), old, pixelLayer('l2', 'L2'), pixelLayer('l3', 'L3')],
      activeLayerId: 'l3',
    }

    // Landing above it, L1 would lose it.
    expect(mergeLayers(['l1', 'l2']).refuses?.(state)).toBe(true)
    expect(groupLayers(['l1', 'l2'], 'new', 'New').refuses?.(state)).toBe(true)
    // Grouped with L2 alone, it would stop grading L1.
    expect(groupLayers(['old', 'l2'], 'new', 'New').refuses?.(state)).toBe(true)
    // Both above it, nothing changes for either.
    expect(mergeLayers(['l2', 'l3']).refuses?.(state)).toBe(false)
    expect(groupLayers(['l2', 'l3'], 'new', 'New').refuses?.(state)).toBe(false)
    // Hidden, it grades nothing.
    const hidden = {
      ...state,
      layers: state.layers.map(one => (one === old ? { ...old, visible: false } : one)),
    }
    expect(mergeLayers(['l1', 'l2']).refuses?.(hidden)).toBe(false)
  })

  // Taken out of the group, an adjustment layer in it would grade the layers under the group too.
  it('refuses to ungroup an adjustment layer onto layers it did not grade', () => {
    const state: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [
        pixelLayer('under', 'Under'),
        groupLayer('g', 'G', [pixelLayer('a', 'A'), adjustmentLayer('old', 'Old', 'invert')]),
      ],
      activeLayerId: 'a',
    }

    expect(ungroupLayer('g').refuses?.(state)).toBe(true)
    expect(ungroupLayer('g').apply(state)).toBe(state)
  })

  // What a merge leaves is pixels: a caption kept a caption would be redrawn over them.
  it('leaves pixels where it merges into a caption or a shape, its place and blend kept', () => {
    const caption: Layer = { ...textLayer('words', 'Hi', { x: 4, y: 6 }), blend: 'multiply' }
    const state: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [caption, pixelLayer('ink', 'Ink')],
      activeLayerId: 'ink',
    }

    for (const after of [
      mergeDown('ink').apply(state),
      mergeLayers(['words', 'ink']).apply(state),
    ]) {
      const kept = layerById(after, 'words')
      expect(kept).toMatchObject({ kind: 'pixel', blend: 'multiply', transform: caption.transform })
      expect(kept && 'text' in kept).toBe(false)
    }
  })

  // They grade what the group composes: its layers taken apart would no longer show them.
  it('keeps a group that carries any from being ungrouped', () => {
    const group = (adjustments: LayerAdjustment[]): CanvasState => ({
      ...DEFAULT_CANVAS,
      layers: [{ ...groupLayer('g', 'G', [pixelLayer('a', 'A')]), adjustments }],
      activeLayerId: 'a',
    })

    expect(ungroupLayer('g').refuses?.(group([curves]))).toBe(true)
    expect(ungroupLayer('g').apply(group([curves])).layers[0]?.id).toBe('g')
    expect(ungroupLayer('g').refuses?.(group([]))).toBe(false)
    expect(ungroupLayer('g').apply(group([])).layers[0]?.id).toBe('a')
  })

  it('folds a layer’s adjustments, and nothing on a layer without', () => {
    const folding = collapseLayers(picture(), new Set(['wall']), true)
    const bare = collapseLayers(picture(), new Set(['ink']), true)

    expect(folded(layerById(folding, 'wall') ?? pixelLayer('x', 'x'))).toBe(true)
    expect(folded(layerById(bare, 'ink') ?? pixelLayer('x', 'x'))).toBe(false)
  })

  // A graded layer is drawn in a node of its own: the tree changes when one starts or stops
  // showing, and only then — another adjustment, or a setting, costs no rebuild.
  it('changes the compositing tree only when an adjustment starts or stops showing', () => {
    const shape = (adjustments: LayerAdjustment[]) =>
      placement(composite(picture(adjustments).layers))

    expect(shape([curves])).not.toBe(shape([]))
    expect(shape([curves, invert])).toBe(shape([curves]))
    expect(shape([{ ...curves, visible: false }])).toBe(shape([]))
  })
})

describe('a layer’s adjustments saved and read back', () => {
  const graded = {
    ...picture(),
    layers: [
      {
        ...pixelLayer('wall', 'Wall'),
        adjustments: [
          { ...curves, opacity: 0.4, visible: false },
          { ...layerAdjustment('poster', 'posterize'), params: { ...curves.params, tones: 6 } },
        ],
        adjustmentsFolded: true,
      },
      groupLayer('g', 'G', []),
    ] satisfies Layer[],
  }

  it('comes back from the studio’s state, settings, eye, opacity and fold', () => {
    const back = deserializeCanvas(serializeCanvas(graded))
    const wall = layerById(back, 'wall') ?? pixelLayer('x', 'x')

    expect(adjustmentsOf(wall)).toEqual(adjustmentsOf(graded.layers[0] ?? wall))
    expect(folded(wall)).toBe(true)
  })

  it('comes back from a .ora this studio wrote', () => {
    const { state } = canvasFromOra({ stack: oraStackOf(graded, []), surfaces: [] })

    expect(kindsOn(state, 'wall')).toEqual(['curves', 'posterize'])
  })

  // A kind a later build added, or an id met twice: the rest of the layer still opens.
  it('drops an adjustment it cannot read, keeps the others', () => {
    const [wall, group] = graded.layers
    const stray = [
      { id: 'new', kind: 'someday' },
      { id: 'curves', kind: 'invert' },
    ]
    const saved = { ...wall, adjustments: [...(wall?.adjustments ?? []), ...stray] }
    const back = deserializeCanvas(JSON.stringify({ ...graded, layers: [saved, group] }))

    expect(kindsOn(back, 'wall')).toEqual(['curves', 'posterize'])
  })
})
