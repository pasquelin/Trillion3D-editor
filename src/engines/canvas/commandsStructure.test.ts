import { describe, expect, it } from 'vitest'
import { emptyHistory, redo, run, runCoalescing, undo, type Command } from '@/core/history'
import {
  addGuide,
  clearGuides,
  selectLayer,
  groupLayers,
  moveGuide,
  moveBlock,
  removeGuide,
  removeLayer,
  renameLayer,
  translateLayer,
  paintPixels,
  ungroupLayer,
} from './commands'
import {
  collapseLayers,
  cropToRect,
  duplicateLayer,
  groupRelooks,
  mergeDown,
  mergeLayers,
  mergeRelooks,
  resizeImage,
  restructure,
  rotateImage,
} from './commandsStructure'
import {
  allLayers,
  DEFAULT_CANVAS,
  folded,
  isGroup,
  layerById,
  groupLayer,
  pixelLayer,
  type CanvasState,
  type GroupLayer,
  type Layer,
} from './canvasState'
import { adjustmentLayer } from './canvas-fixtures'
import { defaultStyle } from './layerStyles'

const stack = (...names: string[]): CanvasState => ({
  ...DEFAULT_CANVAS,
  layers: names.map(name => pixelLayer(name, name)),
  activeLayerId: names[0] ?? null,
})

const namesOf = (state: CanvasState): string[] => state.layers.map(layer => layer.id)

const childrenOf = (state: CanvasState, id: string): string[] => {
  const group = layerById(state, id)
  return group && isGroup(group) ? group.children.map(child => child.id) : []
}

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

describe('operating inside a group', () => {
  const nested = (): CanvasState =>
    groupLayers(['a', 'b'], 'g', 'Group').apply(stack('a', 'b', 'c'))

  it('removes a layer that sits inside a group', () => {
    const [after] = roundTrip(nested(), removeLayer('a'))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'b', 'c'])
  })

  it('duplicates a layer that sits inside a group, beside it', () => {
    const [after] = roundTrip(nested(), duplicateLayer('a', 'a-copy', 'a copy', ids()))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'a', 'a-copy', 'b', 'c'])
  })

  it('merges within the group rather than through its wall', () => {
    const [after] = roundTrip(nested(), mergeDown('b'))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'a', 'c'])
    expect(after.activeLayerId).toBe('a')
  })

  it('reorders within the group', () => {
    const [after] = roundTrip(nested(), moveBlock(['a'], 'g', 1))

    expect(childrenOf(after, 'g')).toEqual(['b', 'a'])
  })

  it('takes a layer into a group', () => {
    const [after, back] = roundTrip(nested(), moveBlock(['c'], 'g', 0))

    expect(namesOf(after)).toEqual(['g'])
    expect(childrenOf(after, 'g')).toEqual(['c', 'a', 'b'])
    expect(namesOf(back)).toEqual(['g', 'c'])
  })

  it('takes a layer out of a group, above it', () => {
    const [after] = roundTrip(nested(), moveBlock(['a'], null, 1))

    expect(namesOf(after)).toEqual(['g', 'a', 'c'])
    expect(childrenOf(after, 'g')).toEqual(['b'])
  })

  /**
   * The drop would carry the receiving group along with the moved one, and every layer under it
   * would leave the document with no way back.
   */
  it('refuses a group dropped into its own subtree', () => {
    const outer = groupLayers(['g', 'c'], 'outer', 'Outer').apply(nested())

    expect(moveBlock(['outer'], 'g', 0).apply(outer)).toBe(outer)
  })

  it('refuses a layer dropped into something that is not a group', () => {
    const before = nested()

    expect(moveBlock(['c'], 'a', 0).apply(before)).toBe(before)
  })

  it('dissolves a group nested in another one', () => {
    const outer = groupLayers(['g', 'c'], 'outer', 'Outer').apply(nested())
    const [after] = roundTrip(outer, ungroupLayer('g'))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['outer', 'a', 'b', 'c'])
  })

  // The pixels are resampled whole: a nested layer and its group both keep their own scale.
  it('resamples a nested layer as a top-level one', () => {
    const [after] = roundTrip({ ...nested(), width: 100, height: 100 }, resizeImage(200, 200))

    expect(layerById(after, 'a')?.transform.scaleX).toBe(1)
    expect(layerById(after, 'g')?.transform.scaleX).toBe(1)
  })

  // A redo minting new ids left every later step aiming at a copy that no longer existed.
  it('gives a copied child the same id on every apply', () => {
    let history = emptyHistory<CanvasState>()
    let state = nested()
    ;[state, history] = run(state, history, duplicateLayer('g', 'g-copy', 'Group copy', ids()))
    const copied = childrenOf(state, 'g-copy')
    const [child] = copied
    if (!child) throw new Error('the copy holds no child')
    // What a stroke or a rename on the copy's child does: a step aimed at its id.
    ;[state, history] = run(state, history, renameLayer(child, 'Painted'))

    ;[state, history] = undo(state, history)
    ;[state, history] = undo(state, history)
    ;[state, history] = redo(state, history)
    ;[state, history] = redo(state, history)

    expect(childrenOf(state, 'g-copy')).toEqual(copied)
    expect(layerById(state, child)?.name).toBe('Painted')
  })

  it('gives every copied child an id of its own', () => {
    const [after] = roundTrip(nested(), duplicateLayer('g', 'g-copy', 'Group copy', ids()))
    const all = allLayers(after.layers).map(layer => layer.id)

    expect(new Set(all).size).toBe(all.length)
  })

  // The armed layer went with the group; leaving it pointing at nothing swallows every stroke.
  it('rearms a survivor when the removed group held what was armed', () => {
    const before = { ...nested(), activeLayerId: 'a' }
    const [after] = roundTrip(before, removeLayer('g'))

    expect(layerById(after, after.activeLayerId)).not.toBeNull()
  })

  // Counted across the tree: a root holding one group still holds every layer inside it.
  it('still deletes when the root is a single group', () => {
    const rooted = groupLayers(['a', 'b', 'c'], 'g', 'Group').apply(stack('a', 'b', 'c'))
    const [after] = roundTrip(rooted, removeLayer('a'))

    expect(allLayers(after.layers).map(layer => layer.id)).toEqual(['g', 'b', 'c'])
  })

  it('still refuses to take the last paintable layer', () => {
    const before = stack('a')
    const [after] = roundTrip(before, removeLayer('a'))

    expect(after.layers).toHaveLength(1)
  })
})

// The revert used to restore the layers and keep the new frame, and the test only read layers.
describe('resampling a styled layer', () => {
  // Left at their sizes, the effects of a picture halved looked twice as heavy beside its pixels.
  it('scales its styles with its pixels, each held to its range', () => {
    const styled = {
      ...pixelLayer('a', 'a'),
      styles: {
        dropShadow: { ...defaultStyle('dropShadow'), distance: 20, size: 20 },
        stroke: { ...defaultStyle('stroke'), size: 1 },
      },
    }
    const before = { ...stack('a'), layers: [styled], width: 200, height: 200 }

    const [after] = roundTrip(before, resizeImage(100, 100))

    const styles = layerById(after, 'a')?.styles
    expect(styles?.dropShadow).toMatchObject({ distance: 10, size: 10, opacity: 0.75 })
    // A stroke keeps a pixel at least: one of none would draw nothing.
    expect(styles?.stroke?.size).toBe(1)
  })
})

describe('undoing a frame change', () => {
  it('gives the frame back, not just the layers', () => {
    const before = { ...stack('a'), width: 100, height: 100 }
    const [, reverted] = roundTrip(before, resizeImage(400, 400))

    expect([reverted.width, reverted.height]).toEqual([100, 100])
  })

  it('gives the frame back after a crop too', () => {
    const before = { ...stack('a'), width: 100, height: 100 }
    const [after, reverted] = roundTrip(before, cropToRect({ x: 10, y: 10, width: 50, height: 50 }))

    expect([after.width, after.height]).toEqual([50, 50])
    expect([reverted.width, reverted.height]).toEqual([100, 100])
  })
})

// The pixels move by the crop's corner; a guide left behind no longer lines up with them.
describe('cropping with guides', () => {
  const guided: CanvasState = {
    ...stack('a'),
    guides: [
      { id: 'kept', axis: 'x', position: 300 },
      { id: 'left', axis: 'x', position: 50 },
      { id: 'low', axis: 'y', position: 220 },
      { id: 'below', axis: 'y', position: 900 },
    ],
  }

  it('moves each guide with the picture, and drops those the new frame leaves out', () => {
    const [after, reverted] = roundTrip(
      guided,
      cropToRect({ x: 100, y: 20, width: 400, height: 300 }),
    )

    expect(after.guides).toEqual([
      { id: 'kept', axis: 'x', position: 200 },
      { id: 'low', axis: 'y', position: 200 },
    ])
    expect(reverted.guides).toEqual(guided.guides)
  })
})

const withGuides: CanvasState = {
  ...DEFAULT_CANVAS,
  guides: [
    { id: 'g1', axis: 'x', position: 100 },
    { id: 'g2', axis: 'y', position: 200 },
  ],
}

describe('guide commands', () => {
  it('lays a guide down and takes it back', () => {
    const [after, reverted] = roundTrip(
      DEFAULT_CANVAS,
      addGuide({ id: 'g1', axis: 'x', position: 40 }),
    )

    expect(after.guides).toHaveLength(1)
    expect(reverted.guides).toEqual([])
  })

  it('moves a guide and restores where it stood', () => {
    const [after, reverted] = roundTrip(withGuides, moveGuide('g1', 350))

    expect(after.guides[0]?.position).toBe(350)
    expect(reverted.guides[0]?.position).toBe(100)
  })

  it('puts a removed guide back at its own index, not on top', () => {
    const [after, reverted] = roundTrip(withGuides, removeGuide('g1'))

    expect(after.guides.map(guide => guide.id)).toEqual(['g2'])
    expect(reverted.guides.map(guide => guide.id)).toEqual(['g1', 'g2'])
  })

  it('clears every guide at once, and gives them all back', () => {
    const [after, reverted] = roundTrip(withGuides, clearGuides())

    expect(after.guides).toEqual([])
    expect(reverted.guides).toHaveLength(2)
  })

  // Two commands of the same drag coalesce, so the second one applies over the first's result.
  it('keeps the original position across a coalesced drag', () => {
    const first = moveGuide('g1', 150)
    const dragged = moveGuide('g1', 320).apply(first.apply(withGuides))

    expect(first.revert(dragged).guides[0]?.position).toBe(100)
  })
})

// The gesture that lays a guide down keeps emitting `addGuide`, which is why it replaces.
describe('addGuide, applied twice', () => {
  it('moves the guide it already laid rather than stacking another', () => {
    const first = addGuide({ id: 'g1', axis: 'x', position: 10 }).apply(DEFAULT_CANVAS)
    const second = addGuide({ id: 'g1', axis: 'x', position: 90 }).apply(first)

    expect(second.guides).toEqual([{ id: 'g1', axis: 'x', position: 90 }])
  })

  // Applied over a guide that already existed, the inverse is a move back — not a removal, which
  // would lose a guide the user had laid in an earlier gesture.
  it('puts the guide it replaced back where it was', () => {
    const laid = addGuide({ id: 'g1', axis: 'x', position: 10 }).apply(DEFAULT_CANVAS)
    const again = addGuide({ id: 'g1', axis: 'x', position: 400 })

    expect(again.revert(again.apply(laid)).guides).toEqual([{ id: 'g1', axis: 'x', position: 10 }])
  })
})

describe('translateLayer', () => {
  it('writes the layer position into the state the engine reads back', () => {
    const moved = translateLayer('layer-1', 40, -12).apply(DEFAULT_CANVAS)

    expect(layerById(moved, 'layer-1')?.transform).toMatchObject({ x: 40, y: -12 })
  })

  it('puts it back exactly where it started', () => {
    const command = translateLayer('layer-1', 40, -12)

    expect(command.revert(command.apply(DEFAULT_CANVAS))).toEqual(DEFAULT_CANVAS)
  })

  /**
   * A drag emits one of these per pointer move, all merged into one entry: the merge keeps the
   * first command's `revert` and the last one's `apply`, so a relative step would rewind a single
   * frame of the gesture instead of the whole of it.
   */
  it('is absolute, so the steps of one drag can be merged', () => {
    const first = translateLayer('layer-1', 10, 0)
    const last = translateLayer('layer-1', 90, 0)
    const dragged = last.apply(first.apply(DEFAULT_CANVAS))

    expect(layerById(dragged, 'layer-1')?.transform.x).toBe(90)
    expect(first.revert(dragged)).toEqual(DEFAULT_CANVAS)
  })

  it('leaves a stack that holds no such layer alone', () => {
    expect(translateLayer('nope', 40, 40).apply(DEFAULT_CANVAS)).toBe(DEFAULT_CANVAS)
  })
})

describe('paintPixels', () => {
  function port(answers = true) {
    const calls: string[] = []
    return {
      calls,
      sync: () => void calls.push('sync'),
      restore: (id: string, side: string) => (calls.push(`${id}:${side}`), answers),
    }
  }

  // A resurface drops every tile without telling the stack, and the entry left behind is a ⌘Z
  // that visibly does nothing: it says it was not undone, and the history takes it out.
  it('says an undo with no tiles to lay back was not done', () => {
    const command = paintPixels('p1', port(false))
    command.revert(DEFAULT_CANVAS)

    expect(command.failed?.()).toBe(true)
  })

  // Laid on the stack it no longer stands on, a later step would follow it: the history drops it.
  it('says a redo with no tiles to lay was not done', () => {
    const command = paintPixels('p1', port(false))
    command.apply(DEFAULT_CANVAS)
    command.apply(DEFAULT_CANVAS)

    expect(command.failed?.()).toBe(true)
  })

  it('says nothing when the tiles are still there', () => {
    const command = paintPixels('p1', port())
    command.revert(DEFAULT_CANVAS)

    expect(command.failed?.()).toBe(false)
  })

  // The layer already holds the "after" pixels when the entry is pushed.
  it('asks for nothing on the apply that pushes it', () => {
    const spy = port()
    paintPixels('p1', spy).apply(DEFAULT_CANVAS)

    expect(spy.calls).toEqual([])
  })

  it('paints the tiles from before the gesture back on undo, and the ones after on redo', () => {
    const spy = port()
    const command = paintPixels('p1', spy)
    command.apply(DEFAULT_CANVAS)
    command.revert(DEFAULT_CANVAS)
    command.apply(DEFAULT_CANVAS)

    // The engine brought to the stack each replay starts from, then the tiles laid.
    expect(spy.calls).toEqual(['sync', 'p1:before', 'sync', 'p1:after'])
  })

  // The pixels are the engine's; nothing about a stroke belongs in the serialized document.
  it('leaves the state untouched', () => {
    const command = paintPixels('p1', port())

    expect(command.revert(DEFAULT_CANVAS)).toBe(DEFAULT_CANVAS)
  })
})

/**
 * An adjustment layer of the old kind grades what is under it at its level — or, clipped, its
 * clipping group alone: read off the tree the engine draws, a merge or a group under it that would
 * grade a layer it did not, or no longer grade one it did, is refused.
 */
describe('a merge or a group under an adjustment layer of the old kind', () => {
  /** C, then B, then A grading them: clipped, on B alone. */
  const graded = (clipped: boolean, visible = true): CanvasState => ({
    ...stack('c', 'b'),
    layers: [
      pixelLayer('c', 'C'),
      pixelLayer('b', 'B'),
      { ...adjustmentLayer('a', 'A', 'invert'), clipped, visible },
    ],
  })

  it('merges or groups C and B when A grades both, each graded as it was', () => {
    const state = graded(false)

    expect(mergeRelooks(state, ['c', 'b'])).toBe(false)
    expect(groupRelooks(state, ['c', 'b'])).toBe(false)
    expect(namesOf(run(state, emptyHistory(), mergeLayers(['c', 'b']))[0])).toEqual(['c', 'a'])
  })

  // Merged, or grouped, C would sit under A's clip with B: graded, which it was not.
  it('refuses to merge or group C and B when A is clipped on B', () => {
    const state = graded(true)

    expect(mergeRelooks(state, ['c', 'b'])).toBe(true)
    expect(mergeLayers(['c', 'b']).refuses?.(state)).toBe(true)
    expect(mergeDown('b').refuses?.(state)).toBe(true)
    expect(groupRelooks(state, ['c', 'b'])).toBe(true)
    expect(groupLayers(['c', 'b'], 'g', 'G').refuses?.(state)).toBe(true)
  })

  it('reads a hidden A as grading nothing', () => {
    const state = graded(true, false)

    expect(mergeRelooks(state, ['c', 'b'])).toBe(false)
    expect(groupRelooks(state, ['c', 'b'])).toBe(false)
  })

  // What a replay is handed is read again: the rule of the stack, not of the one it was made on.
  it('moves nothing on an apply its rule refuses, a redo neither', () => {
    const command = mergeLayers(['c', 'b'])

    expect(command.apply(graded(false)).layers.map(layer => layer.id)).toEqual(['c', 'a'])
    const clipped = graded(true)
    expect(command.apply(clipped)).toBe(clipped)
  })
})

/**
 * What else a layer is seen through besides its own pixels — a group's opacity, blend, mask or
 * visibility, the base it is clipped to: a merge, a group or an ungroup that would change it
 * changes the picture, and is refused.
 */
describe('a merge, a group or an ungroup that would change how a layer is seen', () => {
  /** C at the top of the stack, then a group G holding B and A. */
  const inGroup = (group: Partial<GroupLayer> = {}): CanvasState => ({
    ...stack('c'),
    layers: [
      pixelLayer('c', 'C'),
      { ...groupLayer('g', 'G', [pixelLayer('b', 'B'), pixelLayer('a', 'A')]), ...group },
    ],
  })

  // Merged with C, a layer of a group at 50 % would land at full, or C at 50 %.
  it('refuses to take a layer out of a faded group, and lets two inside it merge', () => {
    const state = inGroup({ opacity: 0.5 })

    expect(mergeRelooks(state, ['c', 'a'])).toBe(true)
    expect(groupRelooks(state, ['c', 'a'])).toBe(true)
    expect(ungroupLayer('g').refuses?.(state)).toBe(true)
    expect(mergeDown('a').refuses?.(state)).toBe(false)
    expect(mergeRelooks(state, ['b', 'a'])).toBe(false)
    expect(groupRelooks(state, ['b', 'a'])).toBe(false)
  })

  it('reads a group blended, masked or isolated the same way, and a plain one as nothing', () => {
    const changing: Partial<GroupLayer>[] = [
      { blend: 'multiply' },
      { mask: { enabled: true, linked: true } },
      { isolation: 'isolate' },
    ]
    for (const group of changing) expect(mergeRelooks(inGroup(group), ['c', 'a'])).toBe(true)

    const plain = inGroup()
    expect(mergeRelooks(plain, ['c', 'a'])).toBe(false)
    expect(ungroupLayer('g').refuses?.(plain)).toBe(false)
    // A mask switched off cuts nothing.
    expect(mergeRelooks(inGroup({ mask: { enabled: false, linked: true } }), ['c', 'a'])).toBe(
      false,
    )
  })

  // Shown with its group hidden, a merged layer would land where it shows, or leave unseen.
  it('takes no layer of a hidden group into a merge, and keeps a hidden group whole', () => {
    const state = inGroup({ visible: false })

    expect(mergeLayers(['c', 'a']).refuses?.(state)).toBe(true)
    expect(mergeDown('a').refuses?.(state)).toBe(true)
    expect(ungroupLayer('g').refuses?.(state)).toBe(true)
  })

  /** C, B, then A clipped on B — or on C, when B is left out. */
  const clipped = (withB = true): CanvasState => ({
    ...stack('c'),
    layers: [
      pixelLayer('c', 'C'),
      ...(withB ? [pixelLayer('b', 'B')] : []),
      { ...pixelLayer('a', 'A'), clipped: true },
    ],
  })

  // Laid cut to the layer it is clipped on (`mergeInto`), it looks as it did.
  it('merges a clipped layer into the one it is clipped on', () => {
    expect(mergeDown('a').refuses?.(clipped(false))).toBe(false)
    expect(mergeRelooks(clipped(), ['b', 'a'])).toBe(false)
  })

  // Cut to B and C together, or laid unclipped, A would show where B has no pixels.
  it('refuses a merge that changes what a clipped layer is cut to', () => {
    expect(mergeRelooks(clipped(), ['c', 'b'])).toBe(true)
    expect(mergeDown('b').refuses?.(clipped())).toBe(true)
    expect(mergeRelooks(clipped(), ['c', 'b', 'a'])).toBe(true)
    expect(mergeRelooks(clipped(), ['c', 'a'])).toBe(true)
  })
})

/**
 * What a merge keeps of the layer it draws into: its look is baked into its pixels (`mergeInto`),
 * so it keeps none of what would cut or fade what is laid over it.
 */
describe('the layer a merge draws into', () => {
  it('comes out at full opacity and fill, unmasked, as it shows', () => {
    const below = {
      ...pixelLayer('below', 'Below'),
      opacity: 0.5,
      fillOpacity: 0.8,
      mask: { enabled: true, linked: true },
    }
    const state = { ...stack(), layers: [below, pixelLayer('above', 'Above')] }

    const [kept] = mergeDown('above').apply(state).layers

    expect(kept).toMatchObject({ id: 'below', opacity: 1, fillOpacity: 1, blend: 'normal' })
    expect(kept && 'mask' in kept).toBe(false)
  })
})

/**
 * The stage cuts a clipped layer by its base's own pixels, mask or not; a merge into the base cuts
 * the mask into them (`mergeInto`): one left clipped on it would lose what the mask hid.
 */
describe('a merge into a masked layer others are clipped on', () => {
  const masked = (mask: boolean): Layer => ({
    ...pixelLayer('r', 'R'),
    ...(mask ? { mask: { enabled: true, linked: true } } : {}),
  })
  const clippedOn = (id: string): Layer => ({ ...pixelLayer(id, id), clipped: true })

  it('is refused while one stays clipped on it, and runs once none does', () => {
    const state = { ...stack(), layers: [masked(true), clippedOn('u'), clippedOn('a')] }

    expect(mergeRelooks(state, ['r', 'u'])).toBe(true)
    expect(mergeRelooks(state, ['r', 'u', 'a'])).toBe(false)
    expect(
      mergeRelooks({ ...state, layers: [masked(false), clippedOn('u'), clippedOn('a')] }, [
        'r',
        'u',
      ]),
    ).toBe(false)
  })
})

describe('a structural step', () => {
  // Refused there, it still entered the history as a step that changed nothing.
  it('is not done when its rule refuses the stack a redo hands it', () => {
    const step = restructure(
      'canvas:x',
      state => ({ ...state, width: 1 }),
      () => true,
    )

    expect(step.apply(DEFAULT_CANVAS)).toBe(DEFAULT_CANVAS)
    expect(step.failed?.()).toBe(true)
  })

  // Given back whole, the stack before the merge armed the layer armed then and unfolded what was
  // folded since — written outside the history, which ⌘Z never takes back.
  it('gives its stack back, keeping the armed layer and the folds made since', () => {
    const group = groupLayer('g', 'Group', [pixelLayer('child', 'Child')])
    const state: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [pixelLayer('base', 'Base'), pixelLayer('ink', 'Ink'), group],
      activeLayerId: 'ink',
    }
    const merge = mergeDown('ink')
    const since = selectLayer(collapseLayers(merge.apply(state), new Set(['g']), true), 'child')

    const back = merge.revert(since)

    expect(back.layers.map(layer => layer.id)).toEqual(['base', 'ink', 'g'])
    const folds = layerById(back, 'g')
    expect(folds && folded(folds)).toBe(true)
    expect(back.activeLayerId).toBe('child')
  })

  // Merged under a held gesture, two quarter turns were one step whose undo turned back once.
  it('never merges two turns into one step', () => {
    const port = { sync: () => undefined, turn: () => undefined }
    let [state, history] = run(DEFAULT_CANVAS, emptyHistory(), rotateImage(true, port))
    ;[state, history] = runCoalescing(state, history, rotateImage(true, port))

    expect(history.past).toHaveLength(2)
  })
})
