import { describe, expect, it } from 'vitest'
import { selectionOutlines } from './canvasSelection'
import { cellsOver, selectionOfCells } from './selectionOps'
import { antiAliased, likeTaken, wandMask, type WandPicture } from './wand'

/** RGBA, straight as a person reads it; `picture` premultiplies it as the GPU hands it back. */
type Colour = [number, number, number, number]

const RED: Colour = [255, 0, 0, 255]
const BLUE: Colour = [0, 0, 255, 255]
const CLEAR: Colour = [0, 0, 0, 0]

/** A picture from rows of colours, premultiplied as `extract.pixels` returns one. */
function picture(rows: readonly (readonly Colour[])[]): WandPicture {
  const height = rows.length
  const width = rows[0]?.length ?? 0
  const pixels = new Uint8ClampedArray(width * height * 4)
  rows.flat().forEach(([r, g, b, a], at) => {
    pixels.set([(r * a) / 255, (g * a) / 255, (b * a) / 255, a], at * 4)
  })
  return { width, height, pixels }
}

/** The mask as rows of 1 and 0, to compare against a drawing of it. */
function drawn(mask: Uint8Array, width: number): string[] {
  const rows: string[] = []
  for (let at = 0; at < mask.length; at += width) {
    rows.push([...mask.subarray(at, at + width)].map(cell => (cell ? '1' : '0')).join(''))
  }
  return rows
}

/** Two red islands on blue, apart: the left column and the right one. */
const ISLANDS = picture([
  [RED, BLUE, RED],
  [RED, BLUE, RED],
  [BLUE, BLUE, BLUE],
])

describe('the magic wand', () => {
  it('takes only what touches the click when contiguous', () => {
    const mask = wandMask(ISLANDS, { x: 0, y: 0 }, 0, true)

    expect(drawn(mask, 3)).toEqual(['100', '100', '000'])
  })

  it('takes every like pixel of the layer when not', () => {
    const mask = wandMask(ISLANDS, { x: 0, y: 0 }, 0, false)

    expect(drawn(mask, 3)).toEqual(['101', '101', '000'])
  })

  // Diagonal neighbours stay apart: a wand that leaked through corners floods a checkerboard.
  it('spreads to the four sides, never across a corner', () => {
    const corners = picture([
      [RED, BLUE],
      [BLUE, RED],
    ])

    expect(drawn(wandMask(corners, { x: 0, y: 0 }, 0, true), 2)).toEqual(['10', '00'])
  })

  it('takes the colours within the tolerance on every channel, and no further', () => {
    const shades = picture([[RED, [235, 0, 0, 255], [215, 0, 0, 255], [255, 30, 0, 255]]])

    expect(drawn(wandMask(shades, { x: 0, y: 0 }, 20, false), 4)).toEqual(['1100'])
    expect(drawn(wandMask(shades, { x: 0, y: 0 }, 40, false), 4)).toEqual(['1111'])
  })

  it('weighs alpha as a channel of its own', () => {
    const fading = picture([[RED, [255, 0, 0, 230], [255, 0, 0, 100]]])

    expect(drawn(wandMask(fading, { x: 0, y: 0 }, 30, false), 3)).toEqual(['110'])
  })

  // Premultiplied, a half-transparent red and a half-transparent black differ by 128 on red
  // alone; a faint red and a faint black by almost nothing, which a premultiplied test would take.
  it('compares colours straight, the GPU’s premultiplied bytes undone', () => {
    const faint = picture([
      [
        [255, 0, 0, 20],
        [0, 0, 0, 20],
        [250, 0, 0, 20],
      ],
    ])

    expect(drawn(wandMask(faint, { x: 0, y: 0 }, 32, false), 3)).toEqual(['101'])
  })

  it('reads every transparent pixel as the same colour, whatever its bytes', () => {
    const empty = picture([[CLEAR, CLEAR, RED, CLEAR]])

    expect(drawn(wandMask(empty, { x: 0, y: 0 }, 0, true), 4)).toEqual(['1100'])
    expect(drawn(wandMask(empty, { x: 0, y: 0 }, 0, false), 4)).toEqual(['1101'])
  })

  it('takes nothing for a click off the picture', () => {
    const mask = wandMask(ISLANDS, { x: 3, y: 0 }, 255, false)

    expect(mask.some(cell => cell > 0)).toBe(false)
  })
})

describe('a mask laid over the whole document', () => {
  it('is cut to the box of what it takes, in document pixels', () => {
    const size = { width: 3, height: 3 }
    const mask = wandMask(ISLANDS, { x: 2, y: 1 }, 0, true)

    expect(cellsOver(size)).toEqual(size)
    expect(selectionOfCells(mask, size)).toMatchObject({
      kind: 'raster',
      bounds: { x: 2, y: 0, width: 1, height: 2 },
      width: 1,
      height: 2,
    })
  })

  it('is no selection at all when it takes nothing', () => {
    expect(selectionOfCells(new Uint8Array(9), { width: 3, height: 3 })).toBeNull()
  })

  // Read at one cell per pixel, an 8K picture would be 64 M pixels a click.
  it('is read on coarser cells for a picture past the cap, as a combine is', () => {
    const cells = cellsOver({ width: 8192, height: 4096 })

    expect(cells).toEqual({ width: 2896, height: 1448 })
  })
})

describe('the wand’s anti-aliasing', () => {
  /** A 2 × 2 block taken in the middle of a 6 × 6 picture. */
  const BLOCK = Uint8Array.from({ length: 36 }, (_, at) => {
    const x = at % 6
    const y = Math.floor(at / 6)
    return x >= 2 && x < 4 && y >= 2 && y < 4 ? 255 : 0
  })

  it('softens the edge a pixel either side, every cell kept on its side of half', () => {
    const soft = antiAliased(BLOCK, 6, 6)

    // Taken: still more than half, though no longer whole; beside it: less than half, not nothing.
    expect(soft[2 * 6 + 2]).toBeGreaterThanOrEqual(128)
    expect(soft[2 * 6 + 2]).toBeLessThan(255)
    expect(soft[2 * 6 + 1]).toBeGreaterThan(0)
    expect(soft[2 * 6 + 1]).toBeLessThan(128)
    // Two cells off, nothing; the picture's own edge, untouched.
    expect(soft[0]).toBe(0)
  })

  it('leaves the ants where the hard mask had them', () => {
    const size = { width: 6, height: 6 }
    const hard = selectionOfCells(BLOCK, size)
    const soft = selectionOfCells(antiAliased(BLOCK, 6, 6), size)

    expect(soft?.bounds).toEqual({ x: 1, y: 1, width: 4, height: 4 })
    expect(selectionOutlines(soft)).toEqual(selectionOutlines(hard))
  })

  it('keeps a lone pixel at half, rather than letting it vanish', () => {
    const lone = new Uint8Array(9)
    lone[4] = 255

    expect(antiAliased(lone, 3, 3)[4]).toBe(128)
  })
})

describe('growing a selection by colour', () => {
  /** Shades of red reaching right, then blue: 255, 235, 215, 195, blue, and a 255 red apart. */
  const STRIP = picture([[RED, [235, 0, 0, 255], [215, 0, 0, 255], [195, 0, 0, 255], BLUE, RED]])
  const FIRST = Uint8Array.of(255, 0, 0, 0, 0, 0)

  it('takes what touches the selection within the tolerance of its colours (Grow)', () => {
    expect(drawn(likeTaken(STRIP, FIRST, 20, true), 6)).toEqual(['110000'])
  })

  it('reaches further each time, the range of what it took widening', () => {
    const once = likeTaken(STRIP, FIRST, 20, true)

    expect(drawn(likeTaken(STRIP, once, 20, true), 6)).toEqual(['111000'])
  })

  it('takes every like pixel of the picture without touching it (Similar)', () => {
    expect(drawn(likeTaken(STRIP, FIRST, 20, false), 6)).toEqual(['110001'])
  })

  it('keeps a selection that takes nothing as it is', () => {
    expect(drawn(likeTaken(STRIP, new Uint8Array(6), 255, false), 6)).toEqual(['000000'])
  })
})
