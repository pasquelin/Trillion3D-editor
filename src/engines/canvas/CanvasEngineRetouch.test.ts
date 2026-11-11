// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  dabBy,
  drag,
  type FilterPass,
  mounted,
  padlocked,
  photographsOf,
  press,
  readsAndWrites,
  regionsRead,
  release,
  reworkShown,
  stacked,
  strokeBy,
  texturesFromHere,
  writesOf,
  boundAt,
  WHITE_SOURCE,
} from './canvasEngineTest-fixtures'
// After the fixtures, which double Pixi before the passes pull it in.
import { tapsOf as tunedTaps } from './gaussian-fixtures'
import { PixelPatches } from './PixelPatches'
import { REPLACING } from './strokeBlends'

/**
 * The blur and sharpen brushes against the Pixi double: what they read, the passes they draw it
 * through, how they lay it back, what they free, and where they are refused — never what lands
 * on a real GPU.
 */

/** What a pass hung on a dab is, as the doubles build them: a blur's axis, or a sharpen. */
type Pass = FilterPass<{
  blurUniforms: { uCentre: number; uTaps: Float32Array; uPairs: number }
  sharpenUniforms: { uAmount: number }
  weighUniforms: { uTipFrame: number[]; uOldFrame: number[]; uWeight: number; uStraight: number }
}>

/** The passes the dabs read through, in order. */
// `as`: the double's filters are the plain objects `Filter.from` built, holding what was written.
const passesShown = () => (reworkShown()?.filters ?? []) as Pass[]

/** How far the sharpen pushes a pixel from its neighbourhood, per dab. */
const amountShown = () => passesShown()[0]?.resources.sharpenUniforms?.uniforms.uAmount ?? 0

/** What a blur of a deviation of `sigma` texels at full resolution reads: its taps, both passes. */
const tapsOf = (sigma: number) => {
  const { uCentre, uTaps, uPairs } = tunedTaps(sigma)
  return { uCentre, uTaps: [...uTaps], uPairs }
}

/** The taps the dabs' passes read, the same in both — what says how wide they blur. */
const blurShown = () => {
  const shown = passesShown().map(pass => {
    const uniforms = pass.resources.blurUniforms?.uniforms
    return (
      uniforms && { uCentre: uniforms.uCentre, uTaps: [...uniforms.uTaps], uPairs: uniforms.uPairs }
    )
  })
  const [first] = shown
  return shown.every(one => JSON.stringify(one) === JSON.stringify(first)) ? first : shown
}

/**
 * The weight each write of the surface laid its dab at, from here on — the strength, as it stood
 * then: what the last pass held as it drew.
 */
function weightsLaid(): number[] {
  const weights: number[] = []
  canvasGpu().drawing = target => {
    const weight = passesShown().at(-1)?.resources.weighUniforms?.uniforms.uWeight
    if (target === 0 && weight !== undefined) weights.push(weight)
  }
  return weights
}

describe('the blur brush', () => {
  it('reads what lies under each dab as it stands then, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'blur')
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    press(host, 100, 100)
    drag(host, 140, 100)
    release(140, 100)
    const read = regionsRead(0).map(pass => pass.into)

    // A dab at the press and six along the move, a quarter of the size apart: each reads the
    // surface itself, after the dab before it wrote, and never the whole of it.
    expect(readsAndWrites()).toEqual(Array.from({ length: 7 }, () => ['read', 'write']).flat())
    expect(textures.every(texture => texture.width < 1024 && texture.height < 1024)).toBe(true)
    expect(patches).toHaveLength(1)
    // Every dab reads into the same texture, kept for the next stroke; its passes go with it.
    expect(new Set(read).size).toBe(1)
    expect(textures.filter(texture => read.includes(texture.id)).some(t => t.destroyed)).toBe(false)
    expect(passesShown()).toHaveLength(2)
    expect(canvasGpu().filtersDestroyed).toBe(freed + 2)
  })

  // A slow drag is many short moves: a dab per move reworked a point fifty times over.
  it('reworks a slow drag a dab every step, as many as a fast one', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'blur')

    texturesFromHere()
    press(host, 100, 100)
    for (let x = 101; x <= 140; x += 1) drag(host, x, 100)
    release(140, 100)
    const slow = regionsRead(0).map(read => read.x)
    texturesFromHere()
    strokeBy(host, [100, 200], [140, 200])

    expect(slow).toEqual(regionsRead(0).map(read => read.x))
    expect(slow).toHaveLength(7)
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

  it('lays each dab in place, mixed with what it read by its tip times the strength', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()

    engine.retouchAlong([{ x: 100, y: 100 }], 'blur', DEFAULT_BRUSH, 0.5)

    const read = regionsRead(0)[0]
    const sample = reworkShown()
    const last = passesShown().at(-1)
    const reading = textures.find(texture => texture.id === read?.into)
    if (!read || !sample || !last || !reading) throw new Error('no dab')
    // Read into a texture of its own, in place of what it held — nothing cleared: the dab box (84,
    // 32 across) and the blur's reach around it, three deviations of 1.5 and a pixel, all inside.
    expect(read).toMatchObject({ x: 78, y: 78 })
    const readPass = canvasGpu().passes.find(pass => pass.target === read.into)
    expect(readPass?.clear).toBe(false)
    expect(readPass?.drawn.map(node => node.blendMode)).toEqual([REPLACING])
    // Laid where it was read, through both passes, alone: nothing erased first.
    expect(writesOf().at(-1)?.children).toEqual([sample])
    expect(sample).toMatchObject({ matrix: { tx: 78, ty: 78 } })
    // The last pass weighs by the tip at the dab's own box, and mixes with what was read, at its
    // corner, in place of what is there.
    const [tip] = canvasGpu().passes
    expect(last.blendMode).toBe(REPLACING)
    expect(boundAt(last).uTip).toBe(textures.find(texture => texture.id === tip?.target)?.source)
    expect(boundAt(last).uOld).toBe(reading.source)
    // Let go of once drawn, Pixi's white bound instead: a tip or a read destroyed while a pass
    // still holds it is one Pixi warns of.
    expect([last.resources.uTip, last.resources.uOld]).toEqual([WHITE_SOURCE, WHITE_SOURCE])
    expect(last.resources.weighUniforms?.uniforms).toMatchObject({
      uTipFrame: [84, 84, 1 / 32, 1 / 32],
      uOldFrame: [78, 78, 1 / reading.width, 1 / reading.height],
      uWeight: 0.5,
      uStraight: 0,
    })
  })

  // Let go of in a `finally` (`drawBound`): a throw on the way left them bound, and Pixi warned
  // once they were freed.
  it('lets go of its tip and its read when a dab’s draw throws', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    canvasGpu().drawing = target => {
      if (target === 0) throw new Error('The context was lost')
    }

    expect(() => engine.retouchAlong([{ x: 100, y: 100 }], 'blur', DEFAULT_BRUSH, 0.5)).toThrow(
      'The context was lost',
    )

    canvasGpu().drawing = null
    const last = passesShown().at(-1)
    expect(last && boundAt(last).uTip).not.toBe(WHITE_SOURCE)
    expect([last?.resources.uTip, last?.resources.uOld]).toEqual([WHITE_SOURCE, WHITE_SOURCE])
  })

  // The disc was drawn and softened again for every dab, and the alpha read back twice.
  it('draws its tip once a stroke, then two passes a dab: its read and its write', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'blur')
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const photographs = photographsOf()
    const passes = canvasGpu().passes.filter(pass => !photographs.has(pass.target))
    const [tip, ...dabs] = passes
    expect(tip?.clear).toBe(true)
    expect(dabs).toHaveLength(2 * 7)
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
    // Read past what it lays: clipped there, the margin would be lost.
    expect(passesShown().map(pass => pass.clipToViewport)).toEqual([false, false])
  })

  it('blurs as wide as the brush, each dab weighed by the strength as it stands', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'blur')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40 })

    engine.setStrength(1)
    texturesFromHere()
    const fullWeights = weightsLaid()
    strokeBy(host, [100, 100], [140, 100])
    const full = { blur: blurShown(), weights: fullWeights }

    engine.setStrength(0.5)
    texturesFromHere()
    const changedWeights = weightsLaid()
    press(host, 100, 100)
    engine.setStrength(0.25)
    drag(host, 140, 100)
    release(140, 100)
    const changed = { blur: blurShown(), weights: changedWeights }

    // Half the radius over one stroke, two deviations: of 5 over a stroke, of 2.5 over each of
    // its four dabs, whatever the strength.
    expect(full.blur).toEqual(tapsOf(2.5))
    expect(changed.blur).toEqual(tapsOf(2.5))
    expect(new Set(full.weights)).toEqual(new Set([1]))
    // A change mid-stroke holds from the next dab on.
    expect(changed.weights).toEqual([0.5, 0.25, 0.25, 0.25, 0.25])
  })

  // Run coarser, the passes write the box Pixi rounds to that grain: a read left as it was had
  // the last pass write past what the undo photographed, a band of garbage round each dab.
  it('rounds its read out to the grain its passes run at', async () => {
    const quartered = stacked([
      {
        ...pixelLayer('layer-1', 'Background'),
        transform: { ...IDENTITY, scaleX: 0.25, scaleY: 0.25 },
      },
    ])
    // Large enough that the read stays clear of the surface's edges, which it is cut to.
    const { engine } = await mounted({ ...quartered, width: 2048, height: 2048 }, 'move')
    const textures = texturesFromHere()
    const touched = vi.spyOn(PixelPatches.prototype, 'touch')
    onTestFinished(() => touched.mockRestore())

    // A deviation of 12.5 document pixels is 50 of a layer shown at a quarter: twice coarser.
    engine.retouchAlong([{ x: 1024.55, y: 1024.55 }], 'blur', { ...DEFAULT_BRUSH, size: 200 }, 1)

    expect(passesShown().map(pass => pass.resolution)).toEqual([0.5, 0.5])
    const [read] = regionsRead(0)
    const into = textures.find(texture => texture.id === read?.into)
    const [region] = touched.mock.calls.map(([rect]) => rect)
    expect(region).toMatchObject({ x: read?.x, y: read?.y })
    for (const side of [region?.x, region?.y, region?.width, region?.height, into?.width]) {
      expect((side ?? 1) % 2).toBe(0)
    }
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
    expect(blurShown()).toEqual(tapsOf(5))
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
  it('sharpens what lies under each dab through its own pass, in place, freed with the stroke', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'sharpen')
    engine.setStrength(1)
    texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    strokeBy(host, [100, 100], [136, 100])

    expect(passesShown()).toMatchObject([{ clipToViewport: false, blendMode: REPLACING }])
    // Nothing read into a texture of its own: its pass shows the surface, framed on each dab — Pixi
    // draws a filtered sprite into a texture of its own before it binds the surface it lays on.
    expect(readsAndWrites()).toEqual(Array.from({ length: 7 }, () => 'write'))
    const sample = reworkShown()
    // `as`: the double's sprites keep what they draw, a view holding its source.
    expect((sample?.texture as { source?: { id?: number } }).source?.id).toBe(0)
    expect(
      writesOf().every(pass => pass.children.length === 1 && pass.children[0] === sample),
    ).toBe(true)
    expect(patches).toHaveLength(1)
    expect(canvasGpu().filtersDestroyed).toBe(freed + 1)
  })

  // Pixi compiles a program as GLSL ES 1.00 unless its fragment names 3.00, and the kernel's
  // constant array is 3.00 only: compiled as 1.00 on a real GPU, the pass failed and laid black.
  it('is written in GLSL ES 3.00, and says so on its first line', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'sharpen')
    texturesFromHere()

    strokeBy(host, [100, 100], [110, 100])

    expect(passesShown()[0]?.options?.gl?.fragment).toMatch(/^#version 300 es\n/)
  })

  // As Unsharp Mask at 100 %: whatever the brush, the dabs laid over a point by one stroke
  // double its detail between them — four of a large brush, two of a brush two pixels across.
  it.each([
    [24, 36],
    [2, 6],
  ])('doubles the detail over one stroke of a %i px brush', async (size, length) => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'sharpen')
    engine.setBrush({ ...DEFAULT_BRUSH, size })
    texturesFromHere()

    strokeBy(host, [100, 100], [100 + length, 100])

    // The dabs' spacing, read off where each framed the surface; each covers the brush's size.
    const [first, second] = writesOf().map(pass => pass.drawn[0]?.frame?.x ?? 0)
    const overlap = size / ((second ?? 0) - (first ?? 0))
    expect((1 + amountShown()) ** overlap).toBeCloseTo(2)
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
    const weights = weightsLaid()

    expect(engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)).toBeNull()

    // A 24 px brush's dab blurs by a deviation of 1.5, weighed by the strength given.
    expect(blurShown()).toEqual(tapsOf(1.5))
    expect(new Set(weights)).toEqual(new Set([1]))
    expect(patches).toHaveLength(1)
  })

  it('lets its passes go once laid, and keeps what it read into for the next stroke', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()
    const freed = canvasGpu().filtersDestroyed

    engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)
    const read = regionsRead(0).map(pass => pass.into)
    texturesFromHere()
    engine.retouchAlong(LINE, 'blur', DEFAULT_BRUSH, 1)

    expect(read.length).toBeGreaterThan(0)
    expect(canvasGpu().filtersDestroyed).toBe(freed + 4)
    expect(textures.filter(texture => read.includes(texture.id)).some(t => t.destroyed)).toBe(false)
    // The second stroke reads into the first's: nothing is built to read into.
    expect(new Set(regionsRead(0).map(pass => pass.into))).toEqual(new Set(read))
  })

  it('leaves the hand’s tool armed, and its strength', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'move')
    engine.setStrength(0.3)

    engine.retouchAlong(LINE, 'sharpen', DEFAULT_BRUSH, 1)
    engine.setTool('sharpen')
    texturesFromHere()
    const weights = weightsLaid()
    dabBy(host, 300, 300)

    expect(patches).toHaveLength(2)
    expect(weights).toEqual([0.3])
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
