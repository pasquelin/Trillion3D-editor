// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  dabBy,
  drag,
  drawsTexture,
  laidLast,
  mounted,
  padlocked,
  press,
  readsAndWrites,
  regionsRead,
  release,
  sampleShown,
  stacked,
  strokeBy,
  texturesFromHere,
  type Placed,
} from './canvasEngineTest-fixtures'

/**
 * The blur and sharpen brushes against the Pixi double: what they read, the pass they draw it
 * through, how they lay it back, what they free, and where they are refused — never what lands
 * on a real GPU.
 */

/** What a pass hung on a dab is, as the doubles build them: a blur's axis, or a sharpen. */
type Pass = {
  clipToViewport?: boolean
  resources: { blurUniforms?: { uniforms: { uStride: number; uSpread: number } } }
  options?: { resources: { sharpenUniforms: { uAmount: { value: number } } } }
}

/** The passes the dabs read through, in order. */
const passesShown = () => (sampleShown()?.filters ?? []) as Pass[]

/** The first of them. */
const passShown = () => passesShown()[0]

/** The blur's deviation, in surface pixels: its taps' stride times their spread, the same twice. */
const blurShown = () => {
  const deviations = passesShown().map(pass => {
    const uniforms = pass.resources.blurUniforms?.uniforms
    return uniforms ? uniforms.uStride * uniforms.uSpread : null
  })
  return deviations.every(deviation => deviation === deviations[0]) ? deviations[0] : deviations
}

/** The weight each disc was inked with: the strength. */
const discWeights = () => canvasGpu().fills.map(fill => (fill as { alpha: number }).alpha)

describe('the blur brush', () => {
  it('reads what lies under each dab as it stands then, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'blur')
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    press(host, 100, 100)
    drag(host, 140, 100)
    release(140, 100)
    const read = regionsRead(0).map(pass => pass.into)

    // A dab at the press and seven along the move, a quarter of the size apart: each reads the
    // surface itself, after the dab before it wrote, and never the whole of it.
    expect(readsAndWrites()).toEqual(Array.from({ length: 8 }, () => ['read', 'write']).flat())
    expect(textures.every(texture => texture.width < 1024 && texture.height < 1024)).toBe(true)
    expect(patches).toHaveLength(1)
    // What it read into, its disc and its pass go with the stroke.
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
    expect(passesShown()).toHaveLength(2)
    expect(canvasGpu().filtersDestroyed).toBe(freed + 2)
  })

  // Photoshop's blur piles up: scrubbing over a spot within one stroke keeps softening it.
  it('blurs a spot again when the stroke comes back over it', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'blur')
    texturesFromHere()

    press(host, 100, 100)
    drag(host, 130, 100)
    drag(host, 100, 100)
    release(100, 100)

    const reads = regionsRead(0)
    const [first] = reads
    const last = reads.at(-1)
    expect(reads.length).toBeGreaterThan(2)
    // The same region, read again once the dabs between have written over it.
    expect(last).toMatchObject({ x: first?.x, y: first?.y })
    expect(readsAndWrites().slice(-3)).toEqual(['write', 'read', 'write'])
  })

  it('lays each dab as the old pixels less its disc, plus what it blurred under the disc', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'blur')
    texturesFromHere()

    dabBy(host, 100, 100)

    const passes = canvasGpu().passes
    const read = regionsRead(0)[0]
    const sample = sampleShown()
    const patch = passes.find(pass => pass.container.children.includes(sample as Placed))
    const [eraser, laid] = laidLast(0)
    if (!read || !sample || !patch || !eraser || !laid) throw new Error('no dab')
    // Read into a texture of its own, cleared first: the dab box (84, 32 across) and the blur's
    // reach around it — three deviations of 1.5, and a pixel.
    expect(read).toMatchObject({ x: 78, y: 78 })
    expect(passes.find(pass => pass.target === read.into)?.clear).toBe(true)
    // Blurred, then cut by the disc on its alpha, into a patch at the box's corner.
    expect(sample.filters).toHaveLength(2)
    expect(sample).toMatchObject({ maskChannel: 'alpha', matrix: { tx: -6, ty: -6 } })
    expect(patch.clear).toBe(true)
    // Then laid: `erase` by the disc — the old pixels times 1 − m — and the patch added.
    expect(eraser).toMatchObject({ blendMode: 'erase', matrix: { tx: 84, ty: 84 } })
    expect(eraser.texture).toBe((sample.mask as Placed).texture)
    expect(laid).toMatchObject({ blendMode: 'add', matrix: { tx: 84, ty: 84 } })
    expect(drawsTexture(laid, patch.target)).toBe(true)
  })

  it('cuts its read to the dab and as far as the blur reads, kept within the surface', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    texturesFromHere()

    dabBy(host, 100, 100)
    const middle = regionsRead(0)[0]
    // By call: a press in the corner would land on the rulers.
    texturesFromHere()
    engine.retouchAlong([{ x: 2, y: 2 }], 'blur', DEFAULT_BRUSH, 0.5)
    const corner = regionsRead(0)[0]

    expect(middle).toMatchObject({ x: 78, y: 78 })
    expect(corner).toMatchObject({ x: 0, y: 0 })
    // Read past the patch it draws into: clipped there, the margin would be lost.
    expect(passesShown().map(pass => pass.clipToViewport)).toEqual([false, false])
  })

  it('blurs as wide as the brush, each dab weighed by the strength', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40 })

    engine.setStrength(1)
    texturesFromHere()
    canvasGpu().fills = []
    strokeBy(host, [100, 100], [140, 100])
    const full = { blur: blurShown(), weights: discWeights() }

    engine.setStrength(0.5)
    texturesFromHere()
    canvasGpu().fills = []
    strokeBy(host, [100, 100], [140, 100])
    const half = { blur: blurShown(), weights: discWeights() }

    // Half the radius over one stroke, two deviations: of 5 over a stroke, of 2.5 over each of
    // its four dabs, whatever the strength.
    expect(full.blur).toBe(2.5)
    expect(half.blur).toBe(2.5)
    expect(new Set(full.weights)).toEqual(new Set([1]))
    expect(new Set(half.weights)).toEqual(new Set([0.5]))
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
    texturesFromHere()

    // On the layer, halved about its centre.
    strokeBy(host, [500, 500], [540, 500])

    // 2.5 document pixels are 5 of a layer shown at half its size.
    expect(blurShown()).toBe(5)
  })

  it('reworks the mask’s greys when the mask is painted, and writes there', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine, host } = await mounted(masked, 'blur')
    engine.setPaintTarget('mask')
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    // The layer's texture is built first, its mask second: the reads are of the mask.
    expect(regionsRead(1).length).toBeGreaterThan(0)
    expect(regionsRead(0)).toEqual([])
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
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
  it('sharpens what each dab reads through its own pass, laid in place, freed with the stroke', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'sharpen')
    engine.setStrength(1)
    texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    strokeBy(host, [100, 100], [140, 100])

    // Four dabs over a point double its detail, as Unsharp Mask at 100 % does.
    const amount = passShown()?.options?.resources.sharpenUniforms.uAmount.value ?? 0
    expect((1 + amount) ** 4).toBeCloseTo(2)
    expect(passShown()).toMatchObject({ clipToViewport: false })
    expect(readsAndWrites().filter(kind => kind === 'read')).toHaveLength(8)
    expect(laidLast(0).map(node => node.blendMode)).toEqual(['erase', 'add'])
    expect(patches).toHaveLength(1)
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
    texturesFromHere()
    canvasGpu().fills = []

    expect(engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)).toBeNull()

    // A 24 px brush's dab blurs by a deviation of 1.5, weighed by the strength given.
    expect(blurShown()).toBe(1.5)
    expect(new Set(discWeights())).toEqual(new Set([1]))
    expect(patches).toHaveLength(1)
  })

  it('frees what it read with once laid', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()

    engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)
    const read = regionsRead(0).map(pass => pass.into)

    expect(read.length).toBeGreaterThan(0)
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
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
