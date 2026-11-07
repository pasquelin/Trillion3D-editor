import { SECOND, type Us } from '@shared/domain/time'
import type { Interpolation, SequenceKey } from '@/model/sequence'
import { hermite, lastAtOrBefore } from './animation/curveMath'

/**
 * One channel of a sequence as a curve: a rich curve of keys, read
 * here rather than by the engine's mixer, whose tracks take one interpolation for all their keys
 * and no tangent of their own (`docs/fr/ecarts-moteur.md`). Shipped in the exported player.
 */

/**
 * The value at `time`, or `undefined` for a channel with no key — which leaves the actor its own
 * value. Before the first key and after the last, the curve holds its end value.
 */
export function valueAt(keys: readonly SequenceKey[], time: Us): number | undefined {
  const first = keys[0]
  if (!first) return undefined
  if (time <= first.time) return first.value
  const last = keys[keys.length - 1] ?? first
  if (time >= last.time) return last.value
  // The segment holding `time`: from the last key at or before it.
  const low = lastAtOrBefore(keys.length, at => keys[at]?.time ?? 0, time)
  return segmentAt(keys[low] ?? first, keys[low + 1] ?? last, time)
}

function segmentAt(from: SequenceKey, to: SequenceKey, time: Us): number {
  if (from.interpolation === 'constant' || to.time === from.time) return from.value
  const share = (time - from.time) / (to.time - from.time)
  if (from.interpolation === 'linear') return from.value + (to.value - from.value) * share

  const span = (to.time - from.time) / SECOND
  return hermite(share, from.value, from.leave, to.value, to.arrive, span)
}

const slope = (from: SequenceKey, to: SequenceKey): number =>
  (to.value - from.value) / ((to.time - from.time) / SECOND)

/**
 * The slope an auto key takes — the default (« flatten with
 * no overshoot »): flat at both ends and at every peak or trough, otherwise the slope through its
 * neighbours, held under three times the gentler side so the curve never passes a key's value.
 */
function autoSlope(
  previous: SequenceKey | undefined,
  key: SequenceKey,
  next: SequenceKey | undefined,
) {
  if (!previous || !next) return 0
  const before = slope(previous, key)
  const after = slope(key, next)
  if (before * after <= 0) return 0
  const through = slope(previous, next)
  const limit = 3 * Math.min(Math.abs(before), Math.abs(after))
  return Math.sign(through) * Math.min(Math.abs(through), limit)
}

/** The keys sorted, one per instant (the later one wins), and every auto key's slopes set again. */
export function settledKeys(keys: readonly SequenceKey[]): SequenceKey[] {
  const byTime = new Map<Us, SequenceKey>()
  for (const key of keys) byTime.set(key.time, key)
  const sorted = [...byTime.values()].sort((one, other) => one.time - other.time)
  return sorted.map((key, index) => {
    if (key.tangentMode !== 'auto') return key
    const tangent = autoSlope(sorted[index - 1], key, sorted[index + 1])
    return key.arrive === tangent && key.leave === tangent
      ? key
      : { ...key, arrive: tangent, leave: tangent }
  })
}

/** A key as « Add key » sets it: auto slopes, which `settledKeys` computes once it is placed. */
export function newKey(time: Us, value: number, interpolation: Interpolation): SequenceKey {
  return { time, value, interpolation, tangentMode: 'auto', arrive: 0, leave: 0 }
}
