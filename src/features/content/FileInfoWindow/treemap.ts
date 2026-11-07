/** One tile of a size map: where it stands in the unit square, and what it weighs. */
type Tile<T> = { item: T; x: number; y: number; width: number; height: number }

/**
 * The Size Map, laid out: each item a rectangle whose area is its share of the whole, as
 * square as the row allows — the squarified treemap (Bruls, Huizing, van Wijk). Coordinates are
 * fractions of the box, so the layout survives any size the window is given.
 */
export function treemap<T>(items: readonly T[], weightOf: (item: T) => number): Tile<T>[] {
  const weighted = items
    .map(item => ({ item, weight: Math.max(0, weightOf(item)) }))
    .filter(one => one.weight > 0)
    .sort((one, other) => other.weight - one.weight)
  const total = weighted.reduce((sum, one) => sum + one.weight, 0)
  if (total === 0) return []
  const tiles: Tile<T>[] = []
  let box = { x: 0, y: 0, width: 1, height: 1 }
  let left = weighted.map(one => ({ item: one.item, area: one.weight / total }))
  while (left.length) {
    const side = Math.min(box.width, box.height)
    let row = left.slice(0, 1)
    let worst = worstRatio(
      row.map(one => one.area),
      side,
    )
    for (const next of left.slice(1)) {
      const candidate = [...row, next]
      const ratio = worstRatio(
        candidate.map(one => one.area),
        side,
      )
      if (ratio > worst) break
      row = candidate
      worst = ratio
    }
    const rowArea = row.reduce((sum, one) => sum + one.area, 0)
    const across = box.width >= box.height
    // The row runs along the short side, as deep as its area needs.
    const depth = rowArea / side
    let at = 0
    for (const one of row) {
      const length = one.area / depth
      tiles.push(
        across
          ? { item: one.item, x: box.x, y: box.y + at, width: depth, height: length }
          : { item: one.item, x: box.x + at, y: box.y, width: length, height: depth },
      )
      at += length
    }
    box = across
      ? { x: box.x + depth, y: box.y, width: box.width - depth, height: box.height }
      : { x: box.x, y: box.y + depth, width: box.width, height: box.height - depth }
    left = left.slice(row.length)
  }
  return tiles
}

/** The most elongated tile a row of these areas makes along a side: what squarifying minimises. */
function worstRatio(areas: readonly number[], side: number): number {
  const sum = areas.reduce((total, area) => total + area, 0)
  const largest = Math.max(...areas)
  const smallest = Math.min(...areas)
  return Math.max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * smallest))
}
