import { describe, expect, it } from 'vitest'
import type { Filter } from 'pixi.js'
import { tuneGaussian } from './gaussian'

/** A pass as `tuneGaussian` writes it: its blur's uniforms, a value per name. */
const pass = () => {
  const uniforms: Record<string, number> = {}
  // Only the uniforms are written: the rest of a Pixi filter is the GPU's.
  return { uniforms, filter: { resources: { blurUniforms: { uniforms } } } as unknown as Filter }
}

describe('a Gaussian blur’s passes', () => {
  it('space their taps a pixel apart while three deviations fit in them', () => {
    const across = pass()
    const down = pass()

    const reach = tuneGaussian([across.filter, down.filter], 2)

    expect(across.uniforms).toEqual({ uStride: 1, uSpread: 2 })
    expect(down.uniforms).toEqual(across.uniforms)
    expect(reach).toBe(7)
  })

  it('spread their taps over three deviations of a wide blur, at the same deviation', () => {
    const across = pass()

    const reach = tuneGaussian([across.filter], 32)

    expect(across.uniforms.uStride).toBe(6)
    expect((across.uniforms.uStride ?? 0) * (across.uniforms.uSpread ?? 0)).toBeCloseTo(32)
    expect(reach).toBe(97)
  })

  it('weigh each pixel alone when there is nothing to blur', () => {
    const across = pass()

    expect(tuneGaussian([across.filter], 0)).toBe(1)
    expect(across.uniforms).toEqual({ uStride: 1, uSpread: 0.01 })
  })
})
