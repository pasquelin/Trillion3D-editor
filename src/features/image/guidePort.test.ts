import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { addGuide, renameLayer } from '@/engines/canvas/commands'
import {
  canvasEntryOf,
  canvasSteps,
  forgetCanvas,
  holdCanvas,
  runCanvasCommand,
} from '@/stores/canvases'
import { guidePort } from './guidePort'

const PATH = 'Images/Guides.png'

const guides = () => canvasEntryOf(PATH)?.state.guides.map(guide => guide.id) ?? []
const steps = () => canvasEntryOf(PATH)?.history.past.length ?? 0

beforeEach(() => holdCanvas(PATH, DEFAULT_CANVAS, []))
afterEach(() => forgetCanvas(PATH))

describe('a guide dropped back on its ruler', () => {
  it('leaves no step when it was laid down by the same drag', () => {
    const port = guidePort(() => PATH)

    port.beginDrag()
    const id = port.add('x', 10)
    port.move(id, 40)
    port.remove(id)
    port.endDrag()

    expect(guides()).toEqual([])
    expect(steps()).toBe(0)
  })

  // Discarding the last step blindly threw away the edit that had slipped in, and kept the guide.
  it('takes back nothing but itself when another edit landed during the drag', () => {
    const port = guidePort(() => PATH)

    port.beginDrag()
    const id = port.add('x', 10)
    runCanvasCommand(PATH, renameLayer('layer-1', 'Agent'))
    port.remove(id)
    port.endDrag()

    expect(guides()).toEqual([])
    expect(canvasEntryOf(PATH)?.state.layers[0]?.name).toBe('Agent')
  })

  // The history discarded mid-drag, its empty past still stands on the guide's step: read as the
  // last entry, the guide was « discarded » with nothing undone, and stayed.
  it('goes when the history was discarded during the drag', () => {
    const port = guidePort(() => PATH)

    port.beginDrag()
    const id = port.add('x', 10)
    canvasSteps.clear(PATH)
    port.remove(id)
    port.endDrag()

    expect(guides()).toEqual([])
  })

  it('is one undo step when an existing guide is dragged onto it', () => {
    runCanvasCommand(PATH, addGuide({ id: 'g', axis: 'y', position: 20 }))
    const port = guidePort(() => PATH)

    port.beginDrag()
    port.move('g', 30)
    port.move('g', 0)
    port.remove('g')
    port.endDrag()

    expect(guides()).toEqual([])
    expect(steps()).toBe(2)
    canvasSteps.undo(PATH)
    expect(canvasEntryOf(PATH)?.state.guides).toEqual([{ id: 'g', axis: 'y', position: 20 }])
  })
})
