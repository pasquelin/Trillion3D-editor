/** What a motion track and a sequence channel both read keys with. */

/** The last of `count` ascending times at or before `time`, found by halving; 0 before the first. */
export function lastAtOrBefore(
  count: number,
  timeAt: (index: number) => number,
  time: number,
): number {
  let low = 0
  let high = count - 1
  if (high < 0 || time <= timeAt(0)) return 0
  if (time >= timeAt(high)) return high
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (timeAt(middle) <= time) low = middle
    else high = middle
  }
  return low
}

/**
 * Hermite at `share` of a segment `span` long, from `p0` leaving with slope `m0` to `p1` arriving
 * with slope `m1`.
 */
export function hermite(
  share: number,
  p0: number,
  m0: number,
  p1: number,
  m1: number,
  span: number,
): number {
  const s2 = share * share
  const s3 = s2 * share
  return (
    (2 * s3 - 3 * s2 + 1) * p0 +
    (s3 - 2 * s2 + share) * span * m0 +
    (-2 * s3 + 3 * s2) * p1 +
    (s3 - s2) * span * m1
  )
}
