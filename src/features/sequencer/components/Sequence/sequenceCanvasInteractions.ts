import type { MouseEvent, PointerEvent, RefObject } from 'react'
import { snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import { act } from '@/core/actions/registry'
import type { FrameCoalesce } from '@/engines/core/frameCoalesce'
import type { Point } from '@/engines/core/geometry'
import { hitSequence, sequenceCursorAt, type SequenceHit } from '@/engines/timeline/sequenceBandHit'
import {
  clipRef,
  keyRef,
  keyRefParts,
  tracksOfRow,
  type ClipLane,
  type SequenceRow,
} from '@/engines/timeline/sequenceBandRows'
import { xToTime, type Viewport } from '@/engines/timeline/timelineGeometry'
import type { Sequence } from '@/model/sequence'
import {
  editCut,
  moveKeys,
  putAudio,
  putEvent,
  putSection,
  putSub,
  sectionById,
  type KeyAt,
} from '@/model/sequenceEdits'
import { patchSequencerView } from '@/stores/sequencer'
import { bandPicksIn } from '../../bandPicks'
import { scrubTo } from '../../sequencePlayback'

/**
 * What a hand does on the Sequencer's band — ADS's `animationCanvasInteractions.ts`: the ruler
 * scrubs, a row seeks, a key, a cut or an event is picked and dragged. A drag paints a DRAFT and
 * commits ONE action on release, so a gesture is one undo step and an agent's call the same one.
 * A sub-sequence's section double-clicked is gone down into, as in the reference editor.
 */

export type SequenceCanvasSnapshot = {
  path: string
  sequence: Sequence
  rows: readonly SequenceRow[]
  viewport: Viewport
}

/** A bar held by its body or by one end, as it stood when pressed; `at` is where the drag has it. */
type BarGrab = { edge: 'start' | 'end' | null; from: Us; start: Us; end: Us; at: Us }

export type SequenceCanvasGrab =
  | { kind: 'scrub' }
  /** `from`, the key pressed; `pressed`, the frame the pointer was pressed on. */
  | { kind: 'keys'; refs: readonly KeyAt[]; from: Us; pressed: Us; delta: Us }
  | ({ kind: 'cut'; cutId: string } & BarGrab)
  | { kind: 'event'; eventId: string; from: Us; at: Us }
  | ({ kind: 'clip'; lane: ClipLane; clipId: string } & BarGrab)

const barGrab = (
  bar: { start: Us; duration: Us },
  hit: { edge: BarGrab['edge']; time: Us },
): BarGrab => ({
  edge: hit.edge,
  from: hit.time,
  start: bar.start,
  end: bar.start + bar.duration,
  at: hit.time,
})

export type SequenceCanvasInteraction = {
  latest: RefObject<SequenceCanvasSnapshot>
  grabbed: RefObject<SequenceCanvasGrab | null>
  /**
   * What a gesture asks for, once a frame: a pointer reports faster than the page paints, and each
   * scrub step moves the preview, each drag step builds the band's rows and paints them again.
   */
  frame: RefObject<FrameCoalesce>
  /** What the band paints while a drag is under way: the committed sequence with the drag on it. */
  setDraft: (draft: Sequence | null) => void
}

/** Where a pointer is on the canvas it is over, in its pixels. */
export function pointIn(event: {
  currentTarget: Element
  clientX: number
  clientY: number
}): Point {
  const bounds = event.currentTarget.getBoundingClientRect()
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
}

const hitAt = (context: SequenceCanvasInteraction, event: MouseEvent<HTMLCanvasElement>) => {
  const { rows, viewport } = context.latest.current
  return hitSequence({ rows, viewport }, pointIn(event))
}

const seek = (context: SequenceCanvasInteraction, time: Us): void =>
  void scrubTo(context.latest.current.path, time)

/** The keys a diamond of that row stands for at `time`: its track's, or its binding's tracks'. */
function refsAt(row: SequenceRow, time: Us): KeyAt[] {
  return tracksOfRow(row)
    .filter(track => track.channels.some(channel => channel.keys.some(key => key.time === time)))
    .map(track => ({ trackId: track.id, time }))
}

function pickKeys(
  context: SequenceCanvasInteraction,
  hit: Extract<SequenceHit, { kind: 'key' }>,
  additive: boolean,
) {
  const { path, rows, sequence } = context.latest.current
  const row = rows.find(one => one.id === hit.rowId)
  if (!row || tracksOfRow(row).length === 0) return null
  const under = refsAt(row, hit.time).map(ref => keyRef(ref.trackId, ref.time))
  const before = bandPicksIn(path, sequence)
  // A press on a key already picked keeps the pick, so several keys are dragged together.
  const kept = under.every(id => before.includes(id))
  const selected = additive ? [...new Set([...before, ...under])] : kept ? [...before] : under
  patchSequencerView(path, { selected })
  return selected.flatMap(id => keyRefParts(id) ?? [])
}

/** A double-click on a sub-sequence's section goes down into it, in the Sequencer's place. */
export function sequenceCanvasDoubleClick(
  context: SequenceCanvasInteraction,
  event: MouseEvent<HTMLCanvasElement>,
): void {
  const hit = hitAt(context, event)
  if (hit?.kind === 'clip' && hit.lane === 'sub')
    act('levelSequence.enterSub', { subId: hit.clipId })
}

export function sequenceCanvasPointerDown(
  context: SequenceCanvasInteraction,
  event: PointerEvent<HTMLCanvasElement>,
): void {
  const { path, sequence } = context.latest.current
  const hit = hitAt(context, event)
  if (!hit) return patchSequencerView(path, { selected: [] })
  event.currentTarget.setPointerCapture(event.pointerId)
  if (hit.kind === 'ruler') {
    context.grabbed.current = { kind: 'scrub' }
    return seek(context, hit.time)
  }
  if (hit.kind === 'row') {
    patchSequencerView(path, { selected: [] })
    return seek(context, hit.time)
  }
  if (hit.kind === 'key') {
    const refs = pickKeys(context, hit, event.shiftKey)
    const pressed = draggedTime(context, event)
    if (refs) context.grabbed.current = { kind: 'keys', refs, from: hit.time, pressed, delta: 0 }
    return
  }
  if (hit.kind === 'cut') {
    const cut = sequence.cuts.find(one => one.id === hit.cutId)
    if (!cut) return
    patchSequencerView(path, { selected: [clipRef('cut', cut.id)] })
    context.grabbed.current = { kind: 'cut', cutId: cut.id, ...barGrab(cut, hit) }
    return
  }
  if (hit.kind === 'clip') {
    const clip = clipOf(sequence, hit.lane, hit.clipId)
    if (!clip) return
    patchSequencerView(path, { selected: [clipRef(hit.lane, clip.id)] })
    context.grabbed.current = {
      kind: 'clip',
      lane: hit.lane,
      clipId: clip.id,
      ...barGrab(clip, hit),
    }
    return
  }
  patchSequencerView(path, { selected: [clipRef('event', hit.eventId)] })
  context.grabbed.current = { kind: 'event', eventId: hit.eventId, from: hit.time, at: hit.time }
}

const draggedTime = (
  context: SequenceCanvasInteraction,
  event: PointerEvent<HTMLCanvasElement>,
) => {
  const { viewport, sequence } = context.latest.current
  return snapToFrame(Math.max(0, xToTime(pointIn(event).x, viewport)), sequence.fps)
}

/** A bar's bounds the drag asks for: moved whole, or one edge pulled. */
function cutBounds(grab: { edge: 'start' | 'end' | null; from: Us; start: Us; end: Us }, at: Us) {
  if (grab.edge === 'start')
    return { start: Math.min(at, grab.end - 1), duration: grab.end - Math.min(at, grab.end - 1) }
  if (grab.edge === 'end') return { start: grab.start, duration: Math.max(1, at - grab.start) }
  const start = Math.max(0, grab.start + at - grab.from)
  return { start, duration: grab.end - grab.start }
}

export function sequenceCanvasPointerMove(
  context: SequenceCanvasInteraction,
  event: PointerEvent<HTMLCanvasElement>,
): void {
  const grab = context.grabbed.current
  const { sequence, rows, viewport } = context.latest.current
  if (!grab) {
    event.currentTarget.style.cursor = sequenceCursorAt({ rows, viewport }, pointIn(event))
    return
  }
  if (event.buttons === 0) return sequenceCanvasCloseGesture(context, event)
  const at = draggedTime(context, event)
  if (grab.kind === 'scrub') return context.frame.current.schedule(at, time => seek(context, time))
  const moved: Dragged =
    grab.kind === 'keys' ? { ...grab, delta: keysDelta(grab, at) } : { ...grab, at }
  context.grabbed.current = moved
  context.frame.current.schedule(moved, held => context.setDraft(draftOf(sequence, held)))
}

type Dragged = Exclude<SequenceCanvasGrab, { kind: 'scrub' }>

/**
 * How far keys held move with the pointer over the frame `at`: none while it stays on the frame it
 * was pressed on — a click or a hair's move leaves a key off the frames where it is —, else the
 * key pressed lands on that frame, as the Curve Editor drags one (`keyDragged`); never before 0.
 */
function keysDelta(grab: Extract<SequenceCanvasGrab, { kind: 'keys' }>, at: Us): Us {
  if (at === grab.pressed) return 0
  return Math.max(at - grab.from, -Math.min(...grab.refs.map(ref => ref.time)))
}

/** The sequence with what is dragged where the drag has it. */
function draftOf(sequence: Sequence, grab: Dragged): Sequence {
  if (grab.kind === 'keys') return moveKeys(sequence, grab.refs, grab.delta)
  if (grab.kind === 'cut') return editCut(sequence, grab.cutId, cutBounds(grab, grab.at))
  if (grab.kind === 'clip') return clipMoved(sequence, grab, grab.at)
  const held = sequence.events.find(one => one.id === grab.eventId)
  return held ? putEvent(sequence, { ...held, at: grab.at }) : sequence
}

type ClipGrab = Extract<SequenceCanvasGrab, { kind: 'clip' }>

/** The sound, the sub-sequence or the animation section a clip of that lane is. */
const clipOf = (sequence: Sequence, lane: ClipLane, id: string) =>
  lane === 'anim'
    ? sectionById(sequence, id)?.section
    : (lane === 'audio' ? sequence.audio : sequence.subs).find(one => one.id === id)

/**
 * A clip moved, or trimmed at either end: its start trims the file too — at the clip's own `rate`
 * (an animation section's), and never before its first frame.
 */
export function clipDragged<T extends { start: Us; duration: Us; offset: Us; playRate?: number }>(
  clip: T,
  grab: Pick<ClipGrab, 'edge' | 'from' | 'start' | 'end'>,
  at: Us,
): T {
  // A section plays at its own rate; a sound and a sub-sequence as they are.
  const rate = clip.playRate ?? 1
  // A start pulled earlier than its file begins stops there: nothing is before the first frame.
  const before = Math.round(clip.offset / rate)
  const held = grab.edge === 'start' ? Math.max(at, grab.start - before) : at
  const bounds = cutBounds(grab, held)
  const trimmed = grab.edge === 'start' ? bounds.start - clip.start : 0
  return {
    ...clip,
    start: bounds.start,
    duration: bounds.duration,
    offset: Math.max(0, Math.round(clip.offset + trimmed * rate)),
  }
}

/** The sequence with the grabbed clip where the drag has it. */
function clipMoved(sequence: Sequence, grab: ClipGrab, at: Us): Sequence {
  if (grab.lane === 'anim') {
    const found = sectionById(sequence, grab.clipId)
    if (!found) return sequence
    const dragged = clipDragged(found.section, grab, at)
    return putSection(sequence, found.track.id, found.lane.id, dragged)
  }
  if (grab.lane === 'audio') {
    const sound = sequence.audio.find(one => one.id === grab.clipId)
    return sound ? putAudio(sequence, clipDragged(sound, grab, at)) : sequence
  }
  const sub = sequence.subs.find(one => one.id === grab.clipId)
  return sub ? putSub(sequence, clipDragged(sub, grab, at)) : sequence
}

/** The action a drag of a lane's clip commits, and the input key that names the clip. */
const CLIP_EDIT: Record<ClipLane, { action: string; id: string }> = {
  anim: { action: 'levelSequence.editAnimation', id: 'sectionId' },
  audio: { action: 'levelSequence.editAudio', id: 'audioId' },
  sub: { action: 'levelSequence.editSub', id: 'subId' },
}

/** The drag let go: ONE action says what it did, and the draft gives way to the document. */
export function sequenceCanvasCloseGesture(
  context: SequenceCanvasInteraction,
  event: PointerEvent<HTMLCanvasElement>,
): void {
  const grab = context.grabbed.current
  context.grabbed.current = null
  if (!grab) return
  if (event.currentTarget.hasPointerCapture(event.pointerId))
    event.currentTarget.releasePointerCapture(event.pointerId)
  // The scrub's last head is kept; a draft still waiting for its frame would outlive the drag.
  if (grab.kind === 'scrub') return context.frame.current.flush()
  context.frame.current.cancel()
  context.setDraft(null)
  const { path, sequence } = context.latest.current
  if (grab.kind === 'keys') {
    if (grab.delta === 0) return
    const keys = grab.refs.map(ref => ({ trackId: ref.trackId, time: usToSeconds(ref.time) }))
    return act('levelSequence.moveKeys', { path, keys, by: usToSeconds(grab.delta) })
  }
  if (grab.kind === 'cut') {
    if (grab.at === grab.from) return
    const bounds = cutBounds(grab, grab.at)
    const cut = sequence.cuts.find(one => one.id === grab.cutId)
    if (!cut || (cut.start === bounds.start && cut.duration === bounds.duration)) return
    return act('levelSequence.editCut', {
      path,
      cutId: grab.cutId,
      start: usToSeconds(bounds.start),
      duration: usToSeconds(Math.max(1, bounds.duration)),
    })
  }
  if (grab.kind === 'clip') {
    const clip = clipOf(sequence, grab.lane, grab.clipId)
    if (!clip || grab.at === grab.from) return
    const next = clipDragged(clip, grab, grab.at)
    const edit = CLIP_EDIT[grab.lane]
    return act(edit.action, {
      path,
      [edit.id]: clip.id,
      time: usToSeconds(next.start),
      // Moved whole, it keeps its length: a sound lasts what its file lasts, off the frames.
      ...(grab.edge && {
        offset: usToSeconds(next.offset),
        duration: usToSeconds(next.duration),
      }),
    })
  }
  if (grab.at !== grab.from)
    act('levelSequence.editEvent', { path, eventId: grab.eventId, time: usToSeconds(grab.at) })
}
