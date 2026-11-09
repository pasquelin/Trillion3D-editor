import { describe, expect, it } from 'vitest'
import { tuneGaussian } from './gaussian'
import { gaussianPass as pass, tapsOf } from './gaussian-fixtures'

/** The Gaussian's own weight of a texel `texels` away, at a deviation of `sigma`. */
const weightAt = (texels: number, sigma: number) => Math.exp(-0.5 * (texels / sigma) ** 2)

describe('a Gaussian blur’s taps', () => {
  // Six texels each side, in three taps between pairs of them: none skipped, as a stride did.
  it('read every texel within three deviations, two to a tap, weighed as the Gaussian weighs them', () => {
    const { uCentre: centre, uTaps: taps } = tapsOf(2)
    const total = 1 + 2 * [1, 2, 3, 4, 5, 6].reduce((sum, at) => sum + weightAt(at, 2), 0)

    expect(centre).toBeCloseTo(1 / total, 6)
    for (let pair = 0; pair < 3; pair += 1) {
      const near = 2 * pair + 1
      const [nearWeight, farWeight] = [weightAt(near, 2), weightAt(near + 1, 2)]
      // Between its two texels, where the sampler's linear filtering weighs them as their pair.
      expect(taps[2 * pair]).toBeCloseTo(
        (near * nearWeight + (near + 1) * farWeight) / (nearWeight + farWeight),
        5,
      )
      expect(taps[2 * pair + 1]).toBeCloseTo((nearWeight + farWeight) / total, 6)
    }
    // Past the pairs read, nothing.
    expect([...taps.slice(6)].every(value => value === 0)).toBe(true)
  })

  it('weigh the whole to one', () => {
    const { uCentre: centre, uTaps: taps } = tapsOf(5)
    const pairs = Array.from({ length: 8 }, (_, pair) => taps[2 * pair + 1] ?? 0)

    expect(centre + 2 * pairs.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 6)
  })

  it('read nothing, rather than nonsense, where a pair is too far out to weigh anything', () => {
    const { uCentre: centre, uTaps: taps } = tapsOf(0.01)

    expect(centre).toBe(1)
    expect([taps[0], taps[1]]).toEqual([1, 0])
  })
})

describe('a Gaussian blur’s passes', () => {
  it('take the taps of their deviation, worked out once for both', () => {
    const across = pass()
    const down = pass()

    const reach = tuneGaussian([across.pass, down.pass], 2)

    const { uCentre: centre, uTaps: taps } = tapsOf(2)
    expect(across.uniforms).toEqual({ uCentre: centre, uTaps: taps, uPairs: 3 })
    expect(down.uniforms).toEqual(across.uniforms)
    expect(across.filter.resolution).toBe(1)
    expect(reach).toBe(7)
  })

  // The widest deviation the passes run at full resolution: a 256 px soft brush, a 512 px blur.
  it('read every texel of a deviation of 32 at full resolution', () => {
    const across = pass()

    const reach = tuneGaussian([across.pass, pass().pass], 32)

    expect(across.uniforms).toMatchObject({ uCentre: tapsOf(32).uCentre, uPairs: 48 })
    expect(across.filter.resolution).toBe(1)
    expect(reach).toBe(97)
  })

  // A 512 px soft brush: a deviation of 64, at half the resolution, where it is 32 texels again.
  it('run a wider blur at a coarser resolution, its taps no more than at 32', () => {
    const across = pass()

    const reach = tuneGaussian([across.pass, pass().pass], 64)

    expect(across.uniforms).toMatchObject({ uCentre: tapsOf(32).uCentre, uPairs: 48 })
    expect(across.filter.resolution).toBe(0.5)
    // Three deviations, and a coarse texel's footprint for the sampler.
    expect(reach).toBe(194)
  })

  it('weigh each pixel alone when there is nothing to blur', () => {
    const across = pass()

    expect(tuneGaussian([across.pass, pass().pass], 0)).toBe(1)
    expect(across.uniforms).toMatchObject({ uCentre: 1, uPairs: 0 })
  })
})
