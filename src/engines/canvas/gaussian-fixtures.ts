import type { Filter } from 'pixi.js'
import { tuneGaussian } from './gaussian'

/** What `tuneGaussian` writes on a pass: its blur's taps. */
type GaussianUniforms = { uCentre: number; uTaps: Float32Array; uPairs: number }

/** A pass as `tuneGaussian` writes it: its blur's uniforms, a value a name, and its resolution. */
export const gaussianPass = () => {
  const uniforms: Record<string, unknown> = {}
  const filter = { resolution: 'inherit', resources: { blurUniforms: { uniforms } } }
  // `as`: only the uniforms and the resolution are written; the rest of a Pixi filter is the GPU's.
  return { uniforms, filter, pass: filter as unknown as Filter }
}

/** The taps a blur of a deviation of `sigma` pixels reads, as `tuneGaussian` hands its passes. */
export function tapsOf(sigma: number): GaussianUniforms {
  const tuned = gaussianPass()
  tuneGaussian([tuned.pass], sigma)
  // `as`: `tuneGaussian` writes these three uniforms, of these types.
  return tuned.uniforms as GaussianUniforms
}
