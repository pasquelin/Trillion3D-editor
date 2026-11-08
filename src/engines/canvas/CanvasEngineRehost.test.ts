// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS, shapeLayer, textLayer, type CanvasState } from './canvasState'
import { canvasGpu, mounted, press, release } from './canvasEngineTest-fixtures'

/** A picture's tab laid down again under its moved file: the engine moves, its work with it. */
describe('moving the engine into another element', () => {
  it('takes its canvases there, and hears the pointer there alone', async () => {
    const { engine, host, patches } = await mounted()
    const next = document.body.appendChild(document.createElement('div'))

    engine.rehost(next)
    press(host, 100, 100)
    release()
    press(next, 100, 100)
    release()

    expect(next.querySelectorAll('canvas')).toHaveLength(2)
    expect(host.querySelectorAll('canvas')).toHaveLength(0)
    expect(patches).toHaveLength(1)
  })

  it('does nothing for the element it already fills', async () => {
    const { engine, host } = await mounted()

    engine.rehost(host)

    expect(host.querySelectorAll('canvas')).toHaveLength(2)
  })
})

/** Every kind a picture holds: pixels, a caption, a shape. */
const EVERY_KIND: CanvasState = {
  ...DEFAULT_CANVAS,
  layers: [
    ...DEFAULT_CANVAS.layers,
    textLayer('caption', 'Bonjour', { x: 20, y: 900 }),
    shapeLayer(
      'star',
      'Star',
      { x: 600, y: 100 },
      {
        shape: 'star',
        from: { x: 0, y: 0 },
        to: { x: 300, y: 300 },
        sides: 5,
        fill: 0x3060d0,
        stroke: null,
      },
    ),
  ],
}

/** The sprites standing on the stage, drawn: what a frame puts on screen. */
const drawnSprites = () =>
  canvasGpu().sprites.filter(sprite => !sprite.destroyed && sprite.parent && sprite.visible).length

describe('the host changing size or place', () => {
  it('keeps every kind of layer drawn, and draws none of them again', async () => {
    const { engine } = await mounted(EVERY_KIND)
    const shown = drawnSprites()
    const painted = canvasGpu().painted.length
    expect(shown).toBeGreaterThanOrEqual(3)

    // A side column opened, the band dragged, the window resized, the tab laid down elsewhere.
    window.dispatchEvent(new Event('resize'))
    engine.rehost(document.body.appendChild(document.createElement('div')))
    window.dispatchEvent(new Event('resize'))

    expect(drawnSprites()).toBe(shown)
    // No surface was written: a caption or a shape cleared on the way would be a paint here.
    expect(canvasGpu().painted.length).toBe(painted)
  })
})

describe('the picture’s edge', () => {
  it('clips what the screen shows to the picture, and follows its size', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS)
    expect(canvasGpu().stamps).toContainEqual({ x: 0, y: 0, width: 1024, height: 1024 })

    engine.apply({ ...DEFAULT_CANVAS, width: 512, height: 2048 })

    expect(canvasGpu().stamps).toContainEqual({ x: 0, y: 0, width: 512, height: 2048 })
  })
})

describe('a host that settles its size after the first frame', () => {
  it('clears the screen before every frame, so the frame drawn first never stays under the next', async () => {
    const { engine } = await mounted(EVERY_KIND)
    // The column beside it opens while the picture loads: the host takes another box.
    engine.rehost(document.body.appendChild(document.createElement('div')))
    window.dispatchEvent(new Event('resize'))
    engine.apply({ ...EVERY_KIND, width: 512 })

    const { screen } = canvasGpu()
    expect(screen.filter(step => step === 'frame').length).toBeGreaterThan(1)
    screen.forEach((step, at) => {
      if (step === 'frame') expect(screen[at - 1]).toBe('clear')
    })
  })
})
