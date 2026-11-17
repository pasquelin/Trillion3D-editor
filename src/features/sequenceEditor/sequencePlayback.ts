import { snapToFrame, type Us } from '@shared/domain/time'
import { playbackToken } from '@/engines/timeline/playback'
import { withinRange } from '@/runtime/sequenceEval'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { heldSequence } from './sequenceDocuments'

/**
 * The Sequence editor's transport in the editor: the head of each open sequence, moved by a scrub, a
 * key or the engine's sequence player, which the viewport's preview runs (`sequencePreview.ts`):
 * it plays on the page's sound clock at the clock's pace — how a game plays it is its Sequence
 * Player's —, stops at the end of the playback range or goes round it while the transport loops
 * (`loop`), and tells the head it reached back to the store.
 */

const tokenOwner = (path: string): string => `sequence:${path}`

export function seekTo(path: string, time: Us): Us {
  const sequence = heldSequence(path)
  const at = sequence ? withinRange(sequence, snapToFrame(time, sequence.fps)) : Math.max(0, time)
  patchSequenceEditorView(path, { playhead: at })
  return at
}

/** The head sent somewhere by a hand or an agent: playing stops, as a scrub stops it. */
export function scrubTo(path: string, time: Us): Us {
  setPlaying(path, false)
  return seekTo(path, time)
}

export function setPlaying(path: string, playing: boolean): void {
  const sequence = heldSequence(path)
  if (!playing || !sequence) {
    patchSequenceEditorView(path, { playing: false })
    playbackToken.release(tokenOwner(path))
    return
  }
  const { playhead, playing: already } = sequenceEditorViewOf(path)
  // From the start once at the end, as a player's Play does after it has finished.
  const from = playhead >= sequence.end || playhead < sequence.start ? sequence.start : playhead
  patchSequenceEditorView(path, { playing: true, playhead: from })
  if (already) return
  // Taking the token stops whoever plays: a take in its editor, another sequence.
  playbackToken.acquire(tokenOwner(path), () => setPlaying(path, false))
}
