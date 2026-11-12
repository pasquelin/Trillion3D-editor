import { describe, expect, it, vi } from 'vitest'
import { createSequenceVoices } from './sequenceVoice'

/** One context's sources, each recorded; the sound output a voice plays into. */
function fakeOut() {
  const sources: {
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    playbackRate: { value: number }
  }[] = []
  const gain = { gain: { value: 1 }, connect: vi.fn(() => ({})), disconnect: vi.fn() }
  const context = {
    currentTime: 0,
    state: 'running',
    destination: {},
    createGain: () => gain,
    createBufferSource: () => {
      const source = {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect: vi.fn(() => gain),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }
      sources.push(source)
      return source
    },
  }
  return { sources, context, gain }
}

describe('the voice of a sound file', () => {
  it('starts once, on the latest ask, when its file has loaded', async () => {
    const { sources, context } = fakeOut()
    let finish: (buffer: AudioBuffer) => void = () => undefined
    const load = () =>
      new Promise<AudioBuffer>(done => {
        finish = done
      })
    // `as`: the voices only read the members of Web Audio's context that the stand-in has.
    const voices = createSequenceVoices(() => context as never, load, vi.fn())
    const voice = voices.voice('Audio/Wind.wav', null, false)

    voice.play(1)
    voice.seek(2)
    voice.play(3)
    // `as`: a buffer is only read for its length.
    finish({ duration: 10 } as unknown as AudioBuffer)
    await Promise.resolve()
    await Promise.resolve()

    expect(sources).toHaveLength(1)
    expect(sources[0]?.start).toHaveBeenCalledWith(0, 3)
  })

  it('lets two voices of one file wait for it together', async () => {
    const { sources, context } = fakeOut()
    let finish: (buffer: AudioBuffer) => void = () => undefined
    const load = () =>
      new Promise<AudioBuffer>(done => {
        finish = done
      })
    // `as`: the voices only read the members of Web Audio's context that the stand-in has.
    const voices = createSequenceVoices(() => context as never, load, vi.fn())
    voices.voice('Audio/Wind.wav', null, false).play(0)
    voices.voice('Audio/Wind.wav', null, false).play(1)
    // `as`: a buffer is only read for its length.
    finish({ duration: 10 } as unknown as AudioBuffer)
    await Promise.resolve()
    await Promise.resolve()

    expect(sources).toHaveLength(2)
  })

  it('plays at the world’s pace and loudness, and again at the new pace when the clock changes', async () => {
    const { sources, context, gain } = fakeOut()
    let rate = 0.5
    let change: () => void = () => undefined
    const pace = {
      volume: () => 0.5,
      rate: () => rate,
      clock: () => 0,
      onChange: (listener: () => void) => {
        change = listener
        return () => undefined
      },
    }
    const load = async () => ({ duration: 10 }) as unknown as AudioBuffer
    // `as`: the voices only read the members of Web Audio's context that the stand-in has.
    const voices = createSequenceVoices(() => context as never, load, vi.fn(), undefined, pace)
    const voice = voices.voice('Audio/Wind.wav', null, false)
    voice.play(0)
    await Promise.resolve()
    await Promise.resolve()

    expect(sources[0]?.playbackRate.value).toBe(0.5)
    expect(gain.gain.value).toBe(0.5)
    // A slow motion that ends, and a pause: the sound follows.
    rate = 1
    change()
    expect(sources[0]?.playbackRate.value).toBe(1)
    rate = 0
    change()
    expect(sources[0]?.playbackRate.value).toBe(0)
  })

  it('keeps a sound playing across the voices that follow one another, re-timed not restarted', async () => {
    vi.useFakeTimers()
    const { sources, context } = fakeOut()
    const load = async () => ({ duration: 10 }) as unknown as AudioBuffer
    // `as`: the voices only read the members of Web Audio's context that the stand-in has.
    const voices = createSequenceVoices(() => context as never, load, vi.fn())
    const old = voices.voice('Audio/Wind.wav', null, false, 'wind')
    old.play(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources).toHaveLength(1)

    // A sequence made again: its voice takes the sound over and is asked where it stands.
    context.currentTime = 1
    const next = voices.voice('Audio/Wind.wav', null, false, 'wind')
    old.stop()
    next.play(1.05)
    await vi.advanceTimersByTimeAsync(100)

    expect(sources).toHaveLength(1)
    expect(sources[0]?.stop).not.toHaveBeenCalled()
    // Asked somewhere else, it is restarted.
    next.seek(7)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources).toHaveLength(2)
    vi.useRealTimers()
  })

  it('lets go of the kept sounds the next sequence does not use', async () => {
    const { sources, context } = fakeOut()
    const load = async () => ({ duration: 10 }) as unknown as AudioBuffer
    // `as`: the voices only read the members of Web Audio's context that the stand-in has.
    const voices = createSequenceVoices(() => context as never, load, vi.fn())
    voices.voice('Audio/A.wav', null, false, 'a').play(0)
    voices.voice('Audio/B.wav', null, false, 'b').play(0)
    await Promise.resolve()
    await Promise.resolve()
    voices.keepOnly(new Set(['a']))
    expect(sources[0]?.stop).not.toHaveBeenCalled()
    expect(sources[1]?.stop).toHaveBeenCalled()
  })
})
