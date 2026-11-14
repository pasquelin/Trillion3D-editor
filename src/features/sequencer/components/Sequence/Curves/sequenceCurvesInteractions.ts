import type { TFunction } from 'i18next'
import { snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import { snap } from '@shared/numeric'
import { runAction } from '@/core/actions/registry'
import { newEditGesture } from '@/core/gesture'
import { takenNumber, type EngineSchema } from '@/engine/engineSchema'
import type { CurveKeyRef, ValueWords } from '@/engines/timeline/sequenceCurvePainter'
import { COMMON_VALUES } from '@/features/settings/fieldWords'
import { shownField } from '@/features/settings/schemaControl'
import { formatDecimal } from '@/helpers/format'
import { wantFieldWords } from '@/i18n/i18n'
import { trackFacts, type HandleSide, type Sequence, type SequenceTrack } from '@/model/sequence'
import { editKeys, moveKeys, type KeyChange } from '@/model/sequenceEdits'
import { isOn } from '@/runtime/sequenceSpawned'
import { channelSchema } from '../../../keyableFields'
import { optionWord } from '../../../trackWords'

/** The notch a dragged value or slope is written on. */
const NOTCH = 0.0001

/** A held track's states by their ranks, off at 0 and on at 1. */
const HELD_STATES = ['off', 'on']

/**
 * How the value axis reads `track`, as its field's row in Details and the key's form read it: an
 * option by its word, a held state — a bool, a visibility, a spawnable's presence — by off and on,
 * the words every engine field's choices share, an angle the engine counts in radians in degrees
 * (`shownField`), any other number as it is.
 */
export function valueWordsOf(
  t: TFunction,
  language: string,
  schema: EngineSchema | null,
  track: SequenceTrack | null,
): ValueWords {
  const number = (shown: number, digits: number) =>
    formatDecimal(shown, language, { digits, grouped: false })
  const plain: ValueWords = { factor: 1, format: number }
  if (!track) return plain
  if (track.property === 'field' && track.options)
    return { ...plain, options: track.options.map(option => optionWord(t, track, option)) }
  if (trackFacts(track).holds) {
    wantFieldWords()
    const words = HELD_STATES.map(
      state => t(`${COMMON_VALUES}.${state}`, { defaultValue: '' }) || state,
    )
    return { ...plain, options: words }
  }
  const one = track.property === 'field' ? channelSchema(schema, track) : undefined
  const factor = one ? shownField(one, 1, true).value : 1
  if (typeof factor !== 'number' || factor === 1) return plain
  return {
    factor,
    format: (shown, digits) => t('snapBar.angleValue', { value: number(shown, digits) }),
  }
}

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
 * list (`options`) or a bool's 0 or 1 — on from a half, as it plays (`isOn`) —; any other's on the
 * notch its release writes, an engine field's then as the engine's rule of it takes it
 * (`channelSchema`, `takenNumber`), as its release is checked (`levelSequence.editKeys`).
 */
export function heldValue(
  track: SequenceTrack,
  value: number,
  schema: EngineSchema | null,
): number {
  if (trackFacts(track).holds) {
    const options = track.property === 'field' ? track.options : undefined
    if (!options) return isOn(value) ? 1 : 0
    return Math.min(options.length - 1, Math.max(0, Math.round(value)))
  }
  const notched = snap(value, NOTCH)
  const field = track.property === 'field' ? channelSchema(schema, track) : undefined
  // Within the field's ends after the notch: a bound off the notch is no value to round past.
  return field ? takenNumber(field, notched) : notched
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
 * A drag released, committed through the actions an agent calls: its value — on its notch already
 * (`heldValue`) — or slope, then its time. Resolves with the key it leaves picked where it moved
 * one, else null.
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
      ? { channel, [grab.side]: snap(grab.slope, NOTCH) }
      : { channel, value: grab.value }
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
