import { describe, expect, it } from 'vitest'
import { lowPass } from './lowPass'

/** The filter written the slow way: a direct 2-D DFT, the filter, and the inverse. */
function slowLowPass(values: number[], width: number, height: number, detailScale: number) {
  const re: number[] = []
  const im: number[] = []
  for (let v = 0; v < height; v++)
    for (let u = 0; u < width; u++) {
      let sr = 0
      let si = 0
      for (let z = 0; z < height; z++)
        for (let x = 0; x < width; x++) {
          const angle = -2 * Math.PI * ((u * x) / width + (v * z) / height)
          sr += (values[z * width + x] ?? 0) * Math.cos(angle)
          si += (values[z * width + x] ?? 0) * Math.sin(angle)
        }
      const du = u < width >> 1 ? u : u - width
      const dv = v < height >> 1 ? v : v - height
      const ratio = 1 - detailScale
      const reach = Math.min((height * ratio) ** 2, (width * ratio) ** 2)
      const filter = 1 / (1 + (du * du + dv * dv) / reach)
      re.push(sr * filter)
      im.push(si * filter)
    }
  const out: number[] = []
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let v = 0; v < height; v++)
        for (let u = 0; u < width; u++) {
          const angle = 2 * Math.PI * ((u * x) / width + (v * z) / height)
          const at = v * width + u
          sum += (re[at] ?? 0) * Math.cos(angle) - (im[at] ?? 0) * Math.sin(angle)
        }
      out.push(sum / (width * height))
    }
  return out
}

const noisy = (width: number, height: number) =>
  Array.from({ length: width * height }, (_, at) => Math.sin(at * 1.7) + (at % 3) * 0.25)

describe('the detail smooth filter', () => {
  it('matches the direct transform on sizes that are no power of two, and on those that are', () => {
    for (const [width, height] of [
      [7, 5],
      [8, 4],
      [13, 11],
    ] satisfies [number, number][]) {
      const values = noisy(width, height)
      const fast = lowPass(values, width, height, 0.3)
      const slow = slowLowPass(values, width, height, 0.3)
      for (let at = 0; at < values.length; at++) expect(fast[at]).toBeCloseTo(slow[at] ?? 0, 9)
    }
  })

  it('leaves a flat window flat, and keeps its mean', () => {
    const flat = lowPass(new Array<number>(35).fill(2), 7, 5, 0.9)
    for (const value of flat) expect(value).toBeCloseTo(2, 9)
    const values = noisy(9, 9)
    const mean = (list: ArrayLike<number>) =>
      Array.from(list).reduce((sum, value) => sum + value, 0) / list.length
    expect(mean(lowPass(values, 9, 9, 0.6))).toBeCloseTo(mean(values), 9)
  })

  it('takes out more detail as the scale rises', () => {
    const values = noisy(16, 16)
    const spread = (list: ArrayLike<number>) => {
      const all = Array.from(list)
      return Math.max(...all) - Math.min(...all)
    }
    expect(spread(lowPass(values, 16, 16, 0.9))).toBeLessThan(spread(lowPass(values, 16, 16, 0.1)))
  })
})
