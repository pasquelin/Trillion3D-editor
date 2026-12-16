import { describe, expect, it } from 'vitest'
import { DEFAULT_RELIEF_NOISE, generateRelief, type ReliefNoise } from './reliefNoise'

const GRID = { width: 129, height: 97 }
const SIZE = { x: 512, z: 384 }

function relief(patch: Partial<ReliefNoise> = {}, grid = GRID, size = SIZE): Float32Array {
  return generateRelief(grid, size, { ...DEFAULT_RELIEF_NOISE, ...patch })
}

function meanDifference(a: Float32Array, b: Float32Array): number {
  let sum = 0
  for (let at = 0; at < a.length; at++) sum += Math.abs(a[at] - b[at])
  return sum / a.length
}

function bounds(values: Float32Array): [number, number] {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return [min, max]
}

/** Every sample on the outer ring of the grid. */
function border(values: Float32Array, width: number, height: number): number[] {
  const out: number[] = []
  for (let x = 0; x < width; x++) out.push(values[x], values[(height - 1) * width + x])
  for (let z = 1; z < height - 1; z++) out.push(values[z * width], values[z * width + width - 1])
  return out
}

describe('a procedural relief', () => {
  it('spans exactly [0, 1] whatever the kind and options', () => {
    const variants: Partial<ReliefNoise>[] = [
      {},
      { kind: 'ridged' },
      { kind: 'billow', octaves: 8, lacunarity: 2.5 },
      { warp: 1, persistence: 0.7 },
      { falloff: 0.6, terraces: 4 },
    ]
    for (const patch of variants) {
      const values = relief(patch)
      expect(values.length).toBe(GRID.width * GRID.height)
      expect(bounds(values)).toEqual([0, 1])
    }
  })

  it('is all 0 when the field is constant', () => {
    expect(generateRelief({ width: 1, height: 1 }, SIZE, DEFAULT_RELIEF_NOISE)).toEqual(
      Float32Array.of(0),
    )
  })

  it('gives the same relief for the same seed, another for another seed', () => {
    expect(relief({ kind: 'ridged', warp: 0.5 })).toEqual(relief({ kind: 'ridged', warp: 0.5 }))
    expect(meanDifference(relief({ seed: 1 }), relief({ seed: 2 }))).toBeGreaterThan(0.1)
  })

  it('keeps its hills where they are when the grid is finer', () => {
    for (const kind of ['fbm', 'ridged'] satisfies ReliefNoise['kind'][]) {
      const coarse = relief({ kind, warp: 0.5 })
      const fine = relief({ kind, warp: 0.5 }, { width: 257, height: 193 })
      // Coarse sample (x, z) stands where fine sample (2x, 2z) does; only the extremes the
      // finer grid catches between coarse samples move the normalisation.
      let worst = 0
      let sum = 0
      for (let z = 0; z < GRID.height; z++) {
        for (let x = 0; x < GRID.width; x++) {
          const gap = Math.abs(coarse[z * GRID.width + x] - fine[2 * z * 257 + 2 * x])
          worst = Math.max(worst, gap)
          sum += gap
        }
      }
      expect(worst).toBeLessThan(0.06)
      expect(sum / coarse.length).toBeLessThan(0.02)
    }
  })

  it('sinks the border under a falloff, to 0 at full strength', () => {
    const mean = (values: number[]) => values.reduce((sum, one) => sum + one, 0) / values.length
    const none = border(relief(), GRID.width, GRID.height)
    const half = border(relief({ falloff: 0.5 }), GRID.width, GRID.height)
    const island = border(relief({ falloff: 1 }), GRID.width, GRID.height)

    expect(mean(half)).toBeLessThan(mean(none) * 0.75)
    expect(Math.max(...island)).toBe(0)
  })

  it('steps into terraces', () => {
    const steps = 5
    const values = relief({ terraces: steps })
    const levels = new Set<number>()
    let flat = 0
    for (const value of values) {
      const level = Math.round(value * steps)
      if (Math.abs(value * steps - level) > 1e-5) continue
      flat++
      levels.add(level)
    }
    // Most samples sit on a step; the rest climb the short risers between them.
    expect(flat / values.length).toBeGreaterThan(0.6)
    expect(levels.size).toBe(steps + 1)
  })

  it('erodes deterministically, within [0, 1]', () => {
    const eroded = relief({ erosion: 2 })

    expect(meanDifference(eroded, relief())).toBeGreaterThan(0.01)
    expect(bounds(eroded)).toEqual([0, 1])
    expect(eroded).toEqual(relief({ erosion: 2 }))
  })

  it('refuses a grid that is not whole and positive', () => {
    expect(() => generateRelief({ width: 0, height: 4 }, SIZE, DEFAULT_RELIEF_NOISE)).toThrow()
    expect(() => generateRelief({ width: 4.5, height: 4 }, SIZE, DEFAULT_RELIEF_NOISE)).toThrow()
  })

  it('generates a 513² grid with 6 octaves quickly', () => {
    const grid = { width: 513, height: 513 }
    const noise = { ...DEFAULT_RELIEF_NOISE, octaves: 6 }
    generateRelief({ width: 65, height: 65 }, SIZE, noise) // let the JIT warm up
    // The best of three: another program on the machine slows one run, not all three. A calm
    // machine stops at the first.
    let best = Infinity
    for (let run = 0; run < 3 && best >= 600; run++) {
      const started = performance.now()
      generateRelief(grid, SIZE, noise)
      best = Math.min(best, performance.now() - started)
    }
    // About 70 ms on a laptop; the bound only catches an accidental slowdown.
    expect(best).toBeLessThan(600)
  })
})
