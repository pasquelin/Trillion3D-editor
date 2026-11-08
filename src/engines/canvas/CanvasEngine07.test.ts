// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { RULER_SIZE } from './CanvasOverlay'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer, type Transform } from './canvasState'
import { DEFAULT_VIEW, type Viewport } from './viewport'

/**
 * jsdom has no WebGL context, so Pixi is doubled. What is tested here is what the engine
 * *decides* — which surfaces it builds, which gesture a click starts, what it publishes — never
 * what lands on the GPU, which only a real renderer could tell.
 *
 * It exists because the alternative was believed for a while: that this file could not be tested
 * at all. A guard added to `apply` then silently stopped a freshly opened document from ever
 * building a texture, and nothing caught it.
 */
import type { Placed } from './canvasEngineTest-fixtures'
import {
  canvasGpu,
  drag,
  mounted,
  nextFrame,
  press,
  release,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'

describe('the layer transform', () => {
  /** One layer, with the transform under test, and the sprite the engine built for it. */
  async function placed(transform: Partial<Transform>): Promise<Placed> {
    const layer = {
      ...pixelLayer('layer-1', 'Background'),
      transform: { ...IDENTITY, ...transform },
    }
    // A test may place twice, and each mount builds its own sprites.
    canvasGpu().sprites = []
    await mounted({ ...DEFAULT_CANVAS, layers: [layer], activeLayerId: layer.id })

    const sprite = canvasGpu().sprites[0]
    if (!sprite) throw new Error('the engine built no sprite for the layer')
    return sprite
  }

  it('turns, scales and skews the sprite the way the state says', async () => {
    const sprite = await placed({ rotation: Math.PI / 2, scaleX: 2, scaleY: 3, skewX: 0.1 })

    expect(sprite.rotation).toBe(Math.PI / 2)
    expect(sprite.scale).toMatchObject({ x: 2, y: 3 })
    expect(sprite.skew).toMatchObject({ x: 0.1, y: 0 })
  })

  // The origin is a fraction of the box, so a resize does not move the pivot.
  it('pivots on the fraction of the box the origin names', async () => {
    const sprite = await placed({ originX: 0.5, originY: 0.25 })

    expect(sprite.pivot).toMatchObject({ x: 512, y: 256 })
  })

  /**
   * A pivot displaces the sprite by itself. Without the compensation, moving the origin of an
   * otherwise untouched layer would slide it across the document — which the type forbids.
   */
  it('leaves an untransformed layer where the state put it, whatever its origin', async () => {
    const centred = await placed({ x: 10, y: 20, originX: 0.5, originY: 0.5 })
    expect(centred.position.x - centred.pivot.x).toBe(10)
    expect(centred.position.y - centred.pivot.y).toBe(20)

    const cornered = await placed({ x: 10, y: 20, originX: 0, originY: 0 })
    expect(cornered.position).toMatchObject({ x: 10, y: 20 })
  })
})

describe('the ruler bands', () => {
  it('lays a guide down from the top band', async () => {
    const { host, guides } = await mounted()
    press(host, 120, RULER_SIZE - 5)

    expect(guides.calls).toEqual(['begin', 'add:y:15'])
  })

  it('lays a vertical one from the left band', async () => {
    const { host, guides } = await mounted()
    press(host, RULER_SIZE - 5, 120)

    expect(guides.calls[1]).toMatch(/^add:x:/)
  })

  // The corner square is inert chrome. Falling through to the tool meant a brush dab there, and
  // a whole layer flooded with the bucket.
  it('starts nothing at all in the corner where the two bands meet', async () => {
    const { host, guides } = await mounted()
    const renders = canvasGpu().renders
    press(host, 4, 4)

    expect(guides.calls).toEqual([])
    // The bucket used to flood the whole layer from here, and the brush used to leave a dab.
    expect(canvasGpu().renders).toBe(renders)
  })

  it('throws a guide away when it is dropped back on the chrome', async () => {
    const { host, guides } = await mounted()
    press(host, 120, 5)
    release(8, 8)

    expect(guides.calls).toEqual(['begin', 'add:y:5', 'remove:guide-1', 'end'])
  })

  it('sticks a new guide to the frame edge it was dropped near', async () => {
    const { engine, host, guides } = await mounted()
    engine.setView(VIEW_1_1)
    press(host, 120, 5)

    expect(guides.calls).toEqual(['begin', 'add:y:0'])
  })

  it('keeps it when it is dropped on the canvas', async () => {
    const { host, guides } = await mounted()
    press(host, 120, 5)
    release(200, 200)

    expect(guides.calls).toEqual(['begin', 'add:y:5', 'end'])
  })

  // A middle-button pan can land mid-drag: a guide gesture left open would make the next drag of
  // that guide re-create it rather than move it.
  it('closes an open guide drag when a pan takes the pointer', async () => {
    const { host, guides } = await mounted()
    press(host, 120, 5)
    press(host, 200, 200, 1)

    expect(guides.calls).toEqual(['begin', 'add:y:5', 'end'])
  })
})

describe('the view', () => {
  it('publishes a pan once a frame rather than once per pointer move', async () => {
    const { host, viewports } = await mounted()
    press(host, 200, 200, 1)
    for (const x of [210, 220, 230]) {
      drag(host, x, 200)
    }

    expect(viewports).toEqual([])
    await nextFrame()
    expect(viewports).toHaveLength(1)
  })

  /**
   * `setView` ignores the viewport it published itself, which comes back one React commit late.
   * It must not ignore a command that lands in the same window — ⌘0 during a trackpad glide.
   */
  it('takes a command that arrives while a pan is still being published', async () => {
    const { engine, host } = await mounted()
    press(host, 200, 200, 1)
    drag(host, 260, 200)

    const commanded: Viewport = { x: 12, y: 34, scale: 3 }
    engine.setView({ ...DEFAULT_VIEW, viewport: commanded })
    // A second push of the same viewport, as React re-renders: still the command, not the pan.
    engine.setView({ ...DEFAULT_VIEW, viewport: commanded })

    drag(host, 261, 200)
    expect(canvasGpu().renders).toBeGreaterThan(0)
  })
})
