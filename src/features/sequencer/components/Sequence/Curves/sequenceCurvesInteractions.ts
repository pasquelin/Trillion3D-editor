import { snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import { snap } from '@shared/numeric'
import { runAction } from '@/core/actions/registry'
import { newEditGesture } from '@/core/gesture'
import type { CurveKeyRef } from '@/engines/timeline/sequenceCurvePainter'
import { trackFacts, type HandleSide, type Sequence, type SequenceTrack } from '@/model/sequence'
import { editKeys, moveKeys, type KeyChange } from '@/model/sequenceEdits'

/**
 * A key held on the Curve Editor: where it is dragged to (`at`, `value`), and the instant under
 * the pointer as it was pressed (`from`).
 */
type KeyGrab = { kind: 'key'; ref: CurveKeyRef; at: Us; value: number; from: Us }

/** What a press on the Curve Editor holds until its release. */
export type CurveGrab =
  | { kind: 'scrub' }
  | KeyGrab
  | { kind: 'handle'; ref: CurveKeyRef; side: HandleSide; slope: number }

/**
 * A key held, its pointer now over the instant `time` and the value `value`: on the frame the
 * pointer reached, or at its very instant while the pointer stays on the frame it was pressed on —
 * a drag up or down moves its value alone, a key off the frames keeping its time.
 */
export function keyDragged(grab: KeyGrab, time: Us, value: number, fps: number): KeyGrab {
  const frame = snapToFrame(Math.max(0, time), fps)
  const still = frame === snapToFrame(Math.max(0, grab.from), fps)
  return { ...grab, at: still ? grab.ref.time : frame, value }
}

/**
 * A value dragged on `track`'s curve as its keys hold one: a held track's, an option's rank in its
 * list (`options`) or a bool's 0 or 1 — on from a half, as it plays —; any other's as it is.
 */
export function heldValue(track: SequenceTrack, value: number): number {
  if (!trackFacts(track).holds) return value
  const options = track.property === 'field' ? track.options : undefined
  if (!options) return value >= 0.5 ? 1 : 0
  return Math.min(options.length - 1, Math.max(0, Math.round(value)))
}

/** What a drag has made of the sequence so far: the edits its release will commit. */
export function curveDragged(sequence: Sequence, trackId: string, grab: CurveGrab): Sequence {
  if (grab.kind === 'scrub') return sequence
  const at = [{ trackId, ...grab.ref }]
  if (grab.kind === 'handle') return editKeys(sequence, at, { [grab.side]: grab.slope })
  const valued = editKeys(sequence, at, { value: grab.value })
  return moveKeys(valued, at, grab.at - grab.ref.time)
}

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
      ? { channel, [grab.side]: snap(grab.slope, 0.0001) }
      : { channel, value: snap(grab.value, 0.0001) }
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
