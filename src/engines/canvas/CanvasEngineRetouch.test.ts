// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  copyRead,
  drag,
  drawsTexture,
  mounted,
  padlocked,
  press,
  release,
  stacked,
  strokeBy,
  texturesFromHere,
} from './canvasEngineTest-fixtures'

/**
 * The blur and sharpen brushes against the Pixi double: what they read, the pass they draw it
 * through, what they free, and where they are refused — never what lands on a real GPU.
 */

/** What a cut of the copy is, as the Pixi double builds it. */
type Cut = {
  source: unknown
  frame: { x: number; y: number; width: number; height: number }
  updates: number
  destroyed: boolean
}

/** What a pass hung on a dab is, as the doubles build them: a blur, or a sharpen. */
type Pass = {
  strength?: number
  repeatEdgePixels?: boolean
  destroyed?: boolean
  options?: { resources: { sharpenUniforms: { uAmount: { value: number } } } }
}

/** The dabs reading `copy`: sprites of a cut of it, each with its pass. */
function dabsOf(copy: { source: unknown } | undefined) {
  return canvasGpu()
    .sprites.filter(sprite => {
      // The double's sprites keep what they draw; a cut keeps what it was cut from.
      const cut = sprite.texture as Partial<Cut> | null
      return copy !== undefined && cut?.source === copy.source
    })
    .map(sprite => ({
      sprite,
      // Read back as the double built them: a cut, and the pass on top.
      cut: sprite.texture as Cut,
      pass: sprite.filters[0] as Pass | undefined,
    }))
}

describe('the blur brush', () => {
  it('blurs a COPY of the surface under a soft disc, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'blur')
    const textures = texturesFromHere()

    press(host, 100, 100)
    drag(host, 140, 100)
    const [copy] = textures
    const held = copy?.destroyed
    const dabs = dabsOf(copy)
    release(140, 100)

    // The copy, at the surface's size, poured before any dab: the surface is never read live.
    expect(copy).toMatchObject({ width: 1024, height: 1024 })
    expect(canvasGpu().painted[0]).toBe(copy?.id)
    expect(canvasGpu().painted).toContain(0)
    expect(dabs.length).toBeGreaterThan(0)
    for (const { sprite, pass } of dabs) {
      expect(sprite.mask).not.toBeNull()
      expect(pass).toMatchObject({ repeatEdgePixels: true })
      expect(pass?.strength).toBeGreaterThan(0)
    }
    expect(patches).toHaveLength(1)
    expect(held).toBe(false)
    // The cut and the pass go with the stroke; the copy is kept for the next one.
    expect(copy?.destroyed).toBe(false)
    expect(dabs.every(({ cut }) => cut.destroyed)).toBe(true)
    expect(dabs[0]?.pass?.destroyed).toBe(true)
  })

  it('moves one cut under every dab of a stroke rather than cutting one per move', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'blur')
    const textures = texturesFromHere()

    press(host, 100, 100)
    drag(host, 140, 100)
    drag(host, 180, 100)
    drag(host, 220, 100)
    const dabs = dabsOf(textures[0])
    release(220, 100)

    expect(dabs).toHaveLength(1)
    expect(dabs[0]?.cut.updates).toBe(4)
    expect(dabs[0]?.cut.frame.x).toBeGreaterThan(150)
  })

  it('cuts the copy to the dab and as far as the blur reads, kept within the surface', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [100, 100])
    const middle = dabsOf(textures[0])[0]?.cut.frame
    // By call: a press in the corner would land on the rulers.
    texturesFromHere()
    engine.retouchAlong([{ x: 2, y: 2 }], 'blur', DEFAULT_BRUSH, 0.5)
    const corner = dabsOf(copyRead())[0]?.cut.frame

    if (!middle || !corner) throw new Error('no dab')
    expect(middle.x).toBeLessThan(100 - 12)
    expect(middle.x + middle.width).toBeGreaterThan(100 + 12)
    expect(middle.width).toBeLessThan(80)
    expect(corner).toMatchObject({ x: 0, y: 0 })
  })

  it('blurs as wide as the brush and as hard as the strength', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40 })

    engine.setStrength(1)
    const full = texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const fullStrength = dabsOf(full[0])[0]?.pass?.strength

    engine.setStrength(0.5)
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const halfStrength = dabsOf(copyRead())[0]?.pass?.strength

    expect(fullStrength).toBe(10)
    expect(halfStrength).toBe(5)
  })

  it('blurs in the layer’s own pixels, as far as the brush reaches there', async () => {
    const halved = stacked([
      {
        ...pixelLayer('layer-1', 'Background'),
        transform: { ...IDENTITY, scaleX: 0.5, scaleY: 0.5 },
      },
    ])
    const { engine, host } = await mounted(halved, 'blur')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40 })
    engine.setStrength(1)
    const textures = texturesFromHere()

    // On the layer, halved about its centre.
    strokeBy(host, [500, 500], [540, 500])

    // 10 document pixels at full strength are 20 of a layer shown at half its size.
    expect(dabsOf(textures[0])[0]?.pass?.strength).toBe(20)
  })

  it('reworks the mask’s greys when the mask is painted, and writes there', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine, host } = await mounted(masked, 'blur')
    engine.setPaintTarget('mask')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    // The layer's texture is built first, its mask second: the copy is poured from the mask.
    const poured = canvasGpu().sprites.find(sprite => drawsTexture(sprite, 1))
    expect(poured).toBeDefined()
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
    expect(dabsOf(textures[0]).length).toBeGreaterThan(0)
  })

  it('stops at the selection’s edge', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 200, height: 200 } })
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const sprites = new Set<unknown>(canvasGpu().sprites)
    const stencilled = canvasGpu().containers.filter(
      container => container.mask !== null && !sprites.has(container),
    )
    expect(stencilled.length).toBeGreaterThan(0)
  })

  it('lays nothing on a padlocked layer, by hand or by call', async () => {
    const { engine, host, patches } = await mounted(padlocked(), 'blur')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])
    const refusal = engine.retouchAlong([{ x: 10, y: 10 }], 'blur', DEFAULT_BRUSH, 1)

    expect(refusal).toBe('paintLocked')
    expect(patches).toEqual([])
    expect(textures).toEqual([])
  })
})

describe('the sharpen brush', () => {
  it('sharpens a copy through its own pass at the strength, freed with the stroke', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'sharpen')
    engine.setStrength(1)
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    strokeBy(host, [100, 100], [140, 100])

    const dabs = dabsOf(textures[0])
    expect(dabs.length).toBeGreaterThan(0)
    for (const { sprite, pass } of dabs) {
      expect(sprite.mask).not.toBeNull()
      expect(pass?.options?.resources.sharpenUniforms.uAmount.value).toBe(3)
    }
    expect(patches).toHaveLength(1)
    expect(textures[0]?.destroyed).toBe(false)
    expect(canvasGpu().filtersDestroyed).toBe(freed + 1)
  })
})

describe('a blur or sharpen stroke laid by call', () => {
  const LINE = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ]

  it('reworks the armed layer at the strength given, as one history entry', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    engine.setStrength(0)
    const textures = texturesFromHere()

    expect(engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)).toBeNull()

    const [copy] = textures
    // A 24 px brush at full strength blurs over half its radius.
    expect(dabsOf(copy)[0]?.pass?.strength).toBe(6)
    expect(patches).toHaveLength(1)
  })

  it('lets its copy go unless the hand holds a tool that reads one', async () => {
    const moving = await mounted(DEFAULT_CANVAS, 'move')
    const underMove = texturesFromHere()
    moving.engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)
    const cloning = await mounted(DEFAULT_CANVAS, 'clone')
    const underClone = texturesFromHere()
    cloning.engine.retouchAlong(LINE, 'sharpen', DEFAULT_BRUSH, 1)

    expect(underMove[0]?.destroyed).toBe(true)
    expect(underClone[0]?.destroyed).toBe(false)
  })

  it('leaves the hand’s tool armed', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'move')

    engine.retouchAlong(LINE, 'sharpen', DEFAULT_BRUSH, 1)
    texturesFromHere()
    strokeBy(host, [300, 300], [320, 300])

    expect(patches).toHaveLength(1)
    expect(canvasGpu().painted).toEqual([])
  })

  it('writes on the layer it names, not the armed one', async () => {
    const state = stacked([pixelLayer('below', 'Below'), pixelLayer('above', 'Above')])
    const { engine } = await mounted({ ...state, activeLayerId: 'above' }, 'move')
    canvasGpu().painted = []

    engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1, 'below')

    // `below` is built first: texture 0.
    expect(canvasGpu().painted).toContain(0)
    expect(canvasGpu().painted).not.toContain(1)
  })

  it('says a stroke is under way in its tab', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)

    expect(engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)).toBe('paintBusy')
  })
})
