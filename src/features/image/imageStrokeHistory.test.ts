// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import {
  canvasGpu,
  drag,
  flushMicrotasks,
  press,
  release,
} from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine, WALL } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { markOf } from '@/core/history'
import { canvasEntryOf, canvasSteps } from '@/stores/canvases'
import { pixelPort } from './pixelPort'

/**
 * Strokes in the history of a real engine, against the Pixi double, its strokes recorded and
 * dropped through the store's own port: what the Undo History lists once the engine let a
 * stroke's tiles go from inside a move, and what a jump over many strokes draws.
 */

const port = pixelPort(() => WALL)
const { act, drawn, tab } = pictureOnEngine({
  tool: 'brush',
  told: { onPixels: port.record, onPixelsDropped: port.drop },
})

const stroke = () =>
  act('image.paintStroke', {
    points: [
      { x: 4, y: 4 },
      { x: 20, y: 20 },
    ],
  })

/** The steps the Undo History lists, by kind: a stroke is `pixels`. */
const listed = () => {
  const held = canvasEntryOf(WALL)?.history
  const kind = (id: string) =>
    id.split(':')[0] === 'pixels' ? 'pixels' : id.split(':').slice(0, 2).join(':')
  return (
    held && {
      past: held.past.map(one => kind(one.id)),
      future: held.future.map(one => kind(one.id)),
    }
  )
}

// Resized, the surfaces let every stroke's tiles go from inside the step: written over by the
// step's own write, the stroke came back as a dead step whose ⌘Z emptied the past.
describe('a stroke whose tiles a resize let go', () => {
  it('leaves the history the resize writes', async () => {
    await stroke()
    const painted = canvasEntryOf(WALL)?.history.past.at(-1)

    await act('image.resizeImage', { width: 16 })

    expect(listed()).toEqual({ past: ['canvas:resample'], future: [] })
    const history = canvasEntryOf(WALL)?.history
    expect(history?.dropped).toBe(painted)
    expect(history && markOf(history)?.id).toMatch(/^canvas:resample/)
  })

  it('leaves the history a redo of the resize writes', async () => {
    await act('image.resizeImage', { width: 16 })
    await stroke()
    await act('image.undo')
    await act('image.undo')

    await act('image.redo')

    expect(listed()).toEqual({ past: ['canvas:resample'], future: [] })
  })

  it('leaves the history a jump over the resize writes', async () => {
    await act('image.resizeImage', { width: 16 })
    await stroke()
    canvasSteps.jump(WALL, 0)
    drawn()

    canvasSteps.jump(WALL, 1)
    drawn()

    expect(listed()).toEqual({ past: ['canvas:resample'], future: [] })
  })
})

describe('a jump over many strokes', () => {
  // Each stroke crossed brought the engine to its stack and laid its tiles back, and drew the
  // whole stage each time: a frame per stroke, nobody seeing any but the last.
  it('lays every stroke back and draws the screen once', async () => {
    for (let n = 0; n < 12; n += 1) await stroke()
    await flushMicrotasks()
    const painted = canvasGpu().painted.length
    const shown = () => canvasGpu().renders - canvasGpu().painted.length
    const before = shown()

    expect(canvasSteps.jump(WALL, 0)).toBe('moved')
    drawn()
    await flushMicrotasks()

    expect(listed()).toEqual({ past: [], future: Array(12).fill('pixels') })
    expect(canvasGpu().painted.length - painted).toBeGreaterThanOrEqual(12)
    expect(shown() - before).toBe(1)
  })
})

// Run over a stroke under way, ⌘Z undid the stroke before it while the brush laid its press-time
// pixels back over what the undo changed: the undone stroke showed again, and the new one's undo
// brought it back.
describe('⌘Z while a stroke is under way by hand', () => {
  it('waits for the hand to let go, then undoes the stroke it laid, the one before standing', async () => {
    await stroke()
    const before = canvasEntryOf(WALL)?.history.past.at(-1)
    // Past the rulers (20 px at 1:1), on the 32 px picture.
    press(tab(), 22, 22)
    drag(tab(), 26, 26)

    const undone = act('image.undo')
    await flushMicrotasks()
    expect(canvasEntryOf(WALL)?.history.past.at(-1)).toBe(before)
    drag(tab(), 30, 30)
    release(30, 30)
    await undone

    expect(listed()).toEqual({ past: ['pixels'], future: ['pixels'] })
    expect(canvasEntryOf(WALL)?.history.past.at(-1)).toBe(before)
    await act('image.undo')
    expect(listed()).toEqual({ past: [], future: ['pixels', 'pixels'] })
  })
})
