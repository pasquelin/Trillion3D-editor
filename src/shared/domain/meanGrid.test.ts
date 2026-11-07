import { describe, expect, it } from 'vitest'
import { addRow, meanGrid, meanPicture } from './meanGrid'

/** A picture of `width × height` RGBA floats, one row at a time, as a decoder hands them over. */
function reducedRows(
  { width, height, pixels }: { width: number; height: number; pixels: Float32Array },
  wanted: number,
): ReturnType<typeof meanPicture> {
  const grid = meanGrid(width, height, wanted)
  for (let y = 0; y < height; y++)
    addRow(grid, y, pixels.subarray(y * width * 4, (y + 1) * width * 4))
  return meanPicture(grid)
}

describe('a picture reduced row by row', () => {
  it('makes each cell the mean of what it covers, opaque', () => {
    // Two rows of four: the cells take two columns by two rows.
    const pixels = Float32Array.from({ length: 4 * 2 * 4 }, (_, at) => (at % 4 === 3 ? 0 : at >> 2))
    const small = reducedRows({ width: 4, height: 2, pixels }, 2)
    expect(small).toMatchObject({ width: 2, height: 1 })
    expect([...small.pixels]).toEqual([2.5, 2.5, 2.5, 1, 4.5, 4.5, 4.5, 1])
  })

  it('keeps the shape, and never enlarges', () => {
    expect(meanGrid(8, 4, 4)).toMatchObject({ width: 4, height: 2 })
    expect(meanGrid(2, 1, 512)).toMatchObject({ width: 2, height: 1 })
  })
})
