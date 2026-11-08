// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, pixelLayer } from './canvasState'
import { PixelPatches } from './PixelPatches'
import { canvasGpu, mounted, press, release } from './canvasEngineTest-fixtures'

/** A stroke laid by call, the way an agent paints (`image.paintStroke`, `image.erase`). */
describe('a stroke laid by call', () => {
  const LINE = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
  ]

  it('is one history entry, however many points it runs through', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')

    expect(engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toBeNull()

    expect(patches).toHaveLength(1)
  })

  it('writes on the armed layer’s surface', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const painted = canvasGpu().painted.length

    engine.strokeAlong(LINE, 'eraser', DEFAULT_BRUSH)

    expect(canvasGpu().painted.length).toBeGreaterThan(painted)
  })

  it('leaves the bar armed with what the hand held', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'move')

    engine.strokeAlong(LINE, 'pencil', { ...DEFAULT_BRUSH, size: 4 })
    // Still the move tool: a press on the canvas paints nothing.
    press(host, 300, 300)

    expect(patches).toHaveLength(1)
  })

  it('closes its history entry even when a dab fails midway', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    const touch = PixelPatches.prototype.touch
    let touches = 0
    const failing = vi.spyOn(PixelPatches.prototype, 'touch').mockImplementation(function (
      this: PixelPatches,
      rect,
    ) {
      touches += 1
      if (touches > 1) throw new Error('lost')
      touch.call(this, rect)
    })
    onTestFinished(() => failing.mockRestore())

    expect(() => engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toThrow('lost')

    // What the first dab wrote is one entry an undo can take back, not a recording left open.
    expect(patches).toHaveLength(1)
  })

  it('paints nothing, and says so, on a layer whose pixels are padlocked', async () => {
    const { engine, patches } = await mounted({
      ...DEFAULT_CANVAS,
      layers: [
        {
          ...pixelLayer('layer-1', 'Background'),
          locked: { pixels: true, position: false, alpha: false },
        },
      ],
    })

    expect(engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toBe('paintLocked')
    expect(patches).toEqual([])
  })

  it('lays nothing for a stroke with no point, and has nothing to refuse', async () => {
    const { engine, patches } = await mounted()

    expect(engine.strokeAlong([], 'brush', DEFAULT_BRUSH)).toBeNull()
    expect(patches).toEqual([])
  })

  it('says a stroke is under way in its tab', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)

    expect(engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toBe('paintBusy')
  })

  // An agent's stroke during a drag by hand waits for it, then lands as a step of its own.
  it('is waited on until the hand lets go, then lands', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)
    const answers: boolean[] = []

    const waiting = engine.handsFree(10_000).then(free => answers.push(free))
    await Promise.resolve()
    expect(answers).toEqual([])
    release(300, 300)
    await waiting

    expect(answers).toEqual([true])
    expect(engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toBeNull()
  })

  it('stops waiting on a hand that never lets go, and is refused', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)

    expect(await engine.handsFree(5)).toBe(false)
    expect(engine.strokeAlong(LINE, 'brush', DEFAULT_BRUSH)).toBe('paintBusy')
  })

  it('waits on nothing with no hand on the tab', async () => {
    const { engine } = await mounted()

    expect(await engine.handsFree(5)).toBe(true)
  })
})
