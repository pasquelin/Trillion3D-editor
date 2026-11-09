import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { composed, type Command } from '@/core/history'
import { DEFAULT_CANVAS, type CanvasState, type Guide } from '@/engines/canvas/canvasState'
import {
  addGuide,
  addGuideId,
  paintPixels,
  paintPixelsId,
  renameLayer,
} from '@/engines/canvas/commands'
import { i18n } from '@/i18n/i18n'
import {
  canvasEntryOf,
  canvasSteps,
  discardLastCanvasStep,
  forgetCanvas,
  forgetCanvasStep,
  handEnginesWith,
  holdCanvas,
  runCanvasCommand,
} from './canvases'
import { useLogStore } from './editor'

const WALL = 'Textures/Wall.png'

/** Whether the pixels the steps below pour back are gone. */
const gone = { now: false }

/** A step that renames the layer, and cannot be undone once `gone.now` is up. */
function renamed(name: string): Command<CanvasState> {
  const rename = renameLayer('layer-1', name)
  let failed = false
  return {
    ...rename,
    revert: state => ((failed = gone.now), failed ? state : rename.revert(state)),
    failed: () => failed,
    canRevert: () => !gone.now,
  }
}

const told = () =>
  useLogStore
    .getState()
    .entries.filter(entry => entry.text === i18n.t('undoHistory.stopped', { path: WALL }))

const name = () => canvasEntryOf(WALL)?.state.layers[0]?.name
const ids = () => canvasEntryOf(WALL)?.history.past.map(step => step.id)

beforeEach(() => holdCanvas(WALL, DEFAULT_CANVAS, []))

afterEach(() => {
  gone.now = false
  forgetCanvas(WALL)
})

describe('a step that can no longer be undone', () => {
  // ⌘Z only emptied the list, without a word.
  it('stays done, leaves with the steps under it, answers stopped and says so once', () => {
    runCanvasCommand(WALL, renamed('Paint'))
    const logged = told().length
    gone.now = true

    expect(canvasSteps.undo(WALL)).toBe('stopped')

    expect(name()).toBe('Paint')
    expect(canvasEntryOf(WALL)?.history.past).toEqual([])
    expect(told().length - logged).toBe(1)
  })

  // Asked first, the part that cannot be undone keeps the others from being undone.
  it('leaves a step of several parts whole', () => {
    runCanvasCommand(WALL, composed('both', [renamed('Paint'), renameLayer('layer-1', 'Ink')]))
    gone.now = true

    expect(canvasSteps.jump(WALL, 0)).toBe('stopped')

    expect(name()).toBe('Ink')
  })

  it('answers moved for a move made, still for none', () => {
    runCanvasCommand(WALL, renameLayer('layer-1', 'Ink'))
    const logged = told().length

    expect(canvasSteps.undo(WALL)).toBe('moved')
    expect(canvasSteps.undo(WALL)).toBe('still')
    expect(told().length).toBe(logged)
  })
})

// The engine, brought to a step, can let a stroke's tiles go from inside the move: taken off at
// once, the stroke came back with the move's own write.
describe('a stroke lost during a move', () => {
  const stroke = paintPixels('p', { sync: () => undefined, restore: () => true })

  /** A step whose apply loses the stroke, as a resize does, and runs `inside` meanwhile. */
  function losing(inside: () => void = () => undefined): Command<CanvasState> {
    const rename = renameLayer('layer-1', 'Big')
    return {
      ...rename,
      apply: state => {
        forgetCanvasStep(WALL, paintPixelsId('p'))
        inside()
        return rename.apply(state)
      },
    }
  }

  it('leaves the history the move writes', () => {
    runCanvasCommand(WALL, stroke)

    runCanvasCommand(WALL, losing())

    expect(ids()).toEqual([renameLayer('layer-1', 'Big').id])
  })

  // A move inside another of the same picture takes off nothing: the outer one's write would put
  // it back.
  it('leaves it too when a move runs inside the move', () => {
    runCanvasCommand(WALL, stroke)

    runCanvasCommand(
      WALL,
      losing(() => void canvasSteps.undo(WALL)),
    )

    expect(ids()).toEqual([renameLayer('layer-1', 'Big').id])
  })
})

// Rolled back after its first part was drawn, the engine stayed on that part's stack: the store,
// handed back the same state, never pushed it again.
describe('a step that fails half through', () => {
  it('hands the engine the stack it started from again', () => {
    let failed = false
    const fails: Command<CanvasState> = {
      id: 'fails',
      apply: state => ((failed = true), state),
      revert: state => state,
      failed: () => failed,
    }
    const before = canvasEntryOf(WALL)?.state
    const handed: CanvasState[] = []
    handEnginesWith((path, state) => path === WALL && handed.push(state))

    expect(runCanvasCommand(WALL, composed('both', [renameLayer('layer-1', 'Ink'), fails]))).toBe(
      false,
    )

    expect(canvasEntryOf(WALL)?.state).toBe(before)
    expect(handed).toEqual([before])
  })
})

describe('the last step discarded by name', () => {
  const guide: Guide = { id: 'g', axis: 'x', position: 10 }

  it('takes back the step named, and leaves nothing for ⇧⌘Z', () => {
    runCanvasCommand(WALL, addGuide(guide))

    expect(discardLastCanvasStep(WALL, addGuideId('g'))).toBe(true)
    expect(canvasEntryOf(WALL)?.state.guides).toEqual([])
    expect(canvasEntryOf(WALL)?.history.future).toEqual([])
  })

  // The history discarded since, its empty past stands on that step (`markOf`): read as the last
  // entry, it was « discarded » without a thing undone — a caption left empty on blur, a guide
  // dropped back on its ruler, both stayed.
  it('takes back nothing, and writes nothing, when the step is no longer the last entry', () => {
    runCanvasCommand(WALL, addGuide(guide))
    canvasSteps.clear(WALL)
    const held = canvasEntryOf(WALL)

    expect(discardLastCanvasStep(WALL, addGuideId('g'))).toBe(false)
    expect(canvasEntryOf(WALL)).toBe(held)

    runCanvasCommand(WALL, renameLayer('layer-1', 'Agent'))
    expect(discardLastCanvasStep(WALL, addGuideId('g'))).toBe(false)
    expect(name()).toBe('Agent')
  })
})
