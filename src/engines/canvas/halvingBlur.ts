import type { Size } from '../core/geometry'

/** A picture halved: each pixel the mean of the two by two it stands for, a last odd one alone. */
export const halved = ({ width, height }: Size): Size => ({
  width: Math.ceil(width / 2),
  height: Math.ceil(height / 2),
})

/**
 * Where a Gaussian of deviation `sigma` pixels runs so that its taps stay a pixel apart whatever its
 * width — spread further, they comb a wide blur into stripes; more of them, it costs hundreds: on
 * the picture halved `level` times, the fewest that bring the deviation within `limit` there, `most`
 * at the outside, with `sigma` left to blur at that level, in its pixels, `reach` taps a side.
 *
 * What halving and growing back blur already — the 2×2 boxes, (4^L − 1) / 12, and the bilinear
 * tent of 2^L, 4^L / 6, together (3 · 4^L − 1) / 12 — is taken off, so the whole spreads as asked.
 * The Filter menu's Gaussian (`filterPlan.ts`) and the layer styles' mattes (`layerStyles.ts`)
 * both run here, each with its own limit.
 */
export function halvingBlur(
  sigma: number,
  limit: number,
  most = Infinity,
): { level: number; sigma: number; reach: number } {
  if (sigma <= 0) return { level: 0, sigma: 0, reach: 0 }
  let level = 0
  let factor = 1
  while (level < most && sigma / factor > limit) {
    level += 1
    factor *= 2
  }
  const left =
    level === 0 ? sigma : Math.sqrt(Math.max(sigma ** 2 - (3 * factor ** 2 - 1) / 12, 0)) / factor
  // Three deviations a side hold all but a hundredth of the curve.
  return { level, sigma: left, reach: Math.ceil(3 * left) }
}
