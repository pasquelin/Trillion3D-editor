import { describe, expect, it } from 'vitest'
import {
  composed,
  emptyHistory,
  redo,
  run,
  runCoalescing,
  undo,
  type Command,
} from '@/core/history'
import {
  DEFAULT_CANVAS,
  groupLayer,
  layerAdjustment,
  pixelLayer,
  type CanvasState,
} from './canvasState'
import {
  addMaskKeeping,
  applyMaskKeeping,
  cropKeeping,
  deleteMaskKeeping,
  duplicateKeeping,
  invertMaskStep,
  flattenKeeping,
  mergeDownKeeping,
  mergeLayersKeeping,
  removeLayerKeeping,
  resizeCanvasKeeping,
  type StructurePort,
} from './commandsSurfaces'
import { renameLayer } from './commands'
import { maskKey } from './compositor'
import type { PaintRefusal } from './paintRule'
import { inertPort } from './structurePort-fixtures'

/** What the port's engine answers — changed by a case as it goes: its page, its readiness, its drawing. */
type Engine = {
  restorable: boolean
  gradesPixels: boolean
  ready: PaintRefusal | null
  drawn: PaintRefusal | null
}

/**
 * A port that writes down what the engine was asked, and answers as `engine` says: pours back,
 * compiles gradings, is ready, draws.
 */
function recordingPort(answers: Partial<Engine> = {}) {
  const engine: Engine = {
    restorable: true,
    gradesPixels: true,
    ready: null,
    drawn: null,
    ...answers,
  }
  const calls: string[] = []
  const port: StructurePort = {
    ...inertPort(),
    keep: (ids, _owner, departing) => (
      calls.push(
        `keep:${ids === null ? 'all' : ids.join(',')}${departing.length ? ` departing:${departing.join(',')}` : ''}`,
      ),
      'token'
    ),
    restore: token => (calls.push(`restore:${token}`), engine.restorable),
    holds: () => engine.restorable,
    release: id => void calls.push(`release:${id}`),
    dropPictures: ids => void calls.push(`drop:${ids.join(',')}`),
    gradesPixels: () => engine.gradesPixels,
    mergeReady: () => engine.ready,
    mergeInto: (below, above) => (calls.push(`merge:${below}<${above}`), engine.drawn),
    flattenReady: () => engine.ready,
    flattenInto: id => (calls.push(`flatten:${id}`), engine.drawn),
    copyInto: (from, to) => void calls.push(`copy:${from}>${to}`),
    cropSurfaces: rect => void calls.push(`crop:${rect.width}x${rect.height}`),
    recutSurfaces: frame => void calls.push(`recut:${frame.width}x${frame.height}`),
    resampleSurfaces: size => void calls.push(`resample:${size.width}x${size.height}`),
    turn: clockwise => void calls.push(`turn:${clockwise ? 'cw' : 'ccw'}`),
    fillMask: (id, fill) =>
      void calls.push(`fill:${id}:${typeof fill === 'string' ? fill : fill.kind}`),
    applyMask: id => void calls.push(`apply:${id}`),
    invertMask: id => void calls.push(`invert:${id}`),
  }
  return { port, calls, engine }
}

const STACK: CanvasState = {
  ...DEFAULT_CANVAS,
  layers: [pixelLayer('base', 'Base'), pixelLayer('ink', 'Ink')],
  activeLayerId: 'ink',
}

describe('a structural edit with its pixels', () => {
  it('merges down: keeps the lower layer, draws the upper into it, pours it back on undo', () => {
    const { port, calls } = recordingPort()
    const [merged, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))

    expect(merged.layers.map(layer => layer.id)).toEqual(['base'])
    const [back] = undo(merged, history)
    expect(back.layers.map(layer => layer.id)).toEqual(['base', 'ink'])
    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink', 'restore:token'])
  })

  it('merges several: draws each into the bottom one, bottom up, keeping only that one', () => {
    const { port, calls } = recordingPort()
    const three = { ...STACK, layers: [...STACK.layers, pixelLayer('sky', 'Sky')] }
    const [merged, history] = run(three, emptyHistory(), mergeLayersKeeping(['sky', 'base'], port))

    expect(merged.layers.map(layer => layer.id)).toEqual(['ink', 'base'])
    undo(merged, history)
    expect(calls).toEqual(['keep:base,base:mask departing:sky', 'merge:base<sky', 'restore:token'])
  })

  it('runs the pixel half again on redo, against the stack the undo gave back', () => {
    const { port, calls } = recordingPort()
    const [merged, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))
    const [back, undone] = undo(merged, history)
    calls.length = 0

    redo(back, undone)

    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink'])
  })

  // Its rule read on the state each apply is handed: a redo, or a jump, never asks `refuses`.
  it('moves nothing its rule refuses — a grading the page cannot compile — a redo neither', () => {
    const { port, calls } = recordingPort({ gradesPixels: false })
    const graded: CanvasState = {
      ...STACK,
      layers: [
        { ...pixelLayer('base', 'Base'), adjustments: [layerAdjustment('inv', 'invert')] },
        pixelLayer('ink', 'Ink'),
      ],
    }

    for (const command of [mergeDownKeeping('ink', port), flattenKeeping('flat', 'Flat', port)]) {
      expect(command.refuses?.(graded)).toBe(true)
      expect(command.apply(graded)).toBe(graded)
    }
    expect(calls).toEqual([])
  })

  // The engine's readiness is its own, and only true of the stack it draws: asked as the edit is
  // made, never when a redo or a jump replays it ahead of the engine.
  it('asks the engine whether it is ready when the edit is made, not at a replay', () => {
    const { port, calls } = recordingPort({ ready: 'readBusy' })
    const command = mergeDownKeeping('ink', port)

    expect(command.refuses?.(STACK)).toBe(true)
    expect(command.apply(STACK).layers.map(layer => layer.id)).toEqual(['base'])
    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink'])
  })

  // Brought to the stack, the engine still could not draw it: never a step that does nothing.
  it('is not done when the engine cannot draw it: never pushed, what it kept let go', () => {
    const { port, calls } = recordingPort({ drawn: 'readBusy' })
    const command = mergeDownKeeping('ink', port)
    const history = emptyHistory<CanvasState>()

    expect(run(STACK, history, command)).toEqual([STACK, history])
    expect(calls).toEqual([
      'keep:base,base:mask departing:ink',
      'merge:base<ink',
      `release:${command.id}`,
    ])
  })

  // Laid on a stack the merge no longer gives, a stroke redone after it would land on the wrong
  // layers: the history drops both at once, before a jump goes on to the next.
  it('leaves at a redo it cannot draw, with every step recorded after it', () => {
    const { port, engine } = recordingPort()
    const laid: string[] = []
    const stroke: Command<CanvasState> = {
      id: 'stroke',
      apply: state => (laid.push('stroke'), state),
      revert: state => state,
    }
    let [state, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))
    ;[state, history] = run(state, history, stroke)
    ;[state, history] = undo(...undo(state, history))
    laid.length = 0
    engine.drawn = 'readBusy'

    ;[state, history] = redo(state, history)

    expect(state).toBe(STACK)
    expect(history.past).toEqual([])
    expect(history.future).toEqual([])
    expect(redo(state, history)[1]).toBe(history)
    expect(laid).toEqual([])
  })

  // Its revert would hand back the stack of an older apply: the step goes rather than stay a
  // ⌘Z that does nothing, or worse.
  it('leaves at a redo its rule refuses on the stack it is handed', () => {
    const { port, engine, calls } = recordingPort()
    const graded: CanvasState = {
      ...STACK,
      layers: [
        { ...pixelLayer('base', 'Base'), adjustments: [layerAdjustment('inv', 'invert')] },
        pixelLayer('ink', 'Ink'),
      ],
    }
    const [merged, history] = run(graded, emptyHistory(), mergeDownKeeping('ink', port))
    const [back, undone] = undo(merged, history)
    engine.gradesPixels = false
    calls.length = 0

    const [after, steps] = redo(back, undone)

    expect(after).toBe(back)
    expect(steps.past).toEqual([])
    expect(steps.future).toEqual([])
    expect(calls).toEqual([])
  })

  // Pushed and then lost, a flatten with no renderer cut the whole history behind it.
  it('refuses a flatten the engine cannot compose yet, nothing pushed', () => {
    const { port, calls } = recordingPort({ ready: 'readBusy' })
    const [state, history] = run(STACK, emptyHistory(), renameLayer('ink', 'Paint'))

    const [after, steps] = run(state, history, flattenKeeping('flat', 'Flat', port))

    expect([after, steps]).toEqual([state, history])
    expect(calls).toEqual([])
  })

  // A redo or a jump reaches a step before the store hands the engine its stack: each move starts
  // with the engine on the stack it starts from. Where it ends, the store hands it over.
  it('brings the engine to the stack each move starts from', () => {
    const { port, calls } = recordingPort()
    const synced: CanvasState[] = []
    port.sync = state => void synced.push(state)
    const [merged, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))
    const [back] = undo(merged, history)

    expect(synced).toEqual([STACK, merged])
    expect(back).toBe(STACK)
    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink', 'restore:token'])
  })

  // What an earlier apply kept is not the pixels of a replay that changed nothing.
  it('pours nothing back for a replay its rule refused', () => {
    const { port, calls } = recordingPort()
    const command = mergeDownKeeping('ink', port)
    const base = pixelLayer('base', 'Base')
    const crushed: CanvasState = {
      ...STACK,
      layers: [{ ...base, transform: { ...base.transform, scaleY: 0 } }, pixelLayer('ink', 'Ink')],
    }
    command.apply(STACK)

    expect(command.apply(crushed)).toBe(crushed)
    command.revert(crushed)
    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink'])
  })

  // Held for a layer the stack never got, a copy's picture would wait for good.
  it('lets go of what a copy holds when the step it is part of is not done', () => {
    const { port, calls } = recordingPort({ drawn: 'readBusy' })
    let next = 0
    const fresh = () => `n${(next += 1)}`
    const both = composed('both', [
      duplicateKeeping('base', 'copy', 'Copy', fresh, port),
      mergeDownKeeping('ink', port),
    ])
    const history = emptyHistory<CanvasState>()

    expect(run(STACK, history, both)).toEqual([STACK, history])
    expect(calls).toContain('copy:base>copy')
    expect(calls.at(-1)).toBe('drop:copy')
  })

  // A gesture is made when one of its parts does not move (`composed.refuses`): failed for it,
  // the whole was thrown away.
  it('makes a gesture whose one part has nothing to do on the stack', () => {
    const { port, calls } = recordingPort()
    const both = composed('both', [
      duplicateKeeping('base', 'copy', 'Copy', () => 'n1', port),
      duplicateKeeping('gone', 'other', 'Other', () => 'n2', port),
    ])

    const [state, history] = run(STACK, emptyHistory(), both)

    expect(history.past).toEqual([both])
    expect(state.layers.map(layer => layer.id)).toEqual(['base', 'copy', 'ink'])
    expect(calls).toEqual(['copy:base>copy'])
  })

  // Each part its own step, a later part's keep evicted what an earlier one kept, which the
  // rollback then could not pour back.
  it('holds every part as one step for the budget, through its rollback too', () => {
    const { port, calls } = recordingPort({ drawn: 'readBusy' })
    let open = 0
    const seen: number[] = []
    port.hold = () => {
      open += 1
      return () => void (open -= 1)
    }
    const { keep, restore } = port
    port.keep = (ids, owner, departing) => (seen.push(open), keep(ids, owner, departing))
    port.restore = token => (seen.push(open), restore(token))
    const both = composed('both', [
      cropKeeping({ x: 0, y: 0, width: 10, height: 10 }, port),
      mergeDownKeeping('ink', port),
    ])

    run(STACK, emptyHistory(), both)

    expect(calls).toContain('restore:token')
    // Both parts held, and the one keeping or pouring back open on top of them.
    expect(seen).toEqual([3, 3, 3])
    expect(open).toBe(0)
  })

  // A hidden layer never goes into a merge, nor leaves the stack unseen.
  it('merges the shown layers only, the hidden one left where it is', () => {
    const { port, calls } = recordingPort()
    const three: CanvasState = {
      ...STACK,
      layers: [...STACK.layers, { ...pixelLayer('sky', 'Sky'), visible: false }],
    }

    const [merged] = run(three, emptyHistory(), mergeLayersKeeping(['base', 'ink', 'sky'], port))

    expect(merged.layers.map(layer => layer.id)).toEqual(['base', 'sky'])
    expect(calls).toEqual(['keep:base,base:mask departing:ink', 'merge:base<ink'])
  })

  // Undone without its pixels, the stack would come back over the merged ones: it stays done,
  // and leaves with every step under it, which no undo can reach now.
  it('stays done when the kept pixels are gone, and leaves the history with what is under it', () => {
    const { port } = recordingPort({ restorable: false })
    let [state, history] = run(STACK, emptyHistory(), renameLayer('ink', 'Paint'))
    const merge = mergeDownKeeping('ink', port)
    ;[state, history] = run(state, history, merge)

    const [after, steps] = undo(state, history)

    expect(after).toBe(state)
    expect(steps.past).toEqual([])
    expect(steps.dropped).toBe(merge)
    expect(undo(after, steps)[1]).toBe(steps)
  })

  // Shared by every crop, an older crop's keep stayed while a later one did, and a lost one cut
  // the history at the wrong crop.
  it('gives each step an id of its own, its kind first', () => {
    const { port } = recordingPort()
    const rect = { x: 0, y: 0, width: 10, height: 10 }
    const [first, second] = [cropKeeping(rect, port), cropKeeping(rect, port)]

    expect(first.id).toMatch(/^canvas:crop:/)
    expect(first.id).not.toBe(second.id)
  })

  // Held apart, a departed layer's surface was let go past a small budget of its own, and the undo
  // gave the layer back empty: twenty layers of 2048² flattened came back sixteen empty.
  it('flattens into the new layer, its keep holding every layer it takes off', () => {
    const { port, calls } = recordingPort()

    const [flat] = run(STACK, emptyHistory(), flattenKeeping('flat', 'Background', port))

    expect(flat.layers.map(layer => layer.id)).toEqual(['flat'])
    expect(calls).toEqual(['keep: departing:base,ink', 'flatten:flat'])
  })

  it('deletes a layer, its keep holding it — a group with everything in it', () => {
    const { port, calls } = recordingPort()
    const grouped: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [pixelLayer('base', 'Base'), groupLayer('g', 'G', [pixelLayer('a', 'A')])],
      activeLayerId: 'a',
    }

    const [left, history] = run(grouped, emptyHistory(), removeLayerKeeping('g', port))

    expect(left.layers.map(layer => layer.id)).toEqual(['base'])
    undo(left, history)
    expect(calls).toEqual(['keep: departing:g,a', 'restore:token'])
  })

  it('copies the pixels of a group’s every layer into its copy', () => {
    const { port, calls } = recordingPort()
    const grouped: CanvasState = {
      ...DEFAULT_CANVAS,
      layers: [groupLayer('g', 'G', [pixelLayer('a', 'A'), pixelLayer('b', 'B')])],
      activeLayerId: 'a',
    }
    let next = 0
    const newId = () => `n${(next += 1)}`

    run(grouped, emptyHistory(), duplicateKeeping('g', 'copy', 'G copy', newId, port))

    expect(calls).toEqual(['copy:g>copy', 'copy:a>n1', 'copy:b>n2'])
  })

  it('crops every surface and gives the frame and its pixels back on undo', () => {
    const { port, calls } = recordingPort()
    const [cropped, history] = run(
      STACK,
      emptyHistory(),
      cropKeeping({ x: 10, y: 10, width: 100, height: 50 }, port),
    )

    expect(cropped).toMatchObject({ width: 100, height: 50 })
    const [back] = undo(cropped, history)
    expect(back).toMatchObject({ width: STACK.width, height: STACK.height })
    expect(calls).toEqual(['keep:all', 'crop:100x50', 'restore:token'])
  })

  it('keeps every surface for a resized frame, and refuses the size it already has', () => {
    const { port, calls } = recordingPort()
    const same = resizeCanvasKeeping(STACK.width, STACK.height, port)
    expect(same.refuses?.(STACK)).toBe(true)

    const [grown] = run(STACK, emptyHistory(), resizeCanvasKeeping(2048, 512, port))

    expect(grown).toMatchObject({ width: 2048, height: 512 })
    expect(calls).toEqual(['keep:all', 'recut:2048x512'])
  })
})

describe('a mask with its pixels', () => {
  const masked: CanvasState = {
    ...STACK,
    layers: [
      pixelLayer('base', 'Base'),
      { ...pixelLayer('ink', 'Ink'), mask: { enabled: true, linked: true } },
    ],
  }
  const maskOf = (state: CanvasState) => state.layers[1]?.mask

  it('is given filled as asked, and filled again on redo — its surface left with it', () => {
    const { port, calls } = recordingPort()
    const [given, history] = run(STACK, emptyHistory(), addMaskKeeping('ink', 'hide', port))
    expect(maskOf(given)).toEqual({ enabled: true, linked: true })

    const [back, undone] = undo(given, history)
    expect(maskOf(back)).toBeUndefined()
    redo(back, undone)

    expect(calls).toEqual(['fill:ink:hide', 'fill:ink:hide'])
  })

  it('is deleted with its pixels kept, and poured back on undo', () => {
    const { port, calls } = recordingPort()
    const [gone, history] = run(masked, emptyHistory(), deleteMaskKeeping('ink', port))
    expect(maskOf(gone)).toBeUndefined()

    const [back] = undo(gone, history)

    expect(maskOf(back)).toEqual({ enabled: true, linked: true })
    expect(calls).toEqual([`keep:${maskKey('ink')}`, 'restore:token'])
  })

  it('is applied: the layer and its mask kept, the pixels cut, both back on undo', () => {
    const { port, calls } = recordingPort()
    const [applied, history] = run(masked, emptyHistory(), applyMaskKeeping('ink', port))
    expect(maskOf(applied)).toBeUndefined()

    undo(applied, history)

    expect(calls).toEqual([`keep:ink,${maskKey('ink')}`, 'apply:ink', 'restore:token'])
  })
})

describe('a mask inverted twice', () => {
  // Merged under a held gesture, the two inverts were one step whose undo inverted once.
  it('is two steps, never merged into one', () => {
    const { port } = recordingPort()
    let [state, history] = run(STACK, emptyHistory(), invertMaskStep('ink', port))
    ;[state, history] = runCoalescing(state, history, invertMaskStep('ink', port))

    expect(history.past).toHaveLength(2)
  })
})

describe('a mask inverted', () => {
  it('runs again both ways and keeps nothing: an invert undoes itself', () => {
    const { port, calls } = recordingPort()
    const [inverted, history] = run(STACK, emptyHistory(), invertMaskStep('ink', port))

    undo(inverted, history)

    expect(calls).toEqual(['invert:ink', 'invert:ink'])
  })
})

describe('a canvas resized', () => {
  it('keeps nothing when it only grows, everything when it shrinks', () => {
    const grow = recordingPort()
    run({ ...STACK, width: 10, height: 10 }, emptyHistory(), resizeCanvasKeeping(20, 10, grow.port))
    const shrink = recordingPort()
    run(
      { ...STACK, width: 10, height: 10 },
      emptyHistory(),
      resizeCanvasKeeping(5, 10, shrink.port),
    )

    expect(grow.calls).toEqual(['recut:20x10'])
    expect(shrink.calls).toEqual(['keep:all', 'recut:5x10'])
  })
})
