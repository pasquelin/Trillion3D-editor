import { describe, expect, it } from 'vitest'
import { emptyHistory, redo, run, undo } from '@/core/history'
import { DEFAULT_CANVAS, groupLayer, pixelLayer, type CanvasState } from './canvasState'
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
  resizeCanvasKeeping,
  type StructurePort,
} from './commandsSurfaces'
import { maskKey } from './compositor'

/** A port that writes down what the engine was asked, and pours back what `restorable` says. */
function recordingPort(restorable = true) {
  const calls: string[] = []
  const port: StructurePort = {
    keep: ids => (calls.push(`keep:${ids === null ? 'all' : ids.join(',')}`), 'token'),
    restore: token => (calls.push(`restore:${token}`), restorable),
    lost: id => void calls.push(`lost:${id}`),
    mergeInto: (below, above) => void calls.push(`merge:${below}<${above}`),
    flattenInto: id => void calls.push(`flatten:${id}`),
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
  return { port, calls }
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
    expect(calls).toEqual(['keep:base', 'merge:base<ink', 'restore:token'])
  })

  it('merges several: draws each into the bottom one, bottom up, keeping only that one', () => {
    const { port, calls } = recordingPort()
    const three = { ...STACK, layers: [...STACK.layers, pixelLayer('sky', 'Sky')] }
    const [merged, history] = run(three, emptyHistory(), mergeLayersKeeping(['sky', 'base'], port))

    expect(merged.layers.map(layer => layer.id)).toEqual(['ink', 'base'])
    undo(merged, history)
    expect(calls).toEqual(['keep:base', 'merge:base<sky', 'restore:token'])
  })

  it('runs the pixel half again on redo, against the stack the undo gave back', () => {
    const { port, calls } = recordingPort()
    const [merged, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))
    const [back, undone] = undo(merged, history)
    calls.length = 0

    redo(back, undone)

    expect(calls).toEqual(['keep:base', 'merge:base<ink'])
  })

  it('takes the entry out of the history when the kept pixels are gone', () => {
    const { port, calls } = recordingPort(false)
    const [merged, history] = run(STACK, emptyHistory(), mergeDownKeeping('ink', port))

    undo(merged, history)

    expect(calls.at(-1)).toBe(`lost:${history.past[0]?.id}`)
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

  it('flattens into the new layer, keeping nothing: the departed layers come back by themselves', () => {
    const { port, calls } = recordingPort()

    const [flat] = run(STACK, emptyHistory(), flattenKeeping('flat', 'Background', port))

    expect(flat.layers.map(layer => layer.id)).toEqual(['flat'])
    expect(calls).toEqual(['flatten:flat'])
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
