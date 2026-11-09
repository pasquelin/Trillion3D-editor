import { describe, expect, it } from 'vitest'
import { NO_MAP, type Affine } from './layerSpace'
import {
  filterPlan,
  MAX_TAPS,
  MEDIAN_LINE,
  SIGMA_LIMIT,
  SOURCE,
  type FilterPlan,
  type PassStep,
} from './filterPlan'
import type { PictureFilter } from './pictureFilter'

/**
 * What each filter's settings turn into on the GPU, read off its plan: the passes, their sizes and
 * their uniforms — the part of a filter a test can hold without a renderer.
 */

const SQUARE = { width: 1024, height: 1024 }

const plan = (filter: PictureFilter, axes: Affine = NO_MAP, size = SQUARE): FilterPlan =>
  filterPlan(filter, { size, axes })

const passes = (made: FilterPlan) => made.steps.map(step => step.pass)

/** The one step of `pass`, which a plan must hold once. */
function only(made: FilterPlan, pass: PassStep['pass']): PassStep {
  const found = made.steps.filter(step => step.pass === pass)
  if (found.length !== 1) throw new Error(`${found.length} ${pass} steps`)
  const [step] = found
  if (!step) throw new Error(`no ${pass} step`)
  return step
}

const last = (made: FilterPlan) => made.steps.at(-1)

/** The comb stages of a plan, as run lengths: what a box or a motion blur averages over. */
const stages = (made: FilterPlan) =>
  made.steps
    .filter(step => step.pass === 'comb')
    .map(step => {
      const [x = 0, y = 0] = step.uniforms.uStep as number[]
      return { count: step.uniforms.uCount as number, spacing: Math.hypot(x, y), x, y }
    })

describe('every plan', () => {
  it('reads the surface, writes textures of its own, and ends on the last one at full size', () => {
    const filters: PictureFilter[] = [
      { filter: 'gaussianBlur', radius: 80 },
      { filter: 'boxBlur', radius: 40 },
      { filter: 'unsharpMask', amount: 100, radius: 30, threshold: 4 },
      { filter: 'mosaic', cell: 16 },
      { filter: 'normalMap', strength: 4, blur: 3, invert: false, wrap: true },
    ]
    for (const filter of filters) {
      const made = plan(filter, NO_MAP, { width: 300, height: 200 })
      const written = new Set<string>([SOURCE])
      for (const step of made.steps) {
        expect(written.has(step.read), `${filter.filter} reads ${step.read}`).toBe(true)
        for (const also of Object.values(step.also ?? {})) expect(written.has(also)).toBe(true)
        written.add(step.into)
      }
      expect(made.result).toBe(last(made)?.into)
      expect(last(made)?.size).toEqual({ width: 300, height: 200 })
    }
  })
})

describe('the Gaussian blur', () => {
  it('blurs across then down at full size while the deviation is small', () => {
    const made = plan({ filter: 'gaussianBlur', radius: 4 })

    expect(passes(made)).toEqual(['gauss', 'gauss'])
    expect(made.steps.map(step => step.uniforms)).toEqual([
      { uAxis: [1, 0], uSigma: 4, uReach: 12 },
      { uAxis: [0, 1], uSigma: 4, uReach: 12 },
    ])
    expect(made.steps.every(step => step.size === SQUARE)).toBe(true)
  })

  // The pitfall of `gaussian.ts`: its taps spread apart past a deviation of 16/3, and a large blur
  // combed into stripes. Here a pass never weighs further than its taps one pixel apart reach.
  it('halves the picture first for a large blur, so no pass reaches past its taps', () => {
    const made = plan({ filter: 'gaussianBlur', radius: 250 })
    const blurs = made.steps.filter(step => step.pass === 'gauss')

    expect(passes(made)).toEqual([
      'half',
      'half',
      'half',
      'half',
      'half',
      'half',
      'gauss',
      'gauss',
      'up',
    ])
    expect(made.steps.slice(0, 6).map(step => step.size.width)).toEqual([512, 256, 128, 64, 32, 16])
    for (const blur of blurs) {
      expect(blur.uniforms.uSigma).toBeLessThanOrEqual(SIGMA_LIMIT)
      expect(blur.uniforms.uReach).toBeLessThanOrEqual(3 * SIGMA_LIMIT)
    }
    expect(last(made)).toMatchObject({ pass: 'up', uniforms: { uFactor: 64 }, size: SQUARE })
  })

  it('keeps the deviation asked for whole, halving and growing back counted in', () => {
    const made = plan({ filter: 'gaussianBlur', radius: 50 })
    const factor = last(made)?.uniforms.uFactor as number
    const low = made.steps.find(step => step.pass === 'gauss')?.uniforms.uSigma as number
    // A box of `factor` pixels, a tent as wide, then the blur at low size: their variances add.
    const whole = Math.sqrt((low * factor) ** 2 + (3 * factor ** 2 - 1) / 12)

    expect(factor).toBe(16)
    expect(whole).toBeCloseTo(50, 6)
  })

  // A layer drawn twice its size spans two surface pixels per picture pixel.
  it('blurs a scaled layer in its own pixels, by as many as the picture’s radius spans', () => {
    const made = plan({ filter: 'gaussianBlur', radius: 2 }, { ...NO_MAP, a: 2, d: 2 })

    expect(made.steps[0]?.uniforms.uSigma).toBe(4)
  })
})

describe('the box and motion blurs', () => {
  it('averages a box of the radius on each side, every pixel once, across then down', () => {
    const made = plan({ filter: 'boxBlur', radius: 5 })

    expect(stages(made)).toEqual([
      { count: 11, spacing: 1, x: 1, y: 0 },
      { count: 11, spacing: 1, x: 0, y: 1 },
    ])
  })

  // A long run in one pass of spaced taps is a comb. In stages, each tap of a later stage lands
  // where the run of the one before ends: one even run, with no gaps.
  it('runs a wide box in stages, none with more taps than a pass takes, and never a comb', () => {
    for (const radius of [16, 50, 100, 333, 500]) {
      const width = 2 * radius + 1
      const across = stages(plan({ filter: 'boxBlur', radius })).filter(stage => stage.y === 0)
      const [first] = across

      expect(first?.spacing).toBeLessThanOrEqual(1)
      for (const [at, stage] of across.entries()) {
        expect(stage.count).toBeLessThanOrEqual(MAX_TAPS)
        const before = across[at - 1]
        if (before) expect(stage.spacing).toBeCloseTo(before.count * before.spacing, 9)
      }
      const end = across.at(-1)
      expect((end?.count ?? 0) * (end?.spacing ?? 0)).toBeCloseTo(width, 9)
    }
  })

  it('runs the streaks along the angle, counter-clockwise from the right, as long as asked', () => {
    const right = stages(plan({ filter: 'motionBlur', angle: 0, distance: 10 }))
    const up = stages(plan({ filter: 'motionBlur', angle: 90, distance: 10 }))
    const long = stages(plan({ filter: 'motionBlur', angle: 30, distance: 1000 }))

    expect(right).toEqual([{ count: 10, spacing: 1, x: 1, y: 0 }])
    expect(up[0]?.x).toBeCloseTo(0, 9)
    expect(up[0]?.y).toBeCloseTo(-1, 9)
    expect(long).toHaveLength(2)
    expect(long.every(stage => stage.count <= MAX_TAPS)).toBe(true)
    const end = long.at(-1)
    expect((end?.count ?? 0) * (end?.spacing ?? 0)).toBeCloseTo(1000, 6)
  })

  // A layer turned a quarter streaks along its own axes, as the picture shows them.
  it('carries the direction onto a turned layer’s own axes', () => {
    const turned = { ...NO_MAP, a: 0, b: -1, c: 1, d: 0 }
    const [stage] = stages(plan({ filter: 'motionBlur', angle: 0, distance: 10 }, turned))

    expect(stage?.x).toBeCloseTo(0, 9)
    expect(stage?.y).toBeCloseTo(-1, 9)
  })
})

describe('the detail filters', () => {
  it('adds the detail back by the amount, past the threshold, for an unsharp mask', () => {
    const made = plan({ filter: 'unsharpMask', amount: 150, radius: 2, threshold: 51 })
    const detail = only(made, 'detail')

    expect(detail.read).toBe(SOURCE)
    expect(detail.uniforms).toEqual({ uKeep: 1, uGain: 1.5, uBase: 0, uThreshold: 0.2 })
    expect(detail.also?.uBlurred).toBe(
      made.steps.find(step => step.pass === 'gauss' && step.uniforms.uAxis?.toString() === '0,1')
        ?.into,
    )
  })

  it('sharpens by one mild unsharp mask, with nothing to set', () => {
    const made = plan({ filter: 'sharpen' })

    expect(only(made, 'detail').uniforms).toEqual({ uKeep: 1, uGain: 0.5, uBase: 0, uThreshold: 0 })
    expect(made.steps[0]?.uniforms.uSigma).toBe(1)
  })

  it('keeps the detail alone over middle grey for a high pass', () => {
    const made = plan({ filter: 'highPass', radius: 10 })

    expect(only(made, 'detail').uniforms).toEqual({ uKeep: 0, uGain: 1, uBase: 0.5, uThreshold: 0 })
  })
})

describe('the noise filters', () => {
  it('moves each colour by up to the amount, drawn from the seed', () => {
    const noise = only(
      plan({
        filter: 'addNoise',
        amount: 25,
        distribution: 'gaussian',
        monochromatic: true,
        seed: 7,
      }),
      'noise',
    )

    expect(noise.uniforms).toEqual({ uAmount: 0.25, uGaussian: 1, uMono: 1, uSeed: 7 })
  })

  it('sorts the whole square while it is small, then a row and a column', () => {
    const small = plan({ filter: 'median', radius: 2 })
    const wide = plan({ filter: 'median', radius: 6 })
    const huge = plan({ filter: 'median', radius: 10 }, { ...NO_MAP, a: 4, d: 4 })

    expect(small.steps.map(step => step.uniforms)).toEqual([{ uRadius: 2, uAxis: [0, 0] }])
    expect(wide.steps.map(step => step.uniforms)).toEqual([
      { uRadius: 6, uAxis: [1, 0] },
      { uRadius: 6, uAxis: [0, 1] },
    ])
    expect(huge.steps[0]?.uniforms.uRadius).toBe(MEDIAN_LINE)
  })
})

describe('the mosaic', () => {
  it('averages each cell into a texel of its own, then spreads it over the cell', () => {
    const made = plan({ filter: 'mosaic', cell: 10 }, NO_MAP, { width: 1024, height: 512 })

    expect(passes(made)).toEqual(['cells', 'cells', 'spread'])
    expect(made.steps.map(step => step.size)).toEqual([
      { width: 103, height: 512 },
      { width: 103, height: 52 },
      { width: 1024, height: 512 },
    ])
    expect(made.steps.map(step => step.uniforms.uCell)).toEqual([10, 10, 10])
  })
})

describe('the stylize filters', () => {
  it('lights an emboss from the angle, its two samples the height apart', () => {
    const emboss = only(plan({ filter: 'emboss', angle: 135, height: 3, amount: 200 }), 'emboss')
    const [x = 0, y = 0] = emboss.uniforms.uOffset as number[]

    // Up and to the left: 135° counter-clockwise from the right, the y axis pointing down.
    expect(x).toBeCloseTo(-3 / Math.SQRT2, 9)
    expect(y).toBeCloseTo(-3 / Math.SQRT2, 9)
    expect(emboss.uniforms.uAmount).toBe(2)
  })
})

describe('the offset', () => {
  it('moves by whole pixels, wrapping round unless asked to repeat the edge or clear it', () => {
    const wrap = only(
      plan({ filter: 'offset', horizontal: 512.4, vertical: -3, edges: 'wrap' }),
      'offset',
    )
    const clear = only(
      plan({ filter: 'offset', horizontal: 1, vertical: 0, edges: 'transparent' }),
      'offset',
    )
    const repeat = only(
      plan({ filter: 'offset', horizontal: 1, vertical: 0, edges: 'repeat' }),
      'offset',
    )

    expect(wrap).toMatchObject({ wrap: true, uniforms: { uShift: [512, -3], uClear: 0 } })
    expect(clear).toMatchObject({ wrap: false, uniforms: { uClear: 1 } })
    expect(repeat).toMatchObject({ wrap: false, uniforms: { uClear: 0 } })
  })
})

describe('the clouds', () => {
  it('tiles: whole cells across each side, octaves down to swirls of two pixels', () => {
    const colours = { foreground: 0xff0000, background: 0x0000ff }
    const square = only(plan({ filter: 'clouds', seed: 3, ...colours }), 'clouds')
    const small = only(
      plan({ filter: 'clouds', seed: 3, ...colours }, NO_MAP, { width: 64, height: 64 }),
      'clouds',
    )

    expect(square.uniforms).toEqual({
      uCells: [4, 4],
      uOctaves: 8,
      uSeed: 3,
      uFrom: [1, 0, 0],
      uTo: [0, 0, 1],
    })
    expect(small.uniforms).toMatchObject({ uCells: [1, 1], uOctaves: 6 })
  })
})

describe('the normal map', () => {
  it('reads the height straight, or softened first, and the coverage off the layer itself', () => {
    const sharp = plan({ filter: 'normalMap', strength: 5, blur: 0, invert: true, wrap: false })
    const soft = plan({ filter: 'normalMap', strength: 5, blur: 2, invert: false, wrap: true })

    expect(sharp.steps).toEqual([
      expect.objectContaining({
        pass: 'normal',
        read: SOURCE,
        also: { uOriginal: SOURCE },
        uniforms: { uStrength: 5, uInvert: 1 },
      }),
    ])
    expect(passes(soft)).toEqual(['gauss', 'gauss', 'normal'])
    // A tiling height map is softened across its seams too.
    expect(soft.steps.every(step => step.wrap)).toBe(true)
  })
})
