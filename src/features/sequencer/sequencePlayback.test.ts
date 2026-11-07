import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { playbackToken } from '@/engines/timeline/playback'
import { emptySequence } from '@/model/sequence'
import { sequencerViewOf } from '@/stores/sequencer'
import { sequenceDocuments } from './sequenceDocuments'
import { setPlaying } from './sequencePlayback'

const PATH = 'Video/Clocked.otio'

/** The page's sound output, its clock moved by hand. */
const output = { state: 'running', currentTime: 100 }

/** The frame loop, run one frame at a time. */
let frames: ((now: number) => void)[] = []
let now = 0

function nextFrame(advance: { audio: number; page: number }): void {
  output.currentTime += advance.audio
  now += advance.page * 1000
  const due = frames
  frames = []
  for (const run of due) run(now)
}

afterEach(() => {
  setPlaying(PATH, false)
  vi.unstubAllGlobals()
})

describe('the Sequencer transport', () => {
  // Its sounds play on the page's audio clock: a head counting frames drifts from them.
  it('moves the head by the sound clock while the page’s sound runs', () => {
    vi.stubGlobal('AudioContext', function AudioContext() {
      return output
    })
    vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    sequenceDocuments.hold(PATH, { ...emptySequence('cinematic', 'level-1'), end: 10 * SECOND })

    setPlaying(PATH, true)
    nextFrame({ audio: 0.5, page: 0.4 })

    expect(sequencerViewOf(PATH).playhead).toBe(SECOND / 2)
  })

  describe('and the one playback token', () => {
    const OTHER = 'Video/Other.otio'
    const hold = (path: string) =>
      sequenceDocuments.hold(path, { ...emptySequence('cinematic', 'level-1'), end: 10 * SECOND })

    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => frames.push(run))
      vi.stubGlobal('cancelAnimationFrame', () => undefined)
      hold(PATH)
    })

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

      expect(sequencerViewOf(PATH).playing).toBe(false)
    })

    it('stops the sequence that was playing when another one starts', () => {
      hold(OTHER)
      setPlaying(PATH, true)

      setPlaying(OTHER, true)

      expect(sequencerViewOf(PATH).playing).toBe(false)
      expect(sequencerViewOf(OTHER).playing).toBe(true)
    })

    it('gives the token back when it is stopped, and when the head reaches the end', () => {
      setPlaying(PATH, true)
      expect(playbackToken.holder()).not.toBeNull()
      setPlaying(PATH, false)
      expect(playbackToken.holder()).toBeNull()

      vi.spyOn(performance, 'now').mockImplementation(() => now)
      vi.stubGlobal('AudioContext', function AudioContext() {
        return output
      })
      setPlaying(PATH, true)
      nextFrame({ audio: 11, page: 11 })

      expect(sequencerViewOf(PATH).playing).toBe(false)
      expect(playbackToken.holder()).toBeNull()
    })
  })
})
