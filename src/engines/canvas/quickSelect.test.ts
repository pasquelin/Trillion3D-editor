import { describe, expect, it } from 'vitest'
import { quickDab, quickPicture, type QuickMode, type QuickStroke } from './quickSelect'
import type { WandPicture } from './wand'

/** A 40 × 20 picture: a sky on the left half going from one blue to a lighter one, red on the right. */
function skyAndWall(): WandPicture {
  const width = 40
  const height = 20
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4
      // One level a column across the sky: a gradient, not an edge.
      const colour = x < 20 ? [40 + x, 80 + x, 200, 255] : [200, 30, 30, 255]
      pixels.set(colour, at)
    }
  }
  return { width, height, pixels }
}

/** Grey grain: each pixel 40 levels up or down from its neighbours, a texture with no edge. */
function grain(): WandPicture {
  const width = 30
  const height = 30
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let at = 0; at < width * height; at += 1) {
    const x = at % width
    const y = Math.floor(at / width)
    const level = x >= 20 ? 250 : (x + y) % 2 === 0 ? 100 : 140
    pixels.set([level, level, level, 255], at * 4)
  }
  return { width, height, pixels }
}

function stroke(picture: WandPicture, mode: QuickMode, mask?: Uint8Array): QuickStroke {
  const read = quickPicture(picture)
  return {
    picture: read,
    mask: mask ?? new Uint8Array(read.width * read.height),
    mode,
    stack: [],
  }
}

/** How many cells of a column band, `[from, to)`, are taken. */
function takenIn(stroke: QuickStroke, from: number, to: number): number {
  const { width, height } = stroke.picture
  let count = 0
  for (let y = 0; y < height; y += 1)
    for (let x = from; x < to; x += 1) if (stroke.mask[y * width + x] >= 128) count += 1
  return count
}

describe('the quick selection brush', () => {
  it('grows from the dab across a soft gradient and stops at the edge', () => {
    const brush = stroke(skyAndWall(), 'add')

    expect(quickDab(brush, { x: 5, y: 10 }, 2)).toBe(true)

    expect(takenIn(brush, 0, 20)).toBe(400)
    expect(takenIn(brush, 20, 40)).toBe(0)
  })

  it('takes both sides when the dab itself covers both', () => {
    const brush = stroke(skyAndWall(), 'add')

    quickDab(brush, { x: 20, y: 10 }, 3)

    expect(takenIn(brush, 0, 20)).toBe(400)
    expect(takenIn(brush, 20, 40)).toBe(400)
  })

  it('takes away what it reaches while subtracting, and leaves the rest', () => {
    const brush = stroke(skyAndWall(), 'subtract', new Uint8Array(800).fill(255))

    quickDab(brush, { x: 30, y: 10 }, 2)

    expect(takenIn(brush, 0, 20)).toBe(400)
    expect(takenIn(brush, 20, 40)).toBe(0)
  })

  it('reads through a texture’s grain, which a strict colour match would stop at', () => {
    const brush = stroke(grain(), 'add')

    quickDab(brush, { x: 5, y: 5 }, 2)

    expect(takenIn(brush, 0, 19)).toBe(30 * 19)
    expect(takenIn(brush, 21, 30)).toBe(0)
  })

  it('changes nothing where everything under it is already taken', () => {
    const brush = stroke(skyAndWall(), 'add')
    quickDab(brush, { x: 5, y: 10 }, 2)

    expect(quickDab(brush, { x: 8, y: 10 }, 2)).toBe(false)
  })
})
