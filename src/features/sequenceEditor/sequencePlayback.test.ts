import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { playbackToken } from '@/engines/timeline/playback'
import { emptySequence } from '@/model/sequence'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { sequenceDocuments } from './sequenceDocuments'
import { setPlaying } from './sequencePlayback'

const PATH = 'Sequences/Clocked.seq.json'

afterEach(() => setPlaying(PATH, false))

describe('the Sequence editor transport', () => {
  describe('and the one playback token', () => {
    const OTHER = 'Sequences/Other.seq.json'
    const hold = (path: string) =>
      sequenceDocuments.hold(path, { ...emptySequence('cinematic', 'level-1'), end: 10 * SECOND })

    beforeEach(() => hold(PATH))

    afterEach(() => {
      setPlaying(OTHER, false)
      playbackToken.release('take')
    })

    // Two audible streams at once is what the token exists to prevent.
    it('stops a take playing in its editor when the transport starts', () => {
      const pause = vi.fn()
      playbackToken.acquire('take', pause)

      setPlaying(PATH, true)

      expect(pause).toHaveBeenCalledTimes(1)
    })

    it('stops when a take starts playing in its editor', () => {
      setPlaying(PATH, true)

      playbackToken.acquire('take', vi.fn())

      expect(sequenceEditorViewOf(PATH).playing).toBe(false)
    })

    it('stops the sequence that was playing when another one starts', () => {
      hold(OTHER)
      setPlaying(PATH, true)

      setPlaying(OTHER, true)

      expect(sequenceEditorViewOf(PATH).playing).toBe(false)
      expect(sequenceEditorViewOf(OTHER).playing).toBe(true)
    })

    it('gives the token back when it is stopped', () => {
      setPlaying(PATH, true)
      expect(playbackToken.holder()).not.toBeNull()
      setPlaying(PATH, false)
      expect(playbackToken.holder()).toBeNull()
    })

    // The engine's player moves the head from the viewport's preview, which tells the end here.
    it('starts again from the beginning once the head is at the end', () => {
      patchSequenceEditorView(PATH, { playhead: 10 * SECOND })
      setPlaying(PATH, true)
      expect(sequenceEditorViewOf(PATH).playhead).toBe(0)
    })
  })
})
