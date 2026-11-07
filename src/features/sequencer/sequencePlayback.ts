import { snapToFrame, type Us } from '@shared/domain/time'
import { playbackToken } from '@/engines/timeline/playback'
import { pageContext } from '@/runtime/audio/pageContext'
import { createSequenceClock, runningTime, type SequenceClock } from '@/runtime/sequenceClock'
import { headAfter, withinRange } from '@/runtime/sequenceEval'
import { patchSequencerView, sequencerViewOf } from '@/stores/sequencer'
import { heldSequence } from './sequenceDocuments'

/**
 * The Sequencer's transport in the editor: the head of each open sequence, moved by a scrub, a
 * key or the clock. Playing stops at the end of the playback range — or goes round it when the
 * sequence loops — as an editor's transport does. It runs on the page's sound clock while that
 * runs, as play mode and the exported game do (`sequenceClock.ts`).
 */

const tokenOwner = (path: string): string => `sequence:${path}`

export function seekTo(path: string, time: Us): Us {
  const sequence = heldSequence(path)
  const at = sequence ? withinRange(sequence, snapToFrame(time, sequence.fps)) : Math.max(0, time)
  patchSequencerView(path, { playhead: at })
  return at
}

/** The head sent somewhere by a hand or an agent: playing stops, as a scrub stops it. */
export function scrubTo(path: string, time: Us): Us {
  setPlaying(path, false)
  return seekTo(path, time)
}

type Running = {
  frame: number
  clock: SequenceClock
  /** The head it wrote last: any other one is a seek, which the clock follows. */
  wrote: Us
}

const running = new Map<string, Running>()

function tick(path: string): void {
  const run = running.get(path)
  const sequence = heldSequence(path)
  const { playing, playhead } = sequencerViewOf(path)
  if (!run || !sequence || !playing) return stopClock(path)
  if (playhead !== run.wrote) run.clock.start(playhead)
  const head = headAfter(sequence, run.clock.now(), sequence.loop)
  if (head.wrapped) run.clock.start(head.time)
  run.wrote = head.time
  if (head.ended) {
    patchSequencerView(path, { playhead: head.time, playing: false })
    return stopClock(path)
  }
  // Unsnapped while it runs: a head held to the frame grid stutters at a rate the page beats.
  patchSequencerView(path, { playhead: head.time })
  run.frame = requestAnimationFrame(() => tick(path))
}

function stopClock(path: string): void {
  const run = running.get(path)
  if (run) cancelAnimationFrame(run.frame)
  running.delete(path)
  playbackToken.release(tokenOwner(path))
}

export function setPlaying(path: string, playing: boolean): void {
  const sequence = heldSequence(path)
  if (!playing || !sequence) {
    patchSequencerView(path, { playing: false })
    stopClock(path)
    return
  }
  const { playhead } = sequencerViewOf(path)
  // From the start once at the end, as a player's Play does after it has finished.
  const from = playhead >= sequence.end || playhead < sequence.start ? sequence.start : playhead
  patchSequencerView(path, { playing: true, playhead: from })
  if (running.has(path)) return
  // Taking the token stops whoever plays: a take in its editor, another sequence.
  playbackToken.acquire(tokenOwner(path), () => setPlaying(path, false))
  const run: Running = {
    frame: 0,
    clock: createSequenceClock(
      () => runningTime(pageContext()),
      () => performance.now(),
    ),
    wrote: from,
  }
  run.clock.start(from)
  run.frame = requestAnimationFrame(() => tick(path))
  running.set(path, run)
}
