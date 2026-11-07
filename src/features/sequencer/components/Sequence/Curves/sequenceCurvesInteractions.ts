import { usToSeconds, type Us } from '@shared/domain/time'
import { runAction } from '@/core/actions/registry'
import { newEditGesture } from '@/core/gesture'
import type { CurveKeyRef } from '@/engines/timeline/sequenceCurvePainter'
import type { Sequence } from '@/model/sequence'
import { editKeys, moveKeys, type KeyChange } from '@/model/sequenceEdits'

/** What a press on the Curve Editor holds until its release. */
export type CurveGrab =
  | { kind: 'scrub' }
  | { kind: 'key'; ref: CurveKeyRef; at: Us; value: number }
  | { kind: 'handle'; ref: CurveKeyRef; side: 'arrive' | 'leave'; slope: number }

/** What a drag has made of the sequence so far: the edits its release will commit. */
export function curveDragged(sequence: Sequence, trackId: string, grab: CurveGrab): Sequence {
  if (grab.kind === 'scrub') return sequence
  const at = [{ trackId, ...grab.ref }]
  if (grab.kind === 'handle') return editKeys(sequence, at, { [grab.side]: grab.slope })
  const valued = editKeys(sequence, at, { value: grab.value })
  return moveKeys(valued, at, grab.at - grab.ref.time)
}

const round = (value: number) => Math.round(value * 10_000) / 10_000

/**
 * A drag released, committed through the actions an agent calls: its value or slope, then its
 * time. Resolves with the key it leaves picked where it moved one, else null.
 */
export async function commitCurveGrab(
  path: string,
  trackId: string,
  grab: CurveGrab,
): Promise<CurveKeyRef | null> {
  if (grab.kind === 'scrub') return null
  const { channel } = grab.ref
  const time = usToSeconds(grab.ref.time)
  const keys = [{ trackId, time }]
  const change: KeyChange =
    grab.kind === 'handle'
      ? { channel, [grab.side]: round(grab.slope) }
      : { channel, value: round(grab.value) }
  // Value and time are two actions of ONE gesture, which both carry: one undo step, as the drag
  // was one, and no other edit landing between them taken into it.
  const gesture = newEditGesture()
  await runAction('levelSequence.editKeys', { path, keys, ...change }, 'ui', gesture)
  if (grab.kind !== 'key' || grab.at === grab.ref.time) return null
  const by = usToSeconds(grab.at - grab.ref.time)
  const moved = [{ trackId, time, channel }]
  await runAction('levelSequence.moveKeys', { path, keys: moved, by }, 'ui', gesture)
  return { channel, time: grab.at }
}
