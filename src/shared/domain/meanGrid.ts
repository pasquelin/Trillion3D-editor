/**
 * A picture reduced to the mean of what each cell covers, filled a row at a time: a sky shrinks a
 * panorama this way while decoding or grading it, so the full-size picture in linear light is
 * never held whole. Averaged in linear light, or a sun in a dark sky comes out dimmer than it
 * lights.
 */

/** A reduction under way: each cell's sums and count, and the cell each source column falls in. */
export type MeanGrid = {
  width: number
  height: number
  /** The source's own height, which says the cell row a source row falls in. */
  sourceHeight: number
  /** Each source column's cell along a row, worked out once. */
  columns: Uint32Array
  sums: Float32Array<ArrayBuffer>
  counts: Uint32Array
}

/**
 * A grid of at most `wanted` columns for a `sourceWidth × sourceHeight` picture, same shape — or
 * `rows` high, for a size fixed by its caller: rounded from the columns, a tall picture's rows
 * could pass what it was reduced to fit.
 */
export function meanGrid(
  sourceWidth: number,
  sourceHeight: number,
  wanted: number,
  rows?: number,
): MeanGrid {
  const width = Math.min(wanted, sourceWidth)
  const height = rows ?? Math.max(1, Math.round((width * sourceHeight) / sourceWidth))
  return {
    width,
    height,
    sourceHeight,
    columns: Uint32Array.from({ length: sourceWidth }, (_, x) =>
      Math.floor((x * width) / sourceWidth),
    ),
    sums: new Float32Array(width * height * 4),
    counts: new Uint32Array(width * height),
  }
}

/** Source row `y`, RGBA in linear light, added into the cells it covers, its alpha with it. */
export function addRow(grid: MeanGrid, y: number, row: Float32Array): void {
  const { width, height, sourceHeight, columns, sums, counts } = grid
  const first = Math.floor((y * height) / sourceHeight) * width
  for (let x = 0; x < columns.length; x++) {
    const cell = first + columns[x]
    const to = cell * 4
    const from = x * 4
    sums[to] += row[from]
    sums[to + 1] += row[from + 1]
    sums[to + 2] += row[from + 2]
    sums[to + 3] += row[from + 3]
    counts[cell]++
  }
}

/**
 * Source row `y`, RGBA bytes from `start` in `pixels`, each read through `linearOf` and added in
 * the same loop: no row of floats is made between, which an 8-bit picture would pay on every row.
 * The colours land as `addRow` lands them from that row in floats; the alpha is not read — a
 * picture of bytes is reduced opaque, a sky.
 */
export function addByteRow(
  grid: MeanGrid,
  y: number,
  pixels: Uint8ClampedArray,
  start: number,
  linearOf: Float32Array,
): void {
  const { width, height, sourceHeight, columns, sums, counts } = grid
  const first = Math.floor((y * height) / sourceHeight) * width
  for (let x = 0, from = start; x < columns.length; x++, from += 4) {
    const cell = first + columns[x]
    const to = cell * 4
    sums[to] += linearOf[pixels[from]]
    sums[to + 1] += linearOf[pixels[from + 1]]
    sums[to + 2] += linearOf[pixels[from + 2]]
    counts[cell]++
  }
}

/**
 * How a reduction's alpha comes out: `opaque`, read nowhere — a sky —, or `straight`: the colours
 * of floats were added premultiplied, as OpenEXR holds them, and come out of the averaged alpha
 * again, so a transparent pixel's colour weighs nothing in the cell it shares.
 */
export type MeanAlpha = 'opaque' | 'straight'

/**
 * The means, RGBA, made in place of the grid's sums — the grid is spent —, their alpha as `alpha`
 * says. Straight, a cell of no alpha keeps its colours' mean.
 */
export function meanPicture(
  grid: MeanGrid,
  alpha: MeanAlpha = 'opaque',
): { width: number; height: number; pixels: Float32Array<ArrayBuffer> } {
  const { width, height, sums, counts } = grid
  for (let cell = 0; cell < counts.length; cell++) {
    const count = counts[cell] || 1
    const at = cell * 4
    const covered = sums[at + 3]
    // Straight, the colours' sum over the alpha's is their mean over the mean alpha.
    const over = alpha === 'straight' && covered > 0 ? covered : count
    sums[at] /= over
    sums[at + 1] /= over
    sums[at + 2] /= over
    sums[at + 3] = alpha === 'straight' ? covered / count : 1
  }
  return { width, height, pixels: sums }
}
